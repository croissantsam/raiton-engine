//! The Fenced Frame API surface (`FencedFrameConfig`, `Fence`, `window.fence`
//! and `HTMLFencedFrameElement.config`).
//!
//! `src/fenced_frame.ts` installs the interfaces in page and frame realms.
//! The element's load runs through the frame module; this module only gives
//! the element its `config` property, the two constructors and the fenced
//! focus and activation rules. The IDL is
//! `tests/wpt/interfaces/fenced-frame.idl`.

use crate::ScriptError;
use v8::PinScope;

/// Installs the Fenced Frame interfaces in the current page or frame realm.
pub(crate) fn install(scope: &mut PinScope<'_, '_>) -> Result<(), ScriptError> {
    crate::js_modules::run(scope, "src/fenced_frame.js")
}
