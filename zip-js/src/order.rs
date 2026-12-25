//! `Node.compareDocumentPosition` and `Node.isEqualNode`.
//!
//! The feature-module contract is in [`super`]. The tree order is computed in
//! JavaScript by walking the ancestors of the two nodes, so the module needs no
//! new document access. The doctype identifiers come from one host function,
//! because the wrapper of a doctype has no getter for them yet.

use super::bindings::{node_from_object, string};
use super::with_session;
use crate::ScriptError;
use v8::{FunctionCallbackArguments, Local, Object, PinScope, ReturnValue, Value};

/// Installs the order methods on `Node.prototype`.
pub(crate) fn install(scope: &mut PinScope<'_, '_>) -> Result<(), ScriptError> {
    crate::js_modules::run(scope, "src/order.js")?;
    crate::js_modules::set_function(scope, "__zipDoctypeInfo", doctype_info);
    Ok(())
}

/// Adds the order hooks to the `document` object.
pub(crate) fn install_document(_scope: &mut PinScope<'_, '_>, _document: Local<'_, Object>) {}

/// Returns `name`, `publicId` and `systemId` of a doctype, joined by unit
/// separators, or null for another node.
///
/// A doctype wrapper has no getter for the two identifiers yet, so the equality
/// test reads them here.
fn doctype_info(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let Some(node) = arguments
        .get(0)
        .to_object(scope)
        .and_then(|object| node_from_object(scope, object))
    else {
        return;
    };
    let info = with_session(|session| {
        let doctype = session.document.node(node)?.data().as_doctype()?;
        Some(format!(
            "{}\u{1f}{}\u{1f}{}",
            doctype.name(),
            doctype.public_id().unwrap_or(""),
            doctype.system_id().unwrap_or("")
        ))
    })
    .flatten();
    match info.and_then(|info| string(scope, &info)) {
        Some(info) => return_value.set(info.into()),
        None => return_value.set(v8::null(scope).into()),
    }
}
