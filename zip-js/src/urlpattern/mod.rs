//! The URL Pattern API (`URLPattern`).
//!
//! The pattern compiler, matcher, generator and comparator live in Rust. The
//! JavaScript class only converts arguments and keeps the compiled component
//! strings. The compiled state is kept under an opaque identifier, so a
//! pattern still works when the realm that built it is gone; regular
//! expressions are created and run in the realm of the call.

mod canonical;
mod constructor;
mod init;
mod parser;
mod pattern;
mod token;

use crate::ScriptError;
use crate::bindings::{string, throw_type_error};
use crate::realm_local::RealmLocal;
use std::cell::RefCell;
use std::collections::HashMap;
use std::rc::Rc;
use std::sync::atomic::{AtomicU64, Ordering};
use v8::{FunctionCallbackArguments, Local, Object, PinScope, ReturnValue, Value};

/// A URLPattern failure that becomes a `TypeError`.
#[derive(Debug)]
pub(crate) struct Error;

use init::Init;
use pattern::{ComponentKind, CreateInput, Pattern};

thread_local! {
    /// Compiled patterns of the thread, keyed by identifier.
    static PATTERNS: RefCell<HashMap<u64, Rc<Pattern>>> = RefCell::new(HashMap::new());
}

/// Identifiers of the patterns this thread has made.
static NEXT_ID: AtomicU64 = AtomicU64::new(1);

/// Identifiers created in the active realm, removed when it closes.
static OWNED: RealmLocal<RefCell<Vec<u64>>> = RealmLocal::new(|| RefCell::new(Vec::new()));

/// Drops the patterns of the realm that closes.
pub(crate) fn clear() {
    OWNED.with(|owned| {
        let ids: Vec<u64> = owned.borrow_mut().drain(..).collect();
        if ids.is_empty() {
            return;
        }
        PATTERNS.with(|patterns| {
            let mut patterns = patterns.borrow_mut();
            for id in ids {
                patterns.remove(&id);
            }
        });
    });
}

fn pattern_by_id(scope: &mut PinScope<'_, '_>, id: u64) -> Option<Rc<Pattern>> {
    let found = PATTERNS.with(|patterns| patterns.borrow().get(&id).cloned());
    if found.is_none() {
        throw_type_error(scope, "invalid URLPattern");
    }
    found
}

fn set_property(
    scope: &mut PinScope<'_, '_>,
    object: Local<'_, Object>,
    name: &str,
    value: Local<'_, Value>,
) {
    if let Some(key) = string(scope, name) {
        object.set(scope, key.into(), value);
    }
}

fn special_string<'s>(scope: &PinScope<'s, '_>, value: &str) -> Local<'s, Value> {
    match string(scope, value) {
        Some(text) => text.into(),
        None => v8::undefined(scope).into(),
    }
}

/// Runs `__zipUrlPatternCreate`.
fn create(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let kind = arguments.get(0).number_value(scope).unwrap_or(0.0) as i32;
    let text = arguments.get(1).to_rust_string_lossy(scope);
    let init_value = arguments.get(2);
    let base_value = arguments.get(3);
    let base = if base_value.is_null_or_undefined() {
        None
    } else {
        Some(base_value.to_rust_string_lossy(scope))
    };
    let ignore_case = arguments.get(4).boolean_value(scope);
    let input = if kind == 1 {
        CreateInput::Text(text)
    } else {
        let init = if init_value.is_object() {
            Init::from_object(scope, init_value)
        } else {
            Init::default()
        };
        CreateInput::Init(init)
    };
    let compiled = match pattern::create(scope, input, base.as_deref(), ignore_case) {
        Ok(compiled) => compiled,
        Err(_) => {
            throw_type_error(scope, "Invalid URLPattern");
            return;
        }
    };
    let id = NEXT_ID.fetch_add(1, Ordering::Relaxed);
    let object = Object::new(scope);
    set_property(
        scope,
        object,
        "id",
        v8::Number::new(scope, id as f64).into(),
    );
    for component in ComponentKind::ALL {
        let text = compiled.component(component).pattern_string.clone();
        let value = special_string(scope, &text);
        set_property(scope, object, component.name(), value);
    }
    set_property(
        scope,
        object,
        "hasRegExpGroups",
        v8::Boolean::new(scope, compiled.has_regexp_groups()).into(),
    );
    PATTERNS.with(|patterns| {
        patterns.borrow_mut().insert(id, Rc::new(compiled));
    });
    OWNED.with(|owned| owned.borrow_mut().push(id));
    return_value.set(object.into());
}

fn parse_match_input(
    scope: &mut PinScope<'_, '_>,
    kind: i32,
    text: String,
    init_value: Local<'_, Value>,
    base: Option<&str>,
) -> Result<Option<[String; 8]>, MatchError> {
    if kind == 1 {
        return Ok(pattern::match_text(&text, base));
    }
    if base.is_some() {
        return Err(MatchError::TypeError);
    }
    let init = if init_value.is_object() {
        Init::from_object(scope, init_value)
    } else {
        Init::default()
    };
    Ok(pattern::match_init(&init, None))
}

