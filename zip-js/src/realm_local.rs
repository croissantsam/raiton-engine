//! State that belongs to one open realm instead of one thread.
//!
//! The bindings of a realm call `with` on state such as the node wrappers,
//! the network queues or the named template. That state used to be a thread
//! local, so only one realm could be open on a thread at a time. A `RealmLocal`
//! keys its value by the identifier of the active realm, and an entry guard of
//! `ScriptRealm` selects that identifier for every call into the realm. Two
//! realms can therefore be open on one thread, each with its own document and
//! its own state.

use std::any::Any;
use std::cell::{Cell, RefCell};
use std::collections::HashMap;
use std::rc::Rc;

thread_local! {
    /// The realm whose code is running on this thread, or `0` when none runs.
    static ACTIVE: Cell<u64> = const { Cell::new(0) };
    /// The identifier the next realm takes; identifiers are never reused, so a
    /// stale key never reaches the state of a new realm.
    static NEXT_ID: Cell<u64> = const { Cell::new(1) };
    /// The value of every `RealmLocal` for every live realm.
    static VALUES: RefCell<HashMap<(usize, u64), Box<dyn Any>>> =
        RefCell::new(HashMap::new());
}

/// Returns the identifier of the realm that runs on this thread.
pub(crate) fn active_realm_id() -> u64 {
    ACTIVE.with(Cell::get)
}

/// Takes a new identifier for a realm.
pub(crate) fn next_realm_id() -> u64 {
    NEXT_ID.with(|cell| {
        let id = cell.get();
        cell.set(id + 1);
        id
    })
}

/// Selects the realm of a call while it is alive.
///
/// A nested call, such as a frame realm that runs inside the page realm,
/// restores the realm that was active before it.
pub(crate) struct RealmActivation {
    previous: u64,
}

impl RealmActivation {
    /// Makes `id` the active realm until the guard drops.
    pub(crate) fn enter(id: u64) -> Self {
        let previous = ACTIVE.with(|cell| cell.replace(id));
        Self { previous }
    }
}

impl Drop for RealmActivation {
    fn drop(&mut self) {
        ACTIVE.with(|cell| cell.set(self.previous));
    }
}

/// A value that belongs to one realm, not to the whole thread.
///
/// `with` reads the value of the active realm, and makes it on first use.
pub(crate) struct RealmLocal<T: 'static> {
    init: fn() -> T,
}

impl<T: 'static> RealmLocal<T> {
    /// Names a realm local with its initial value.
    pub(crate) const fn new(init: fn() -> T) -> Self {
        Self { init }
    }

    /// Runs `read` with the value of the active realm.
    pub(crate) fn with<R>(&self, read: impl FnOnce(&T) -> R) -> R {
        let id = active_realm_id();
        let key = (self as *const Self as usize, id);
        let value = VALUES.with(|values| {
            let mut values = values.borrow_mut();
            let entry = values
                .entry(key)
                .or_insert_with(|| Box::new(Rc::new((self.init)())));
            entry
                .downcast_ref::<Rc<T>>()
                .expect("a realm local holds its own type")
                .clone()
        });
        read(&value)
    }

    /// Drops the value of the active realm.
    pub(crate) fn clear_active(&self) {
        let key = (self as *const Self as usize, active_realm_id());
        VALUES.with(|values| {
            values.borrow_mut().remove(&key);
        });
    }
}
