use crate::bindings::{node_object, string};
use v8::{FunctionCallbackArguments, Local, PinScope, ReturnValue, Value};
use zip_dom::NodeId;

/// Evaluates one classic script source in the current realm.
///
/// Unlike `eval`, a top-level lexical declaration stays in the global lexical
/// environment, so a later script or a direct `eval` sees it. The CSP bypass
pub(crate) fn eval_script_source(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let text = arguments.get(0).to_rust_string_lossy(scope);
    let host = crate::js_modules::host(scope);
    let bypass_key = crate::bindings::string(scope, "__zipCSPBypassOnce");
    let previous = bypass_key.and_then(|key| {
        let host = host?;
        let value = host.get(scope, key.into())?;
        let _ = host.set(scope, key.into(), v8::Boolean::new(scope, true).into());
        Some((key, value))
    });
    // A compile error is an exception of the caller, as a throwing run is, so
    // the script loader reports it to the window `error` event.
    let try_catch = std::pin::pin!(v8::TryCatch::new(scope));
    let mut try_catch = try_catch.init();
    let outcome = {
        let scope: &mut PinScope<'_, '_> = &mut try_catch;
        crate::bindings::string(scope, &text)
            .and_then(|source| v8::Script::compile(scope, source, None))
            .and_then(|script| script.run(scope))
    };
    if let Some((key, value)) = previous
        && let Some(host) = host
    {
        let scope: &mut PinScope<'_, '_> = &mut try_catch;
        let _ = host.set(scope, key.into(), value);
    }
    if try_catch.has_caught() {
        try_catch.rethrow();
        return;
    }
    if let Some(value) = outcome {
        return_value.set(value);
    }
}

/// Installs the isolate callbacks that enforce CSP on `eval`, `Function` and
/// WebAssembly code generation.
pub(crate) fn install_codegen_callbacks(isolate: &mut v8::Isolate) {
    isolate.set_modify_code_generation_from_strings_callback(modify_code_generation);
    isolate.set_allow_wasm_code_generation_callback(allow_wasm_code_generation);
}

/// Decides whether `eval` or the `Function` constructor may compile `source`.
pub(crate) fn modify_code_generation<'s>(
    scope: &mut PinScope<'s, '_>,
    source: v8::Local<'s, v8::Value>,
    _is_code_like: bool,
) -> v8::ModifyCodeGenerationFromStringsResult<'s> {
    let allowed = if source.is_string() {
        let text = source.to_rust_string_lossy(scope);
        eval_decision(scope, "__zipCSPAllowEval", &text).unwrap_or(true)
    } else {
        true
    };
    v8::ModifyCodeGenerationFromStringsResult {
        codegen_allowed: allowed,
        modified_source: None,
    }
}

/// Decides whether WebAssembly may compile its module source.
extern "C" fn allow_wasm_code_generation(
    context: v8::Local<v8::Context>,
    _source: v8::Local<v8::String>,
) -> bool {
    v8::callback_scope!(unsafe scope, context);
    eval_decision(scope, "__zipCSPAllowWasmEval", "").unwrap_or(true)
}

/// Consumes the trusted-eval bypass flag or asks the CSP module of the realm.
pub(crate) fn eval_decision(scope: &mut PinScope<'_, '_>, hook: &str, text: &str) -> Option<bool> {
    let global = scope.get_current_context().global(scope);
    let bypass_key = string(scope, "__zipCSPBypassOnce")?;
    if let Some(host) = crate::js_modules::host(scope)
        && let Some(value) = host.get(scope, bypass_key.into())
        && value.is_true()
    {
        host.set(
            scope,
            bypass_key.into(),
            v8::Boolean::new(scope, false).into(),
        );
        return Some(true);
    }
    let document_key = string(scope, "document")?;
    let document = global.get(scope, document_key.into())?;
    if document.is_null() || document.is_undefined() {
        return Some(true);
    }
    let function = crate::js_modules::lookup(scope, hook)?;
    let function = v8::Local::<v8::Function>::try_from(function).ok()?;
    let text_value = string(scope, text)?;
    let try_catch = std::pin::pin!(v8::TryCatch::new(scope));
    let try_catch = try_catch.init();
    let result = function.call(&try_catch, global.into(), &[document, text_value.into()]);
    if try_catch.has_caught() {
        return Some(true);
    }
    result.map(|value| value.is_true())
}

/// Tells the CSP module that an attribute of an element changed, so an event
/// handler attribute can be checked against `script-src-attr`.
pub(crate) fn handler_attribute_changed(scope: &mut PinScope<'_, '_>, node: NodeId, name: &str) {
    if !name.to_ascii_lowercase().starts_with("on") || name.len() <= 2 {
        return;
    }
    let global = scope.get_current_context().global(scope);
    let Some(hook) = crate::js_modules::lookup(scope, "__zipCSPHandlerAttributeChanged")
        .and_then(|value| Local::<v8::Function>::try_from(value).ok())
    else {
        return;
    };
    let Some(name_value) = string(scope, name) else {
        return;
    };
    let object = node_object(scope, node);
    let try_catch = std::pin::pin!(v8::TryCatch::new(scope));
    let try_catch = try_catch.init();
    hook.call(
        &try_catch,
        global.into(),
        &[object.into(), name_value.into()],
    );
}