enum MatchError {
    TypeError,
}

/// Runs `__zipUrlPatternMatch`.
fn match_command(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let id = arguments.get(0).number_value(scope).unwrap_or(0.0) as u64;
    let kind = arguments.get(1).number_value(scope).unwrap_or(0.0) as i32;
    let text = arguments.get(2).to_rust_string_lossy(scope);
    let init_value = arguments.get(3);
    let base_value = arguments.get(4);
    let base = if base_value.is_null_or_undefined() {
        None
    } else {
        Some(base_value.to_rust_string_lossy(scope))
    };
    let original = arguments.get(5);
    let test_only = arguments.get(6).boolean_value(scope);
    let Some(compiled) = pattern_by_id(scope, id) else {
        return;
    };
    let values = match parse_match_input(scope, kind, text, init_value, base.as_deref()) {
        Ok(values) => values,
        Err(MatchError::TypeError) => {
            throw_type_error(scope, "baseURL cannot be used with an init dictionary");
            return;
        }
    };
    let results = match values {
        Some(values) => compiled.match_values(scope, &values).unwrap_or_default(),
        None => None,
    };
    let Some(matches) = results else {
        if test_only {
            return_value.set(v8::Boolean::new(scope, false).into());
        } else {
            return_value.set(v8::null(scope).into());
        }
        return;
    };
    if test_only {
        return_value.set(v8::Boolean::new(scope, true).into());
        return;
    }
    let result = Object::new(scope);
    let input_count = if kind == 1 && base.is_some() { 2 } else { 1 };
    let inputs = v8::Array::new(scope, input_count);
    inputs.set_index(scope, 0, original);
    if input_count == 2
        && let Some(base) = base.as_deref()
    {
        let base_value = special_string(scope, base);
        inputs.set_index(scope, 1, base_value);
    }
    set_property(scope, result, "inputs", inputs.into());
    for (component, matched) in ComponentKind::ALL.into_iter().zip(matches) {
        let object = Object::new(scope);
        let input = special_string(scope, &matched.input);
        set_property(scope, object, "input", input);
        let groups = Object::new(scope);
        for (name, value) in matched.groups {
            if let Some(key) = string(scope, &name) {
                let value = match &value {
                    Some(text) => special_string(scope, text),
                    None => v8::undefined(scope).into(),
                };
                groups.set(scope, key.into(), value);
            }
        }
        set_property(scope, object, "groups", groups.into());
        set_property(scope, result, component.name(), object.into());
    }
    return_value.set(result.into());
}

/// Runs `__zipUrlPatternGenerate`.
fn generate(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let id = arguments.get(0).number_value(scope).unwrap_or(0.0) as u64;
    let component_name = arguments.get(1).to_rust_string_lossy(scope);
    let groups = arguments.get(2);
    let Some(compiled) = pattern_by_id(scope, id) else {
        return;
    };
    let Some(kind) = ComponentKind::from_name(&component_name) else {
        throw_type_error(scope, "invalid URLPattern component");
        return;
    };
    let groups_object = if groups.is_object() {
        Local::<Object>::try_from(groups).ok()
    } else {
        None
    };
    let mut lookup = |name: &str| -> Option<String> {
        let object = groups_object?;
        let key = v8::String::new(scope, name)?;
        let value = object.get(scope, key.into())?;
        if value.is_undefined() {
            return None;
        }
        Some(value.to_rust_string_lossy(scope))
    };
    match compiled.generate(kind, &mut lookup) {
        Ok(generated) => {
            let text = special_string(scope, &generated);
            return_value.set(text);
        }
        Err(_) => throw_type_error(scope, "cannot generate the component"),
    }
}

/// Runs `__zipUrlPatternCompare`.
fn compare(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let component_name = arguments.get(0).to_rust_string_lossy(scope);
    let left_id = arguments.get(1).number_value(scope).unwrap_or(0.0) as u64;
    let right_id = arguments.get(2).number_value(scope).unwrap_or(0.0) as u64;
    let Some(kind) = ComponentKind::from_name(&component_name) else {
        throw_type_error(scope, "invalid URLPattern component");
        return;
    };
    let Some(left) = pattern_by_id(scope, left_id) else {
        return;
    };
    let Some(right) = pattern_by_id(scope, right_id) else {
        return;
    };
    let order = left.compare(kind, &right);
    return_value.set(v8::Integer::new(scope, order).into());
}

/// Installs `URLPattern` into the current realm.
pub(crate) fn install(scope: &mut PinScope<'_, '_>) -> Result<(), ScriptError> {
    crate::js_modules::set_function(scope, "__zipUrlPatternCreate", create);
    crate::js_modules::set_function(scope, "__zipUrlPatternMatch", match_command);
    crate::js_modules::set_function(scope, "__zipUrlPatternGenerate", generate);
    crate::js_modules::set_function(scope, "__zipUrlPatternCompare", compare);
    crate::js_modules::run(scope, "src/urlpattern/classes.js")
}
