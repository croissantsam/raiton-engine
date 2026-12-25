//! The WebAssembly streaming functions of a page realm.
//!
//! V8 provides the `WebAssembly` namespace but leaves `compileStreaming`
//! and `instantiateStreaming` to the host, because they read a fetched
//! `Response`. The script of this module installs them over the fetch
//! surface, in the page, frame and worker realms, after `net`.

use crate::ScriptError;
use v8::{FunctionCallbackArguments, PinScope, ReturnValue, Value};

/// The lazy registry key of the streaming functions.
const LAZY_KEY: &str = "WebAssembly.compileStreaming";

/// Registers the WebAssembly streaming functions for lazy loading.
///
/// V8 already defines the `WebAssembly` namespace, so the named handler never
/// sees a missing global there. The two streaming properties get accessors
/// that run [`install`] the first time the page reads or calls them.
pub(crate) fn install_lazy(scope: &mut PinScope<'_, '_>) -> Result<(), ScriptError> {
    crate::js_modules::register_lazy(scope, &[LAZY_KEY], install);
    crate::js_modules::set_function(scope, "__zipWasmEnsure", ensure);
    crate::js_modules::run(scope, "src/wasm_trigger.js")
}

/// Runs the lazy WebAssembly installer when the accessors wake it.
fn ensure(
    scope: &mut PinScope<'_, '_>,
    _arguments: FunctionCallbackArguments<'_>,
    _return_value: ReturnValue<'_, Value>,
) {
    let _ = crate::js_modules::run_lazy(scope, LAZY_KEY);
}

/// Installs `WebAssembly.compileStreaming` and `instantiateStreaming`.
pub(crate) fn install(scope: &mut v8::PinScope<'_, '_>) -> Result<(), ScriptError> {
    crate::js_modules::run(scope, "src/wasm.js")
}
