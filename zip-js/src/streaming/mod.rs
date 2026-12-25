//! The HTML streaming methods: `streamHTML`, `streamAppendHTML`,
//! `streamPrependHTML`, `streamBeforeHTML`, `streamAfterHTML`,
//! `streamReplaceWithHTML` and their `Unsafe` twins.
//!
//! One live fragment stream parses each chunk as it arrives and inserts the
//! nodes into the target document as the parser creates them. Text is held
//! until the end of a write, a script, or a structural insertion, so adjacent
//! pieces merge into one text node with one character-data record.

use super::ScriptError;
use super::bindings::string;
use std::cell::RefCell;
use std::collections::{HashMap, HashSet};
use v8::{Object, PinScope, ReturnValue, Value};

mod sanitizer;
mod sanitizer_parse;
mod sink;
mod sink_events;
mod sink_insert;
mod sink_ops;
mod sink_tree;
mod stream_create;
mod stream_drive;
mod stream_events;
mod stream_hooks;
mod stream_scripts;
mod stream_state;

use sanitizer::*;
use sanitizer_parse::*;
use sink::*;
use sink_ops::*;
use stream_create::*;
use stream_drive::*;
use stream_events::*;
use stream_hooks::*;
use stream_scripts::*;
use stream_state::*;

/// The streaming classes and hooks of one realm.
#[derive(Clone)]
enum NestedOp {
    Write(String),
    Close,
    Abort,
}

static STREAMS: crate::realm_local::RealmLocal<RefCell<HashMap<u32, StreamState>>> =
    crate::realm_local::RealmLocal::new(Default::default);
/// Starts each new realm at handle 1.
fn first_handle() -> RefCell<u32> {
    RefCell::new(1)
}
static NEXT_HANDLE: crate::realm_local::RealmLocal<RefCell<u32>> =
    crate::realm_local::RealmLocal::new(first_handle);
static NESTED_OPS: crate::realm_local::RealmLocal<RefCell<HashMap<u32, Vec<NestedOp>>>> =
    crate::realm_local::RealmLocal::new(Default::default);
static RESUMING: crate::realm_local::RealmLocal<RefCell<HashSet<u32>>> =
    crate::realm_local::RealmLocal::new(Default::default);
static ABORT_FLAGS: crate::realm_local::RealmLocal<RefCell<HashSet<u32>>> =
    crate::realm_local::RealmLocal::new(Default::default);
static ASYNC_RUN_HANDLE: crate::realm_local::RealmLocal<RefCell<Option<u32>>> =
    crate::realm_local::RealmLocal::new(Default::default);

/// Drops the fragment streams of the realm that closes.
pub(crate) fn clear() {
    STREAMS.clear_active();
    NEXT_HANDLE.clear_active();
    NESTED_OPS.clear_active();
    RESUMING.clear_active();
    ABORT_FLAGS.clear_active();
    ASYNC_RUN_HANDLE.clear_active();
}

/// Installs the streaming methods, the `Sanitizer` class and the native hooks.
pub(crate) fn install(scope: &mut PinScope<'_, '_>) -> Result<(), ScriptError> {
    let error = || ScriptError {
        name: "Error".to_owned(),
        message: "cannot install the streaming methods".to_owned(),
    };
    let Some(host) = crate::js_modules::host(scope) else {
        return Err(error());
    };
    if let Some(key) = string(scope, "__zipStreamCreate") {
        let function = v8::Function::new(scope, stream_create).ok_or_else(error)?;
        host.set(scope, key.into(), function.into());
    }
    if let Some(key) = string(scope, "__zipStreamWrite") {
        let function = v8::Function::new(scope, stream_write).ok_or_else(error)?;
        host.set(scope, key.into(), function.into());
    }
    if let Some(key) = string(scope, "__zipStreamClose") {
        let function = v8::Function::new(scope, stream_close).ok_or_else(error)?;
        host.set(scope, key.into(), function.into());
    }
    if let Some(key) = string(scope, "__zipStreamAbort") {
        let function = v8::Function::new(scope, stream_abort).ok_or_else(error)?;
        host.set(scope, key.into(), function.into());
    }
    if let Some(key) = string(scope, "__zipStreamInlineReadyNative") {
        let function = v8::Function::new(scope, stream_inline_ready).ok_or_else(error)?;
        host.set(scope, key.into(), function.into());
    }
    if let Some(key) = string(scope, "__zipStreamScriptReady") {
        let function = v8::Function::new(scope, stream_script_ready).ok_or_else(error)?;
        host.set(scope, key.into(), function.into());
    }
    if let Some(key) = string(scope, "__zipStreamDeferredReady") {
        let function = v8::Function::new(scope, stream_deferred_ready).ok_or_else(error)?;
        host.set(scope, key.into(), function.into());
    }
    crate::js_modules::run(scope, "src/streaming/classes.js")
}

/// A DOM error carried across the native boundary.
#[derive(Clone)]
struct StreamError {
    kind: &'static str,
    name: String,
    message: String,
}

impl StreamError {
    fn dom(name: &str, message: &str) -> Self {
        Self {
            kind: "DOMException",
            name: name.to_owned(),
            message: message.to_owned(),
        }
    }

    fn type_error(message: &str) -> Self {
        Self {
            kind: "TypeError",
            name: String::new(),
            message: message.to_owned(),
        }
    }
}

fn return_error<'s>(
    scope: &mut PinScope<'s, '_>,
    mut return_value: ReturnValue<'s, Value>,
    error: StreamError,
) {
    let object = Object::new(scope);
    if let Some(key) = string(scope, "__zipStreamError") {
        object.set(scope, key.into(), v8::Boolean::new(scope, true).into());
    }
    if let Some(key) = string(scope, "__zipErrorKind") {
        if let Some(text) = string(scope, error.kind) {
            object.set(scope, key.into(), text.into());
        }
    }
    if let Some(key) = string(scope, "__zipErrorName") {
        if let Some(text) = string(scope, &error.name) {
            object.set(scope, key.into(), text.into());
        }
    }
    if let Some(key) = string(scope, "__zipErrorMessage") {
        if let Some(text) = string(scope, &error.message) {
            object.set(scope, key.into(), text.into());
        }
    }
    return_value.set(object.into());
}

fn return_undefined<'s>(scope: &mut PinScope<'s, '_>, mut return_value: ReturnValue<'s, Value>) {
    return_value.set(v8::undefined(scope).into());
}
