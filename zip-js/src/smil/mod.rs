//! A small SMIL engine for SVG animation elements.
//!
//! It follows the timeline that `SVGSVGElement.setCurrentTime`,
//! `pauseAnimations` and `unpauseAnimations` drive and answers
//! `__zipSvgAnimatedValue(element, name)` with the animated value of the
//! active `<set>`, `<animate>`, `<animateTransform>` and `<animateMotion>`
//! elements. It also exposes the `SVGAnimationElement` timing methods and
//! dispatch of the `beginEvent`, `repeatEvent` and `endEvent` events.

use crate::ScriptError;
use v8::{FunctionCallbackArguments, PinScope, ReturnValue, Value};

/// Installs the SMIL animation engine.
pub(crate) fn install(scope: &mut PinScope<'_, '_>) -> Result<(), ScriptError> {
    crate::js_modules::run(scope, "src/smil/js/timeline-state.js")
}

/// The lazy registry key of the SMIL domain.
const LAZY_TRIGGER: &str = "zip:lazy:smil";

/// Installs the SMIL domain when an animation element enters the page.
///
/// The DOM bindings call this when they wrap, insert or replace an animation
/// element, so a listener added before the window load event already sees the
/// SMIL listener hooks.
pub(crate) fn ensure_lazy(scope: &mut PinScope<'_, '_>) {
    let Some(value) = crate::js_modules::lookup(scope, "__zipInstallSmilLazy") else {
        return;
    };
    let Ok(function) = v8::Local::<v8::Function>::try_from(value) else {
        return;
    };
    let undefined = v8::undefined(scope);
    let _ = function.call(scope, undefined.into(), &[]);
}

/// Registers the SMIL engine for lazy loading.
///
/// A read of one of the SMIL methods runs [`install`] the first time.
pub(crate) fn install_lazy(scope: &mut PinScope<'_, '_>) -> Result<(), ScriptError> {
    crate::js_modules::register_lazy(scope, &[LAZY_TRIGGER], install);
    crate::js_modules::set_function(scope, "__zipInstallSmilLazy", install_lazy_binding);
    crate::js_modules::run(scope, "src/smil/lazy.js")
}

/// Collects the animated presentation values of the document.
///
/// Each entry holds the raw node identifier, the lowercased attribute name and
/// the value, with no duplicate for one node and attribute. The realm calls it
/// before it closes so the host can paint the animated SVG tree.
pub(crate) fn snapshot(scope: &mut PinScope<'_, '_>) -> Vec<(u32, String, String)> {
    let Some(text) = crate::js_modules::run_host_result(
        scope,
        "src/smil/snapshot.js",
        "__zipSmilSnapshotResult",
    ) else {
        return Vec::new();
    };
    let mut values = Vec::new();
    for line in text.lines() {
        let mut fields = line.splitn(3, '\t');
        let (Some(node), Some(name), Some(value)) = (fields.next(), fields.next(), fields.next())
        else {
            continue;
        };
        let Ok(node) = node.parse::<u32>() else {
            continue;
        };
        values.push((node, name.to_owned(), percent_decode(value)));
    }
    values
}

/// Decodes the percent escapes of one encoded snapshot value.
fn percent_decode(text: &str) -> String {
    let bytes = text.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut index = 0;
    while index < bytes.len() {
        if bytes[index] == b'%' && index + 2 < bytes.len() {
            let hex = std::str::from_utf8(&bytes[index + 1..index + 3]).ok();
            if let Some(byte) = hex.and_then(|hex| u8::from_str_radix(hex, 16).ok()) {
                out.push(byte);
                index += 3;
                continue;
            }
        }
        out.push(bytes[index]);
        index += 1;
    }
    String::from_utf8_lossy(&out).into_owned()
}

/// Runs the lazy SMIL installer from a prototype getter.
fn install_lazy_binding(
    scope: &mut PinScope<'_, '_>,
    _arguments: FunctionCallbackArguments<'_>,
    _return_value: ReturnValue<'_, Value>,
) {
    let _ = crate::js_modules::run_lazy(scope, LAZY_TRIGGER);
}
