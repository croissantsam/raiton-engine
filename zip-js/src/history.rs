//! `window.history` and the `popstate` queue.
//!
//! The feature-module contract is in [`super`]. The entries belong to the host,
//! because a traversal moves the page: [`super::window::WindowHost`] serves the
//! reads and the writes, and this module gives them a JavaScript face.
//!
//! The entry list stays in JavaScript as well, with one slot per entry, so
//! `history.length` and `history.state` follow the moves a page makes in its own
//! realm. The host keeps the same list, and `go` tells it the delta.
//!
//! A `popstate` never runs inside the call that caused it: `go`, `back` and
//! `forward` note the move and the event runs as a task, as the HTML standard
//! says. A host that traverses the history itself calls
//! [`DISPATCH`][self] through the global `__zipDispatchPopState`, which takes the
//! serialized state of the entry.

use crate::ScriptError;
use crate::bindings::string;
use crate::window::{throw_window_error, with_host};
use v8::{FunctionCallbackArguments, PinScope, ReturnValue, Value};

/// Installs the history host functions and the `history` object.
///
/// The state crosses the host boundary as JSON text, so a value survives the
/// round trip. A text that does not parse comes back as the string itself.
pub(crate) fn install(scope: &mut PinScope<'_, '_>) -> Result<(), ScriptError> {
    crate::js_modules::set_function(scope, "__zipHistoryLength", history_length);
    crate::js_modules::set_function(scope, "__zipHistoryState", history_state);
    crate::js_modules::set_function(scope, "__zipHistoryPush", push_state);
    crate::js_modules::set_function(scope, "__zipHistoryReplace", replace_state);
    crate::js_modules::set_function(scope, "__zipHistoryGo", go_history);
    crate::js_modules::run(scope, "src/history/history.js")
}

/// Runs `__zipHistoryLength`.
fn history_length(
    scope: &mut PinScope<'_, '_>,
    _arguments: FunctionCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let length = with_host(|host| host.history_length(), 0);
    return_value.set(v8::Number::new(scope, length as f64).into());
}

/// Runs `__zipHistoryState`: the serialized state of the current entry.
fn history_state(
    scope: &mut PinScope<'_, '_>,
    _arguments: FunctionCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let state = with_host(|host| host.history_state(), None).unwrap_or_default();
    if let Some(text) = string(scope, &state) {
        return_value.set(text.into());
    }
}

/// Runs `__zipHistoryPush`: adds one entry, with its state and its URL.
fn push_state(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    _return_value: ReturnValue<'_, Value>,
) {
    let state = optional_text(&arguments, scope, 0);
    let url = optional_text(&arguments, scope, 1);
    let outcome = with_host(
        |host| host.push_state(state.as_deref(), url.as_deref()),
        Err(crate::window::WindowError::Unsupported),
    );
    if let Err(error) = outcome {
        throw_window_error(scope, error);
    }
}

/// Runs `__zipHistoryReplace`: replaces the current entry.
fn replace_state(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    _return_value: ReturnValue<'_, Value>,
) {
    let state = optional_text(&arguments, scope, 0);
    let url = optional_text(&arguments, scope, 1);
    let outcome = with_host(
        |host| host.replace_state(state.as_deref(), url.as_deref()),
        Err(crate::window::WindowError::Unsupported),
    );
    if let Err(error) = outcome {
        throw_window_error(scope, error);
    }
}

/// Runs `__zipHistoryGo`: moves the session history by a delta.
fn go_history(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    _return_value: ReturnValue<'_, Value>,
) {
    let delta = arguments.get(0).number_value(scope).unwrap_or(0.0);
    let delta = if delta < 0.0 {
        delta.ceil() as i64
    } else {
        delta.floor() as i64
    };
    with_host(|host| host.go_history(delta), false);
}

/// Reads one argument as text, and treats an empty string as absent.
fn optional_text(
    arguments: &FunctionCallbackArguments<'_>,
    scope: &PinScope<'_, '_>,
    index: i32,
) -> Option<String> {
    let value = arguments.get(index);
    if value.is_null_or_undefined() {
        return None;
    }
    let text = value.to_rust_string_lossy(scope);
    if text.is_empty() { None } else { Some(text) }
}
