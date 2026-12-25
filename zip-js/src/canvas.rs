//! `HTMLCanvasElement`, `OffscreenCanvas` and the 2D context.
//!
//! The feature-module contract is in [`super`]. The canvas keeps a pixel
//! buffer of straight RGBA bytes for each surface and paints into it from
//! JavaScript: colors are parsed and serialized in `canvas/color.js`, the
//! geometry, rasterizer and compositing live in `canvas/raster/*.js`, the path
//! builder in `canvas/pen.js`, and the element and context surface in the
//! `canvas/context-*.js` slices.
//!
//! A parsed element keeps `Element.prototype`, so the methods live there and
//! check the tag. An element that a creator made inherits them through
//! `HTMLCanvasElement.prototype`.

use crate::ScriptError;
use v8::{FunctionCallbackArguments, PinScope, ReturnValue, Value};

/// Global names of the canvas domain. A read of one of them runs [`install`]
/// the first time.
const CANVAS_GLOBALS: &[&str] = &[
    "CanvasRenderingContext2D",
    "OffscreenCanvasRenderingContext2D",
    "CanvasFilter",
    "CSSRGB",
    "CSSHSL",
    "CanvasGradient",
    "CanvasPattern",
    "ImageData",
    "Path2D",
    "ImageBitmap",
    "ImageBitmapRenderingContext",
    "OffscreenCanvas",
    "structuredClone",
    "DOMMatrix",
    "DOMMatrixReadOnly",
    "DOMPoint",
    "createImageBitmap",
    "Image",
    "FontFace",
];

/// Registers the canvas domain for lazy loading.
///
/// The canvas methods live on `Element.prototype`, so `install_lazy` puts
/// small forwarding wrappers there. The first canvas method call, the first
/// canvas tag read, or the first read of a canvas global installs the domain.
pub(crate) fn install_lazy(scope: &mut PinScope<'_, '_>) -> Result<(), ScriptError> {
    crate::js_modules::register_lazy(scope, CANVAS_GLOBALS, install);
    crate::js_modules::set_function(scope, "__zipCanvasLazy", install_lazy_domain);
    crate::js_modules::run(scope, "src/canvas/trigger.js")
}

/// Runs the lazy canvas installer once.
fn install_lazy_domain(
    scope: &mut PinScope<'_, '_>,
    _arguments: FunctionCallbackArguments<'_>,
    _return_value: ReturnValue<'_, Value>,
) {
    let _ = crate::js_modules::run_lazy(scope, "CanvasRenderingContext2D");
}

/// Installs the canvas element and its 2D context into the realm.
pub(crate) fn install(scope: &mut PinScope<'_, '_>) -> Result<(), ScriptError> {
    crate::js_modules::run(scope, "src/canvas/color.js")
}
