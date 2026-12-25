//! The manual-page driver for the two `virtual-keyboard/` pages.
//!
//! The pages load `testharness.js` with `explicit_done` and `vk_support.js`;
//! a person advances the steps by clicking `#continue` and taps the elements
//! the instruction names. The driver supplies the clicks and the trusted
//! focus changes; the page's own testharness assertions decide the outcome.
//! The headless keyboard of the page answers the focus with a fixed geometry.

use super::*;
use crate::runner::realm::evaluate;

/// One driven `virtual-keyboard` manual page.
#[derive(Clone, Copy)]
pub(super) struct KeyboardDriver {
    /// The number of `#continue` clicks that reach the page's `done()`.
    clicks: usize,
    /// The element to focus after each click, when the step asks for a tap.
    targets: &'static [Option<&'static str>],
}

/// Returns the driver for a `virtual-keyboard` manual page, if this is one.
///
/// The list is explicit: every other `-manual.html` page keeps the generic
/// `manual test: needs a user` skip.
pub(super) fn keyboard_driver(path: &str) -> Option<KeyboardDriver> {
    match path {
        "virtual-keyboard/virtual-keyboard-show-hide-manual.html" => Some(KeyboardDriver {
            clicks: 6,
            targets: &[
                Some("div1"),
                Some("div4"),
                Some("div2"),
                Some("div3"),
                None,
                None,
            ],
        }),
        "virtual-keyboard/virtual-keyboard-css-env-manual.html" => Some(KeyboardDriver {
            clicks: 4,
            targets: &[Some("div1"), Some("div2"), None, None],
        }),
        _ => None,
    }
}

/// Clicks `#continue` and focuses the tapped element for each step.
///
/// Every action is a normal page operation: the click runs the page's own
/// `nextStep` handler and `focus()` runs the platform focus change with its
/// `focus` and `focusin` events. The driver never dispatches a synthetic
/// event type and never edits the page DOM.
pub(super) fn drive_keyboard_page(
    realm: &mut ScriptRealm<'_>,
    driver: &KeyboardDriver,
    deadline: Instant,
) -> Result<(), String> {
    for index in 0..driver.clicks {
        if Instant::now() >= deadline {
            return Err("the keyboard manual page ran past its time limit".to_owned());
        }
        let click = "(function () { \
            var button = document.getElementById('continue'); \
            if (!button || typeof button.click !== 'function') return 'missing'; \
            button.click(); \
            return 'ok'; \
        })()";
        match evaluate(realm, click)?.as_deref() {
            Some("ok") => {}
            _ => return Err("the keyboard manual page has no clickable #continue".to_owned()),
        }
        realm.pump();
        realm.run_microtasks();
        if let Some(Some(id)) = driver.targets.get(index) {
            let source = format!(
                "(function () {{ \
                    var element = document.getElementById({id:?}); \
                    if (!element || typeof element.focus !== 'function') return 'missing'; \
                    element.focus(); \
                    return 'ok'; \
                }})()"
            );
            match evaluate(realm, &source)?.as_deref() {
                Some("ok") => {}
                _ => {
                    return Err(format!(
                        "the keyboard manual page has no focusable #{id} element"
                    ));
                }
            }
            realm.pump();
            realm.run_microtasks();
        }
    }
    Ok(())
}
