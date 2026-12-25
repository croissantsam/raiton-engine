//! The SVG geometry interface methods.
//!
//! This module installs the SVG geometry methods. It computes bounding boxes,
//! transformation matrices, path lengths and path data, and tests points
//! against fill and stroke geometry for the basic shapes and path data.

use crate::ScriptError;
use v8::{FunctionCallbackArguments, PinScope, ReturnValue, Value};

/// Installs the SVG geometry methods in the open realm.
pub(crate) fn install(scope: &mut PinScope<'_, '_>) -> Result<(), ScriptError> {
    crate::js_modules::run(scope, "src/svg/geometry_metrics.js")?;
    crate::js_modules::run(scope, "src/svg/geometry_shapes.js")?;
    crate::js_modules::run(scope, "src/svg/geometry_layout/box-helpers.js")?;
    crate::js_modules::run(scope, "src/svg/geometry_path.js")?;
    crate::js_modules::run(scope, "src/svg/geometry_stroke.js")?;
    crate::js_modules::run(scope, "src/svg/geometry_content/style-font.js")?;
    crate::js_modules::run(scope, "src/svg/geometry_length.js")?;
    crate::js_modules::run(scope, "src/svg/geometry_hit/fill.js")?;
    crate::js_modules::run(scope, "src/svg/geometry_hit_stroke.js")?;
    crate::js_modules::run(scope, "src/svg/geometry_ctm.js")?;
    crate::js_modules::run(scope, "src/svg/geometry_clip.js")?;
    crate::js_modules::run(scope, "src/svg/geometry.js")
}

/// The lazy registry key of the SVG geometry domain.
const LAZY_TRIGGER: &str = "zip:lazy:svgGeometry";

/// Registers the SVG geometry methods for lazy loading.
///
/// A read of one of the prototype methods runs [`install`] the first time.
pub(crate) fn install_lazy(scope: &mut PinScope<'_, '_>) -> Result<(), ScriptError> {
    crate::js_modules::register_lazy(scope, &[LAZY_TRIGGER], install);
    crate::js_modules::set_function(scope, "__zipInstallSvgGeometryLazy", install_lazy_binding);
    crate::js_modules::run(scope, "src/svg/geometry_lazy.js")
}

/// Runs the lazy SVG geometry installer from a prototype getter.
fn install_lazy_binding(
    scope: &mut PinScope<'_, '_>,
    _arguments: FunctionCallbackArguments<'_>,
    _return_value: ReturnValue<'_, Value>,
) {
    let _ = crate::js_modules::run_lazy(scope, LAZY_TRIGGER);
}
