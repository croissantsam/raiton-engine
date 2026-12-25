//! The Permissions API store and the small `Notification` surface it feeds.
//!
//! The store is one map per page realm, shared by its frames and workers:
//! origin -> permission name -> state (`prompt`, `granted`, `denied`). The
//! test driver writes it through the window state, and `navigator.permissions`
//! and `Notification.permission` read it. Nothing is persisted across pages.

use crate::ScriptError;
use std::cell::RefCell;
use std::collections::BTreeMap;
use v8::{FunctionCallbackArguments, PinScope, ReturnValue, Value};

type Store = BTreeMap<String, BTreeMap<String, String>>;

static STORE: crate::realm_local::RealmLocal<RefCell<Store>> =
    crate::realm_local::RealmLocal::new(Default::default);

/// Installs the permission bridge and the `navigator.permissions` and
/// `Notification` surfaces in the current realm.
pub(crate) fn install(scope: &mut PinScope<'_, '_>) -> Result<(), ScriptError> {
    crate::js_modules::set_function(scope, "__zipPermissionGet", permission_get);
    crate::js_modules::set_function(scope, "__zipPermissionSet", permission_set);
    crate::js_modules::run(scope, "src/permissions.js")
}

/// Releases the permission store of the realm that closes.
pub(crate) fn clear() {
    STORE.clear_active();
}

/// Reads one permission state; an unknown name or origin is `prompt`.
pub(crate) fn get(origin: &str, name: &str) -> String {
    STORE.with(|cell| {
        cell.borrow()
            .get(origin)
            .and_then(|origin| origin.get(name))
            .cloned()
            .unwrap_or_else(|| "prompt".to_owned())
    })
}

/// Writes one permission state. Returns false for a state outside the enum.
pub(crate) fn set(origin: &str, name: &str, state: &str) -> bool {
    if state != "prompt" && state != "granted" && state != "denied" {
        return false;
    }
    STORE.with(|cell| {
        cell.borrow_mut()
            .entry(origin.to_owned())
            .or_default()
            .insert(name.to_owned(), state.to_owned());
    });
    true
}

/// Runs `__zipPermissionGet(origin, name)`.
fn permission_get(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let origin = arguments.get(0).to_rust_string_lossy(scope);
    let name = arguments.get(1).to_rust_string_lossy(scope);
    let state = get(&origin, &name);
    if let Some(text) = v8::String::new(scope, &state) {
        return_value.set(text.into());
    }
}

/// Runs `__zipPermissionSet(origin, name, state)`.
fn permission_set(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let origin = arguments.get(0).to_rust_string_lossy(scope);
    let name = arguments.get(1).to_rust_string_lossy(scope);
    let state = arguments.get(2).to_rust_string_lossy(scope);
    let ok = set(&origin, &name, &state);
    return_value.set(v8::Boolean::new(scope, ok).into());
}
