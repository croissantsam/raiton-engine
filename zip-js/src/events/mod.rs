//! The DOM event system exposed to page scripts.
//!
//! `Event`, `CustomEvent` and `EventTarget` live in JavaScript over the
//! existing wrappers. A wrapper carries a stable `__node` identifier, so every
//! wrapper of one node shares one listener list, and `document` is a target of
//! its own. Dispatch walks the parent chain through the `parentNode` binding,
//! so bubbling needs no host callback per hop and the document stays private.

use crate::ScriptError;
use std::cell::RefCell;
use v8::{FunctionCallbackArguments, Global, Local, Object, PinScope, ReturnValue, Value};

/// Installs the event classes and makes `document` an event target.
///
/// The caller runs this after it installs the DOM classes and the `document`
/// global, because the source reads `globalThis.document` and
/// the private host object (`__zipPrototypes`). Listeners are called through the JavaScript
/// `call`, so a listener keeps the target's wrapper as `this`. A listener that
/// throws is reported as zero effect: the dispatch continues with the next
/// listener.
pub(crate) fn install(scope: &mut PinScope<'_, '_>) -> Result<(), ScriptError> {
    crate::js_modules::set_function(
        scope,
        "__zipImmutablePrototypeObject",
        immutable_prototype_object,
    );
    crate::js_modules::run(scope, "src/events/js/listeners.js")?;
    crate::js_modules::run_with_host(
        scope,
        "(function (zipHost) { if (typeof zipHost.__zipCSPInstallViolationEvent === 'function') zipHost.__zipCSPInstallViolationEvent(); })",
    )
    .ok_or_else(|| error("cannot install the violation event class"))?;
    crate::js_modules::set_function(scope, "__zipRealmGlobalOf", realm_global_of);
    crate::js_modules::set_function(scope, "__zipEnteredRealmGlobal", entered_realm_global);
    crate::js_modules::set_function(scope, "__zipPushRealmGlobal", push_realm_global);
    crate::js_modules::set_function(scope, "__zipPopRealmGlobal", pop_realm_global);
    crate::js_modules::set_function(
        scope,
        "__zipPerformMicrotaskCheckpoint",
        perform_microtask_checkpoint,
    );
    Ok(())
}

/// Makes an extensible object whose prototype cannot change.
///
/// `Window` inherits `EventTarget`, so WebIDL makes `EventTarget.prototype` an
/// immutable prototype exotic object that stays extensible: a V8 template gives
/// that invariant without a proxy on the prototype chain of every node.
fn immutable_prototype_object(
    scope: &mut PinScope<'_, '_>,
    _arguments: FunctionCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let template = v8::ObjectTemplate::new(scope);
    template.set_immutable_proto();
    if let Some(object) = template.new_instance(scope) {
        return_value.set(object.into());
    }
}

/// Runs the microtask checkpoint of the isolate.
///
/// A listener callback runs its microtasks before the dispatch clears the
/// current event, as a browser's clean-up after a callback does.
fn perform_microtask_checkpoint(
    scope: &mut PinScope<'_, '_>,
    _arguments: FunctionCallbackArguments<'_>,
    _return_value: ReturnValue<'_, Value>,
) {
    scope.perform_microtask_checkpoint();
}

/// Returns the global of the realm that entered the current call.
///
/// A host function of one realm called by a script of another realm reads the
/// context V8 entered through the C++ API, which is the caller's realm.
fn entered_realm_global(
    scope: &mut PinScope<'_, '_>,
    _arguments: FunctionCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let mut active: Option<Local<'_, Object>> = None;
    CURRENT_REALMS.with(|stack| {
        if let Some(handle) = stack.borrow().last() {
            active = Some(Local::new(scope, handle));
        }
    });
    if let Some(global) = active {
        return_value.set(global.into());
        return;
    }
    let context = scope.get_entered_or_microtask_context();
    let global = context.global(scope);
    return_value.set(global.into());
}

thread_local! {
    static CURRENT_REALMS: RefCell<Vec<Global<Object>>> = const { RefCell::new(Vec::new()) };
}

/// Releases the call-realm stack of the thread.
///
/// The handles belong to the isolate of the realm that closes. A callback that
/// never reached its pop leaves its handle here, and a later realm on the same
/// thread would read a handle of a disposed isolate.
pub(crate) fn clear_current_realms() {
    CURRENT_REALMS.with(|stack| stack.borrow_mut().clear());
}

/// Pushes the realm of a running callback onto the call-realm stack.
fn push_realm_global(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    _return_value: ReturnValue<'_, Value>,
) {
    let Some(global) = arguments.get(0).to_object(scope) else {
        return;
    };
    let handle = Global::new(scope, global);
    CURRENT_REALMS.with(|stack| stack.borrow_mut().push(handle));
}

/// Pops the realm of a callback that returned or threw.
fn pop_realm_global(
    scope: &mut PinScope<'_, '_>,
    _arguments: FunctionCallbackArguments<'_>,
    _return_value: ReturnValue<'_, Value>,
) {
    let popped = CURRENT_REALMS.with(|stack| stack.borrow_mut().pop());
    if let Some(handle) = popped {
        let _local = Local::new(scope, &handle);
    }
}

/// Returns the global object of the realm that made `value`.
///
/// A revoked proxy refuses property reads, so its realm is read from the V8
/// creation context instead of its `constructor` chain.
fn realm_global_of(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    // GetFunctionRealm follows bound functions and proxies to their target.
    // A revoked proxy has no target to follow; its own creation context names
    // its realm.
    let mut value = arguments.get(0);
    loop {
        match Local::<v8::Proxy>::try_from(value) {
            Ok(proxy) if !proxy.is_revoked() => value = proxy.get_target(scope),
            _ => break,
        }
    }
    if let Some(global) = crate::bindings::realm_global_of_value(scope, value) {
        return_value.set(global);
        return;
    }
    let Some(context) = value
        .to_object(scope)
        .and_then(|object| object.get_creation_context(scope))
    else {
        return;
    };
    let global = context.global(scope);
    return_value.set(global.into());
}

/// Builds a typed error for a host binding failure.
fn error(message: &str) -> ScriptError {
    ScriptError {
        name: "Error".to_owned(),
        message: message.to_owned(),
    }
}
