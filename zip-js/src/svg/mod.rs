//! The SVG interfaces and value types.
//!
//! The module installs the SVG element interfaces (`SVGSVGElement`,
//! `SVGGeometryElement` and the rest), the value types (`SVGLength`,
//! `SVGPoint`, `SVGMatrix` and the rest) and the animated wrappers that
//! reflect SVG attributes. The bindings follow the pattern of the HTML
//! interfaces: a parsed element keeps `Element.prototype`, so the reflected
//! accessors live there and check the SVG namespace.

mod elements;
mod geometry;
mod lists;
mod types;

use crate::ScriptError;
use v8::PinScope;
use zip_dom::NodeId;

/// Installs the SVG types and element interfaces in the open realm.
pub(crate) fn install(scope: &mut PinScope<'_, '_>) -> Result<(), ScriptError> {
    types::install(scope)?;
    lists::install(scope)?;
    elements::install(scope)?;
    geometry::install_lazy(scope)
}

/// Tells the SVG list registry that an attribute of an SVG element changed.
///
/// The list objects synchronise themselves eagerly, so an item object held by
/// page code reads the new value after a content attribute write. Only an SVG
/// element with a cached wrapper reaches the JavaScript hook.
pub(crate) fn attribute_changed(scope: &mut PinScope<'_, '_>, node: NodeId, name: &str) {
    let is_svg = crate::with_session(|session| {
        session.document.element_namespace_uri(node) == Some("http://www.w3.org/2000/svg")
    })
    .unwrap_or(false);
    if !is_svg {
        return;
    }
    let Some(object) = crate::bindings::cached_node(scope, node) else {
        return;
    };
    let global = scope.get_current_context().global(scope);
    let Some(value) = crate::js_modules::lookup(scope, "__zipSvgAttributeChanged") else {
        return;
    };
    let Some(hook) = v8::Local::<v8::Function>::try_from(value).ok() else {
        return;
    };
    let Some(name) = crate::bindings::string(scope, name) else {
        return;
    };
    let try_catch = std::pin::pin!(v8::TryCatch::new(scope));
    let try_catch = try_catch.init();
    hook.call(&try_catch, global.into(), &[object.into(), name.into()]);
}
