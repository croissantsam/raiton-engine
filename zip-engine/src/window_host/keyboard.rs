//! The `VirtualKeyboard` host handle: the keyboard state of one page.
//!
//! A page realm asks its host to show or hide the on-screen keyboard through
//! the `WindowHost` bridge. The state lives in a queue shared by the page,
//! the realm bridge and [`VirtualKeyboardHost`]. A host that drives the page
//! on the same thread, such as the test harness, enables a headless keyboard
//! with a fixed geometry through the handle while the realm is open and still
//! owns the page.

use std::sync::{Arc, Mutex, MutexGuard};

/// The state of one page's virtual keyboard.
#[derive(Debug)]
struct KeyboardState {
    enabled: bool,
    visible: bool,
    rect: (f64, f64, f64, f64),
    overlays_content: bool,
    generation: u64,
}

/// A handle to the virtual keyboard state of one page.
///
/// The handle shares the bounded state with the page and its realm bridge. A
/// host with no keyboard leaves it disabled: show and hide do nothing, the
/// rectangle is all zero and no `geometrychange` is delivered. The handle
/// carries only plain numbers and booleans, never a DOM type.
#[derive(Clone, Debug)]
pub struct VirtualKeyboardHost {
    state: Arc<Mutex<KeyboardState>>,
}

impl VirtualKeyboardHost {
    /// Builds a disabled keyboard state for one page.
    pub(crate) fn new() -> Self {
        Self {
            state: Arc::new(Mutex::new(KeyboardState {
                enabled: false,
                visible: false,
                rect: (0.0, 0.0, 0.0, 0.0),
                overlays_content: false,
                generation: 0,
            })),
        }
    }

    /// Enables a headless keyboard of the given rectangle in client pixels.
    ///
    /// Non-finite values and a negative width or height are ignored. The
    /// keyboard starts hidden; a later [`show`](Self::show) makes the
    /// rectangle visible and advances the generation.
    pub fn enable(&self, x: f64, y: f64, width: f64, height: f64) {
        if !x.is_finite() || !y.is_finite() || !width.is_finite() || !height.is_finite() {
            return;
        }
        if width < 0.0 || height < 0.0 {
            return;
        }
        let mut state = self.lock();
        state.enabled = true;
        state.rect = (x, y, width, height);
        if state.visible {
            state.generation = state.generation.saturating_add(1);
        }
    }

    /// Reports whether the keyboard is shown.
    #[must_use]
    pub fn is_visible(&self) -> bool {
        self.lock().visible
    }

    /// Returns the keyboard rectangle in client pixels, or all zero when the
    /// keyboard is hidden or the host has none.
    #[must_use]
    pub fn rect(&self) -> (f64, f64, f64, f64) {
        let state = self.lock();
        if state.visible {
            state.rect
        } else {
            (0.0, 0.0, 0.0, 0.0)
        }
    }

    /// Reports whether the page opted out of viewport resizing.
    #[must_use]
    pub fn overlays_content(&self) -> bool {
        self.lock().overlays_content
    }

    /// Stores the page's `overlaysContent` flag.
    pub fn set_overlays_content(&self, value: bool) {
        self.lock().overlays_content = value;
    }

    /// Shows the keyboard, when the host enabled one and it is hidden.
    pub fn show(&self) {
        let mut state = self.lock();
        if state.enabled && !state.visible {
            state.visible = true;
            state.generation = state.generation.saturating_add(1);
        }
    }

    /// Hides the keyboard, when the host enabled one and it is shown.
    pub fn hide(&self) {
        let mut state = self.lock();
        if state.enabled && state.visible {
            state.visible = false;
            state.generation = state.generation.saturating_add(1);
        }
    }

    /// Returns the geometry generation: it advances on every geometry change.
    #[must_use]
    pub fn generation(&self) -> u64 {
        self.lock().generation
    }

    /// Locks the state. A poisoned lock keeps the page alive with its last
    /// values, because a keyboard read must not fail a script.
    fn lock(&self) -> MutexGuard<'_, KeyboardState> {
        match self.state.lock() {
            Ok(state) => state,
            Err(poisoned) => poisoned.into_inner(),
        }
    }
}
