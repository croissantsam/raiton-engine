//! The Badging host handle: the badge of one page.
//!
//! A page realm reports `navigator.setAppBadge()` and
//! `navigator.clearAppBadge()` through the `WindowHost` bridge. The value
//! lives in a small state shared by the page, the realm bridge and
//! [`AppBadgeHost`]. The shell reads it through `Page::app_badge` and shows it
//! on the Dock tile.

use std::sync::{Arc, Mutex, MutexGuard};

/// The badge value of one page.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub struct AppBadge {
    /// Whether the page asked for the flag mode (a dot without a number).
    pub flag: bool,
    /// The numeric badge value; zero when there is no numeric badge.
    pub count: u64,
}

impl AppBadge {
    /// Returns whether the page has no badge.
    #[must_use]
    pub fn is_none(&self) -> bool {
        !self.flag && self.count == 0
    }
}

/// A handle to the badge value of one page.
///
/// The handle carries only plain numbers and booleans, never a DOM type.
#[derive(Clone, Debug, Default)]
pub struct AppBadgeHost {
    state: Arc<Mutex<AppBadge>>,
}

impl AppBadgeHost {
    /// Builds an empty badge state for one page.
    pub(crate) fn new() -> Self {
        Self::default()
    }

    /// Sets the numeric badge, or the flag badge when `contents` is `None`.
    ///
    /// A numeric value of zero clears the badge.
    pub fn set(&self, contents: Option<u64>) {
        let mut state = self.lock();
        match contents {
            Some(0) => *state = AppBadge::default(),
            Some(count) => {
                *state = AppBadge { flag: false, count };
            }
            None => {
                *state = AppBadge {
                    flag: true,
                    count: 0,
                };
            }
        }
    }

    /// Clears the badge of the page.
    pub fn clear(&self) {
        *self.lock() = AppBadge::default();
    }

    /// Returns the current badge value.
    #[must_use]
    pub fn get(&self) -> AppBadge {
        *self.lock()
    }

    /// Locks the state. A poisoned lock keeps the page alive with its last
    /// value, because a badge read must not fail a script.
    fn lock(&self) -> MutexGuard<'_, AppBadge> {
        match self.state.lock() {
            Ok(state) => state,
            Err(poisoned) => poisoned.into_inner(),
        }
    }
}
