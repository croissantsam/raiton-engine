//! The `EyeDropper` host handle: the bounded screen-picker queue of one page.
//!
//! A page realm asks its host to open a screen color sampler through the
//! `WindowHost` bridge. The request lives in a queue shared by the page, the
//! realm bridge and [`ColorPickerHost`]. A host that drives the page on the
//! same thread, such as the test harness, answers a request through the
//! handle while the realm is open and still owns the page.

use super::PICKER_LIMIT;
use std::sync::{Arc, Mutex, MutexGuard};

/// The state of one page's color picker queue.
#[derive(Debug)]
struct PickerState {
    next: u64,
    open: Vec<u64>,
    pending: Vec<u64>,
    dismissed: Vec<u64>,
    completed: Vec<(u64, Option<String>)>,
}

/// A handle to the `EyeDropper` color picker requests of one page.
///
/// The handle shares the bounded queue with the page and its realm bridge.
/// A host answers each open request with a `#rrggbb` color or with a
/// dismissal; an unknown or already dismissed request is ignored. The handle
/// carries only plain identifiers and strings, never a DOM type.
#[derive(Clone, Debug)]
pub struct ColorPickerHost {
    state: Arc<Mutex<PickerState>>,
}

impl ColorPickerHost {
    /// Builds an empty color picker queue for one page.
    pub(crate) fn new() -> Self {
        Self {
            state: Arc::new(Mutex::new(PickerState {
                next: 1,
                open: Vec::new(),
                pending: Vec::new(),
                dismissed: Vec::new(),
                completed: Vec::new(),
            })),
        }
    }

    /// Takes the oldest open request that the host has not seen yet.
    #[must_use]
    pub fn next_request(&self) -> Option<u64> {
        let mut state = self.lock();
        if state.pending.is_empty() {
            None
        } else {
            Some(state.pending.remove(0))
        }
    }

    /// Takes the oldest request that the page dismissed.
    #[must_use]
    pub fn next_dismissal(&self) -> Option<u64> {
        let mut state = self.lock();
        if state.dismissed.is_empty() {
            None
        } else {
            Some(state.dismissed.remove(0))
        }
    }

    /// Takes every open request that the host has not seen yet.
    #[must_use]
    pub fn take_requests(&self) -> Vec<u64> {
        std::mem::take(&mut self.lock().pending)
    }

    /// Takes every request that the page dismissed.
    #[must_use]
    pub fn take_dismissals(&self) -> Vec<u64> {
        std::mem::take(&mut self.lock().dismissed)
    }

    /// Completes one open request with a `#rrggbb` color, or with a dismissal.
    ///
    /// Returns `false` when the request is unknown or was already dismissed.
    pub fn complete(&self, request: u64, color: Option<&str>) -> bool {
        let mut state = self.lock();
        let Some(index) = state.open.iter().position(|open| *open == request) else {
            return false;
        };
        state.open.remove(index);
        if state.completed.len() >= PICKER_LIMIT {
            state.completed.remove(0);
        }
        state.completed.push((request, color.map(str::to_owned)));
        true
    }

    /// Dismisses one open request, because the page aborted or closed it.
    pub fn dismiss(&self, request: u64) {
        let mut state = self.lock();
        let Some(index) = state.open.iter().position(|open| *open == request) else {
            return;
        };
        state.open.remove(index);
        state.pending.retain(|pending| *pending != request);
        state.completed.retain(|(done, _)| *done != request);
        if state.dismissed.len() >= PICKER_LIMIT {
            state.dismissed.remove(0);
        }
        state.dismissed.push(request);
    }

    /// Opens one picker request for the realm and returns its identifier.
    ///
    /// Returns `None` when the page already holds `PICKER_LIMIT` open
    /// requests, so the queue stays bounded.
    pub(crate) fn open(&self) -> Option<u64> {
        let mut state = self.lock();
        if state.open.len() >= PICKER_LIMIT {
            return None;
        }
        let request = state.next;
        state.next = request.saturating_add(1);
        state.open.push(request);
        state.pending.push(request);
        Some(request)
    }

    /// Takes one completed request for delivery to the realm.
    pub(crate) fn pop_completed(&self) -> Option<(u64, Option<String>)> {
        let mut state = self.lock();
        if state.completed.is_empty() {
            None
        } else {
            Some(state.completed.remove(0))
        }
    }

    /// Locks the queue. A poisoned lock keeps the page alive with its last
    /// values, because a picker read must not fail a script.
    fn lock(&self) -> MutexGuard<'_, PickerState> {
        match self.state.lock() {
            Ok(state) => state,
            Err(poisoned) => poisoned.into_inner(),
        }
    }
}
