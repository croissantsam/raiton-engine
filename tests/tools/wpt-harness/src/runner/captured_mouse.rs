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
        const HOOK: &str = "(function () { \
            var state = globalThis[Symbol.for('zip.window.state')]; \
            var capture = { controller: null, index: 0 }; \
            state.capturedMouse = capture; \
            state.displayCaptureStart = function (controller) { \
                var stream = new globalThis.MediaStream(); \
                var Track = globalThis.MediaStreamTrack; \
                if (typeof Track === 'function') stream.addTrack(new Track('video', null)); \
                capture.controller = controller; \
                return stream; \
            }; \
            return 'ok'; \
        })()";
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
        const STEP: &str = "(function () { \
            var state = globalThis[Symbol.for('zip.window.state')]; \
            var capture = state.capturedMouse; \
            if (!capture) return 'missing'; \
            if (!capture.controller) { \
                var button = document.getElementById('start_capture'); \
                if (!button || button.disabled || typeof button.click !== 'function') return 'wait'; \
                state.userActivationActive = true; \
                state.userInitiatedClick = true; \
                try { button.click(); } finally { state.userInitiatedClick = false; } \
                return 'clicked'; \
            } \
            var width = Number(globalThis.outerWidth) || 1024; \
            var height = Number(globalThis.outerHeight) || 768; \
            if (!capture.sequence) { \
                capture.sequence = [ \
                    [0, 0], [width, 0], [width, height], [0, height], \
                    [Math.floor(width / 2), Math.floor(height / 2)], [-1, -1], [1, 1] \
                ]; \
            } \
            var point = capture.sequence[capture.index % capture.sequence.length]; \
            capture.index += 1; \
            var event = new globalThis.CapturedMouseEvent('capturedmousechange', { \
                surfaceX: point[0], surfaceY: point[1] \
            }); \
            capture.controller.dispatchEvent(event); \
            return 'event'; \
        })()";
        evaluate(realm, STEP)?;
        Ok(())
    }
}

/// Returns true for the one manual page that the headless capture drives.
pub(super) fn captured_mouse_driver(path: &str) -> bool {
    path == "captured-mouse-events/capturing-mouse-coordinates-manual.tentative.https.html"
}
