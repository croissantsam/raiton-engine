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
use crate::bindings::{error, string, throw_type_error};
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

const CLASS_SOURCE: &str = r#"(function (zipHost) {
  'use strict';
  var FIELDS = ['protocol', 'username', 'password', 'hostname', 'port', 'pathname', 'search', 'hash'];
  var META = new WeakMap();
  function readInit(value, withBase) {
    var out = {};
    var list = withBase ? FIELDS.concat(['baseURL']) : FIELDS;
    for (var i = 0; i < list.length; i++) {
      var name = list[i];
      var member = value[name];
      if (member !== undefined) out[name] = String(member);
    }
    return out;
  }
  function isPlatformObject(value) {
    return Object.prototype.toString.call(value) !== '[object Object]';
  }
  function URLPattern(input, arg2, arg3) {
    if (!new.target) throw new TypeError("Failed to construct 'URLPattern': use 'new'");
    var base = null;
    var options = null;
    if (typeof arg2 === 'string') {
      base = arg2;
      if (arg3 !== undefined && arg3 !== null) options = arg3;
    } else if (arg2 !== undefined && arg2 !== null) {
      options = arg2;
    }
    var ignoreCase = false;
    if (options !== null && (typeof options === 'object' || typeof options === 'function')) {
      ignoreCase = Boolean(options.ignoreCase);
    }
    var kind = 0, text = '', init = null;
    if (input === undefined) {
      init = {};
    } else if (typeof input === 'string') {
      kind = 1; text = input;
    } else if (input === null) {
      kind = 1; text = 'null';
    } else if (typeof input === 'object') {
      if (isPlatformObject(input)) throw new TypeError("Failed to construct 'URLPattern': the input is not a dictionary");
      init = readInit(input, true);
    } else {
      kind = 1; text = String(input);
    }
    var meta = zipHost.__zipUrlPatternCreate(kind, text, init, base, ignoreCase);
    META.set(this, meta);
  }
  FIELDS.forEach(function (name) {
    var getter = function () {
      var meta = META.get(this);
      if (meta === undefined) throw new TypeError('Illegal invocation');
      return meta[name];
    };
    Object.defineProperty(URLPattern.prototype, name, { get: getter, enumerable: true, configurable: true });
  });
  Object.defineProperty(URLPattern.prototype, 'hasRegExpGroups', {
    get: function () {
      var meta = META.get(this);
      if (meta === undefined) throw new TypeError('Illegal invocation');
      return meta.hasRegExpGroups;
    },
    enumerable: true, configurable: true
  });
  function idOf(pattern) {
    var meta = META.get(pattern);
    if (meta === undefined) throw new TypeError('Illegal invocation');
    return meta.id;
  }
  function normalizeInput(input) {
    if (input === undefined) return { kind: 0, text: '', init: {}, original: {} };
    if (typeof input === 'string') return { kind: 1, text: input, init: null, original: input };
    if (input === null) return { kind: 1, text: 'null', init: null, original: 'null' };
    if (typeof input === 'object') {
      if (isPlatformObject(input)) throw new TypeError('The input is not a dictionary');
      var init = readInit(input, true);
      return { kind: 0, text: '', init: init, original: init };
    }
    var text = String(input);
    return { kind: 1, text: text, init: null, original: text };
  }
  function baseText(baseURL) {
    if (baseURL === undefined) return null;
    return String(baseURL);
  }
  URLPattern.prototype.test = function test(input, baseURL) {
    var n = normalizeInput(input);
    return zipHost.__zipUrlPatternMatch(idOf(this), n.kind, n.text, n.init, baseText(baseURL), n.original, true);
  };
  URLPattern.prototype.exec = function exec(input, baseURL) {
    var n = normalizeInput(input);
    return zipHost.__zipUrlPatternMatch(idOf(this), n.kind, n.text, n.init, baseText(baseURL), n.original, false);
  };
  URLPattern.prototype.generate = function generate(component, groups) {
    if (arguments.length < 2) throw new TypeError("Failed to execute 'generate': 2 arguments required");
    return zipHost.__zipUrlPatternGenerate(idOf(this), String(component), groups);
  };
  URLPattern.compareComponent = function compareComponent(component, left, right) {
    if (arguments.length < 3) throw new TypeError("Failed to execute 'compareComponent': 3 arguments required");
    return zipHost.__zipUrlPatternCompare(String(component), idOf(left), idOf(right));
  };
  Object.defineProperty(URLPattern.prototype, 'constructor', { value: URLPattern, writable: true, configurable: true });
  Object.defineProperty(URLPattern.prototype, Symbol.toStringTag, { value: 'URLPattern', configurable: true });
  Object.defineProperty(URLPattern, 'prototype', { value: URLPattern.prototype, writable: false, enumerable: false, configurable: false });
  globalThis.URLPattern = URLPattern;
})"#;

/// Installs `URLPattern` into the current realm.
pub(crate) fn install(scope: &mut PinScope<'_, '_>) -> Result<(), ScriptError> {
    crate::js_modules::set_function(scope, "__zipUrlPatternCreate", create);
    crate::js_modules::set_function(scope, "__zipUrlPatternMatch", match_command);
    crate::js_modules::set_function(scope, "__zipUrlPatternGenerate", generate);
    crate::js_modules::set_function(scope, "__zipUrlPatternCompare", compare);
    crate::js_modules::run_with_host(scope, CLASS_SOURCE)
        .ok_or_else(|| error("cannot install the URLPattern class"))
}
