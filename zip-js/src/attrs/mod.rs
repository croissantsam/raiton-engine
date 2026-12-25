//! `Attr`, `NamedNodeMap` and the attribute methods of `Element`.
//!
//! The feature-module contract is in [`super`]. The `Attr` objects and the
//! `NamedNodeMap` live in JavaScript; this module registers the few host
//! functions that read or write one attribute, so every write still reaches
//! the document and announces itself to the observers.
//!
//! An attribute node has no identifier in the document, so its identity stays
//! in the realm: one `Attr` object per element and qualified name until the
//! attribute is removed. The element wrapper is the key, so a second wrapper
//! of the same element gets its own `Attr` objects.

use crate::ScriptError;
use v8::{Local, Object, PinScope};

/// Installs the attribute classes and globals into the realm.
pub(crate) fn install(scope: &mut PinScope<'_, '_>) -> Result<(), ScriptError> {
    crate::js_modules::set_function(scope, "__zipAttributeList", attribute_list);
    crate::js_modules::set_function(scope, "__zipAttributeGet", attribute_get);
    crate::js_modules::set_function(scope, "__zipAttributeSet", attribute_set);
    crate::js_modules::set_function(scope, "__zipAttributeSetNS", attribute_set_ns);
    crate::js_modules::set_function(scope, "__zipAttributeSetNode", attribute_set_node);
    crate::js_modules::set_function(scope, "__zipAttributeRemove", attribute_remove);
    crate::js_modules::set_function(
        scope,
        "__zipRealmGlobalOfDocument",
        realm_global_of_document,
    );
    crate::js_modules::run(scope, "src/attrs/js/core.js")
}

/// Adds `createAttribute`, `createAttributeNS` and the `importNode` rule for an
/// attribute to the `document` object.
pub(crate) fn install_document(scope: &mut PinScope<'_, '_>, document: Local<'_, Object>) {
    super::traversal::install_factory(scope, document, "createAttribute", "__zipCreateAttribute");
    super::traversal::install_factory(
        scope,
        document,
        "createAttributeNS",
        "__zipCreateAttributeNS",
    );
    wrap_import_node(scope, document);
}

/// Wraps `document.importNode` so that it accepts an attribute.
///
/// The wrapper is pure JavaScript and keeps the host function for every other
/// node, because those copies belong to the store.
fn wrap_import_node(scope: &mut PinScope<'_, '_>, document: Local<'_, Object>) {
    let global = scope.get_current_context().global(scope);
    let Some(wrapper) = crate::js_modules::lookup(scope, "__zipWrapImportNode")
        .and_then(|value| v8::Local::<v8::Function>::try_from(value).ok())
    else {
        return;
    };
    wrapper.call(scope, global.into(), &[document.into()]);
}

mod namespace;
mod operations;

pub(crate) use namespace::{is_valid_attribute_name, namespace_of_attribute};
pub(crate) use operations::note_attribute_realm;
use operations::{
    attribute_get, attribute_list, attribute_remove, attribute_set, attribute_set_node,
    attribute_set_ns, realm_global_of_document,
};
