//! The manual-page driver for the `captured-mouse-events/` page.
//!
//! The page loads `testharness.js` with `explicit_timeout` and waits for a
//! person to click `#start_capture`, share a surface, and move the mouse over
//! it. The driver supplies the click, a headless display-capture stream and a
//! repeating sequence of `capturedmousechange` coordinates over the harness
//! window. The page's own testharness assertions decide the outcome.

use super::*;
use crate::runner::realm::evaluate;

/// The state of one driven captured-mouse page.
pub(super) struct CaptureDriver {
    /// Steps left before the driver stops answering.
    remaining: usize,
}

/// Steps the driver takes before it stops. Each test needs at most one full
/// pass of the coordinate sequence; the bound keeps a stalled page finite.
const MAX_STEPS: usize = 2_000;

impl CaptureDriver {
    /// Creates a driver with its bounded step budget.
    pub(super) fn new() -> Self {
        Self {
            remaining: MAX_STEPS,
        }
    }

    /// Installs the headless display-capture hook before the page parses.
    pub(super) fn install(&self, realm: &mut ScriptRealm<'_>) -> Result<(), String> {
        const HOOK: &str = include_str!("captured_mouse_hook.js");
        match evaluate(realm, HOOK)?.as_deref() {
            Some("ok") => Ok(()),
            _ => Err("cannot install the headless display capture".to_owned()),
        }
    }

    /// Clicks `#start_capture`, then emits the next captured mouse event.
    pub(super) fn step(&mut self, realm: &mut ScriptRealm<'_>) -> Result<(), String> {
        if self.remaining == 0 {
            return Ok(());
        }
        self.remaining -= 1;
        const STEP: &str = include_str!("captured_mouse_step.js");
        evaluate(realm, STEP)?;
        Ok(())
    }
}

/// Returns true for the one manual page that the headless capture drives.
pub(super) fn captured_mouse_driver(path: &str) -> bool {
    path == "captured-mouse-events/capturing-mouse-coordinates-manual.tentative.https.html"
}
