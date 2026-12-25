//! Evaluating script source in the current realm.

use super::ScriptError;
use std::sync::Once;
use v8::{Local, PinScope, Value};

static V8_INIT: Once = Once::new();

/// Runs `source` in the current realm and returns its completion value.
pub(crate) fn eval_in_scope(
    scope: &mut PinScope<'_, '_>,
    source: &str,
) -> Result<Option<String>, ScriptError> {
    let try_catch = std::pin::pin!(v8::TryCatch::new(scope));
    let try_catch = try_catch.init();

    let outcome = (|| -> Option<Option<String>> {
        let source = v8::String::new(&try_catch, source)?;
        let script = v8::Script::compile(&try_catch, source, None)?;
        completion_of(&try_catch, script)
    })();

    if try_catch.has_caught() || outcome.is_none() {
        let exception = try_catch.exception();
        let (name, message) = match exception {
            Some(exception) => describe_exception(&try_catch, exception),
            None => ("Error".to_owned(), "script failed".to_owned()),
        };
        return Err(ScriptError { name, message });
    }

    Ok(outcome.flatten())
}

/// A small cache of compiled scripts for a realm.
///
/// The harness loop evaluates the same tiny sources every turn. Compiling a
/// source again on each turn costs time that the cache avoids.
#[derive(Default)]
pub(crate) struct ScriptCache {
    entries: Vec<(String, v8::Global<v8::Script>)>,
}

/// Longest source text the cache keeps; page scripts are not cached.
const CACHE_MAX_SOURCE: usize = 256;

/// Most entries one cache keeps; the harness loop has a handful of sources.
const CACHE_MAX_ENTRIES: usize = 64;

impl ScriptCache {
    /// Runs `source` in the current realm, reusing its compiled script when the
    /// cache holds one for the same text.
    pub(crate) fn eval(
        &mut self,
        scope: &mut PinScope<'_, '_>,
        source: &str,
    ) -> Result<Option<String>, ScriptError> {
        if source.len() > CACHE_MAX_SOURCE {
            return eval_in_scope(scope, source);
        }
        let try_catch = std::pin::pin!(v8::TryCatch::new(scope));
        let try_catch = try_catch.init();
        let known = self.entries.iter().position(|(text, _)| text == source);

        let outcome = (|| -> Option<Option<String>> {
            let script = match known {
                Some(index) => Local::new(&try_catch, &self.entries[index].1),
                None => {
                    let text = v8::String::new(&try_catch, source)?;
                    let script = v8::Script::compile(&try_catch, text, None)?;
                    if self.entries.len() < CACHE_MAX_ENTRIES {
                        let global = v8::Global::new(&try_catch, script);
                        self.entries.push((source.to_owned(), global));
                    }
                    script
                }
            };
            completion_of(&try_catch, script)
        })();

        if try_catch.has_caught() || outcome.is_none() {
            let exception = try_catch.exception();
            let (name, message) = match exception {
                Some(exception) => describe_exception(&try_catch, exception),
                None => ("Error".to_owned(), "script failed".to_owned()),
            };
            return Err(ScriptError { name, message });
        }

        Ok(outcome.flatten())
    }
}

/// Reads the completion value of a compiled script. `None` when converting the
/// value failed; the caller reports the caught exception.
fn completion_of(
    scope: &PinScope<'_, '_>,
    script: Local<'_, v8::Script>,
) -> Option<Option<String>> {
    let value = script.run(scope)?;
    if value.is_undefined() {
        return Some(None);
    }
    let global = scope.get_current_context().global(scope);
    let key = v8::String::new(scope, "__zipString")?;
    let ctor = global.get(scope, key.into())?;
    if !ctor.is_function() {
        return Some(None);
    }
    let text = ctor
        .cast::<v8::Function>()
        .call(scope, global.into(), &[value])?;
    Some(Some(text.to_rust_string_lossy(scope)))
}

/// Starts V8 once for the process.
pub(crate) fn initialize_v8() {
    V8_INIT.call_once(|| {
        // `gc()` lets the WPT weakref cases ask for a collection; without it
        // `/common/gc.js` falls back to allocating garbage, which collects
        // nothing on demand.
        v8::V8::set_flags_from_string("--expose-gc");
        let platform = v8::new_default_platform(0, false).make_shared();
        v8::V8::initialize_platform(platform);
        v8::V8::initialize();
    });
}

/// Reads the constructor name and message of a thrown value.
pub(crate) fn describe_exception(
    scope: &PinScope<'_, '_>,
    exception: Local<'_, Value>,
) -> (String, String) {
    let Some(object) = exception.to_object(scope) else {
        return ("Error".to_owned(), exception.to_rust_string_lossy(scope));
    };
    let name = property_string(scope, object, "name").unwrap_or_else(|| "Error".to_owned());
    let message = property_string(scope, object, "message").unwrap_or_default();
    (name, message)
}

/// Reads a string property from an object.
fn property_string(
    scope: &PinScope<'_, '_>,
    object: Local<'_, v8::Object>,
    name: &str,
) -> Option<String> {
    let key = v8::String::new(scope, name)?;
    let value = object.get(scope, key.into())?;
    if value.is_undefined() || value.is_null() {
        return None;
    }
    Some(value.to_rust_string_lossy(scope))
}
