//! A small `IntersectionObserver` for page and frame realms.
//!
//! `src/intersection_observer.ts` computes the intersection rectangle of a
//! positioned target with the viewport, the CSS transform and the CSS
//! `clip-path: inset()` of the frame that holds it. The harness has no layout
//! engine, so this covers the frame cases without a full style and layout
//! pass.

use crate::ScriptError;
use v8::PinScope;

/// Installs `IntersectionObserver` in the current page or frame realm.
pub(crate) fn install(scope: &mut PinScope<'_, '_>) -> Result<(), ScriptError> {
    crate::js_modules::run(scope, "src/intersection_observer.js")
}
