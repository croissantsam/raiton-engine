//! The Window Management host handle: the screens of the host and the bounds
//! of its windows.
//!
//! One handle per engine is shared by every page and its realm bridge. A host
//! sets the screen list once with [`WindowManagerHost::set_screens`], and the
//! page realm reads it through [`WindowHost::screens`]. The shell reports the
//! real bounds of a window with [`Page::set_window_geometry`] and reads the
//! bounds that a page asked for with [`Page::window_geometry`].
//!
//! [`WindowHost::screens`]: zip_js::WindowHost::screens

use crate::ids::PageId;
use std::collections::HashMap;
use std::sync::{Arc, Mutex, MutexGuard};
use zip_js::{WindowGeometry, WindowScreen};

/// The maximum number of screens one host reports.
const SCREEN_LIMIT: usize = 64;

/// The shared screen list and per-page window bounds.
#[derive(Debug, Default)]
struct ManagerState {
    screens: Vec<WindowScreen>,
    windows: HashMap<PageId, WindowGeometry>,
}

/// A handle to the screens and window bounds of an engine.
#[derive(Clone, Debug, Default)]
pub struct WindowManagerHost {
    state: Arc<Mutex<ManagerState>>,
}

impl WindowManagerHost {
    /// Stores the host screen list. Past 64 screens the rest are dropped.
    pub fn set_screens(&self, screens: Vec<WindowScreen>) {
        let mut state = self.lock();
        state.screens = screens;
        state.screens.truncate(SCREEN_LIMIT);
    }

    /// Returns the host screen list.
    #[must_use]
    pub fn screens(&self) -> Vec<WindowScreen> {
        self.lock().screens.clone()
    }

    /// Returns the window bounds of one page, when the host reported any.
    #[must_use]
    pub(crate) fn window(&self, page: PageId) -> Option<WindowGeometry> {
        self.lock().windows.get(&page).cloned()
    }

    /// Stores the window bounds of one page.
    pub(crate) fn set_window(&self, page: PageId, geometry: WindowGeometry) {
        self.lock().windows.insert(page, geometry);
    }

    /// Locks the state. A poisoned lock keeps the last values, because a
    /// window read must not fail a script.
    fn lock(&self) -> MutexGuard<'_, ManagerState> {
        match self.state.lock() {
            Ok(state) => state,
            Err(poisoned) => poisoned.into_inner(),
        }
    }
}
