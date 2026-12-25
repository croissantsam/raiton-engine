//! `navigator.storage`, `navigator.storageBuckets` and their backing stores.
//!
//! One plain JavaScript state object is shared by every realm of a page. The
//! JavaScript module (`src/storage_manager.ts`) owns the interfaces, the
//! persistent flag, bucket records, the minimal IndexedDB surface and the
//! per-storage-key usage counters. This module only creates and hands out the
//! shared object and installs the module.

use crate::ScriptError;
use std::cell::RefCell;
use v8::{Global, Local, Object, PinScope};

/// The shared storage-manager state of the open page realm.
static STATE: crate::realm_local::RealmLocal<RefCell<Option<Global<Object>>>> =
    crate::realm_local::RealmLocal::new(Default::default);

/// Installs the shared state, the interface objects and `navigator.storage`.
pub(crate) fn install(scope: &mut PinScope<'_, '_>) -> Result<(), ScriptError> {
    let existing = STATE.with(|cell| cell.borrow().as_ref().map(|state| Local::new(scope, state)));
    let state = match existing {
        Some(state) => state,
        None => {
            let state = Object::new(scope);
            STATE.with(|cell| *cell.borrow_mut() = Some(Global::new(scope, state)));
            state
        }
    };
    if let Some(host) = crate::js_modules::host(scope)
        && let Some(key) = crate::bindings::string(scope, "__zipStorageManagerState")
    {
        host.set(scope, key.into(), state.into());
    }
    crate::js_modules::run(scope, "src/storage_manager.js")
}

/// Releases the shared state of the page realm that closes.
pub(crate) fn clear() {
    STATE.clear_active();
}
