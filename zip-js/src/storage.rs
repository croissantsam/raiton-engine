//! `localStorage` and `sessionStorage`: the storage areas of a page.
//!
//! The feature-module contract is in [`super`]. The areas live in one shared
//! page realm table ([`STORE`]), so the page and all its frame realms read and
//! write the same map for one storage key. The key (top-level origin and
//! document origin) is computed by the JavaScript module and passed in; the
//! table keeps one bounded map per area and one unit count per map. The count
//! enforces the quota: a write that would pass [`QUOTA_BYTES`] returns
//! `"quota"` and leaves the map unchanged.
//!
//! Keys and values are kept as UTF-16 code units, so lone surrogates and null
//! characters keep their exact value through a write and a read.
//!
//! The JavaScript module (`src/storage.ts`) owns the `Storage` class, the
//! named-property proxy, the conversions and the storage event broadcast. This
//! module only stores the strings and counts their units.

use crate::ScriptError;
use std::cell::RefCell;
use std::collections::{BTreeMap, HashMap};
use v8::{
    FunctionCallbackArguments, Local, NewStringType, PinScope, ReturnValue, Value, ValueView,
    ValueViewData,
};

/// Largest map one storage area holds, in code units of keys and values.
///
/// The limit is a fixed written bound: an area never grows past it, and a
/// page that keeps writing gets `QuotaExceededError` once it reaches it.
const QUOTA_BYTES: usize = 5 * 1024 * 1024;

/// The storage areas of one page realm.
#[derive(Default)]
struct StorageState {
    areas: HashMap<String, BTreeMap<Vec<u16>, Vec<u16>>>,
    sizes: HashMap<String, usize>,
}

static STORE: crate::realm_local::RealmLocal<RefCell<StorageState>> =
    crate::realm_local::RealmLocal::new(Default::default);

/// Installs the host functions and the `Storage` module into the realm.
pub(crate) fn install(scope: &mut PinScope<'_, '_>) -> Result<(), ScriptError> {
    crate::js_modules::set_function(scope, "__zipStorageLength", storage_length);
    crate::js_modules::set_function(scope, "__zipStorageKey", storage_key);
    crate::js_modules::set_function(scope, "__zipStorageGet", storage_get);
    crate::js_modules::set_function(scope, "__zipStorageSet", storage_set);
    crate::js_modules::set_function(scope, "__zipStorageRemove", storage_remove);
    crate::js_modules::set_function(scope, "__zipStorageClear", storage_clear);
    crate::js_modules::run(scope, "src/storage.js")
}

/// Releases the storage areas of the page realm that closes.
pub(crate) fn clear() {
    STORE.clear_active();
}

/// Reads the UTF-16 code units of one string value.
fn units_of(scope: &mut PinScope<'_, '_>, value: Local<'_, Value>) -> Vec<u16> {
    let Some(text) = value.to_string(scope) else {
        return Vec::new();
    };
    let view = ValueView::new(scope, text);
    match view.data() {
        ValueViewData::OneByte(bytes) => bytes.iter().map(|byte| u16::from(*byte)).collect(),
        ValueViewData::TwoByte(units) => units.to_vec(),
    }
}

/// Builds a JavaScript string from UTF-16 code units, lone surrogates included.
fn units_string<'s>(scope: &mut PinScope<'s, '_>, units: &[u16]) -> Option<Local<'s, v8::String>> {
    v8::String::new_from_two_byte(scope, units, NewStringType::Normal)
}

/// Runs `__zipStorageLength(area)`: the number of keys in one area.
fn storage_length(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let area = arguments.get(0).to_rust_string_lossy(scope);
    let count = STORE.with(|cell| cell.borrow().areas.get(&area).map_or(0, BTreeMap::len));
    return_value.set(v8::Integer::new(scope, count as i32).into());
}

/// Runs `__zipStorageKey(area, index)`: the key at one index, or `null`.
fn storage_key(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let area = arguments.get(0).to_rust_string_lossy(scope);
    let index = arguments
        .get(1)
        .number_value(scope)
        .filter(|value| *value >= 0.0)
        .map_or(usize::MAX, |value| value as usize);
    let found = STORE.with(|cell| {
        cell.borrow()
            .areas
            .get(&area)
            .and_then(|map| map.keys().nth(index).cloned())
    });
    match found.and_then(|key| units_string(scope, &key)) {
        Some(text) => return_value.set(text.into()),
        None => return_value.set(v8::null(scope).into()),
    }
}

/// Runs `__zipStorageGet(area, key)`: the value, or `null`.
fn storage_get(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let area = arguments.get(0).to_rust_string_lossy(scope);
    let key = units_of(scope, arguments.get(1));
    let found = STORE.with(|cell| {
        cell.borrow()
            .areas
            .get(&area)
            .and_then(|map| map.get(&key).cloned())
    });
    match found.and_then(|value| units_string(scope, &value)) {
        Some(text) => return_value.set(text.into()),
        None => return_value.set(v8::null(scope).into()),
    }
}

/// Runs `__zipStorageSet(area, key, value)`: `"ok"` or `"quota"`.
fn storage_set(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let area = arguments.get(0).to_rust_string_lossy(scope);
    let key = units_of(scope, arguments.get(1));
    let value = units_of(scope, arguments.get(2));
    let added = key.len() + value.len();
    let outcome = STORE.with(|cell| {
        let mut state = cell.borrow_mut();
        let size = state.sizes.get(&area).copied().unwrap_or(0);
        let map = state.areas.entry(area.clone()).or_default();
        let previous = map.get(&key).map_or(0, |old| key.len() + old.len());
        let next = size.saturating_sub(previous).saturating_add(added);
        if next > QUOTA_BYTES {
            return "quota";
        }
        map.insert(key, value);
        state.sizes.insert(area, next);
        "ok"
    });
    if let Some(text) = crate::bindings::string(scope, outcome) {
        return_value.set(text.into());
    }
}

/// Runs `__zipStorageRemove(area, key)`: the old value, or `null`.
fn storage_remove(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let area = arguments.get(0).to_rust_string_lossy(scope);
    let key = units_of(scope, arguments.get(1));
    let old = STORE.with(|cell| {
        let mut state = cell.borrow_mut();
        let removed = state.areas.get_mut(&area).and_then(|map| map.remove(&key));
        if let Some(value) = &removed {
            let freed = key.len() + value.len();
            let size = state.sizes.get(&area).copied().unwrap_or(0);
            state.sizes.insert(area, size.saturating_sub(freed));
        }
        removed
    });
    match old.and_then(|value| units_string(scope, &value)) {
        Some(text) => return_value.set(text.into()),
        None => return_value.set(v8::null(scope).into()),
    }
}

/// Runs `__zipStorageClear(area)`: `true` when the area held a key.
fn storage_clear(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let area = arguments.get(0).to_rust_string_lossy(scope);
    let changed = STORE.with(|cell| {
        let mut state = cell.borrow_mut();
        let changed = state
            .areas
            .get_mut(&area)
            .is_some_and(|map| !map.is_empty());
        if changed {
            if let Some(map) = state.areas.get_mut(&area) {
                map.clear();
            }
            state.sizes.insert(area, 0);
        }
        changed
    });
    return_value.set(v8::Boolean::new(scope, changed).into());
}
