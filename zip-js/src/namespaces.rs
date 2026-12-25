//! Element and attribute namespaces for page scripts.
//!
//! The feature-module contract is in [`super`]. This module adds the namespace
//! accessors of `Element`, the `*NS` attribute methods and the namespace
//! lookup methods of `Node`. The classes stay in JavaScript and call the
//! bindings of this module, which own the name rules and reach the document.
//!
//! A qualified name is checked here, before anything reaches the tree: the DOM
//! standard wants `InvalidCharacterError` for a bad name and `NamespaceError`
//! for a prefix without a namespace. The tree only stores the result.

use crate::ScriptError;
use v8::{Local, Object, PinScope};

mod attribute;
mod lookup;
mod name;

use attribute::{
    get_attribute_ns, has_attribute_ns, qualified_name_parts, remove_attribute_ns, set_attribute_ns,
};
use lookup::{is_default_namespace, lookup_namespace_uri, lookup_prefix};
pub(crate) use name::{is_valid_name, parse_qualified_name};

/// The XML namespace URI, which always uses the `xml` prefix.
const XML_NAMESPACE: &str = "http://www.w3.org/XML/1998/namespace";

/// The namespace URI of the `xmlns` attributes.
const XMLNS_NAMESPACE: &str = "http://www.w3.org/2000/xmlns/";

/// The JavaScript side: the prototype methods that call the bindings.
/// Installs the namespace bindings and the prototype methods.
pub(crate) fn install(scope: &mut PinScope<'_, '_>) -> Result<(), ScriptError> {
    crate::js_modules::set_function(scope, "__zipSetAttributeNS", set_attribute_ns);
    crate::js_modules::set_function(scope, "__zipGetAttributeNS", get_attribute_ns);
    crate::js_modules::set_function(scope, "__zipRemoveAttributeNS", remove_attribute_ns);
    crate::js_modules::set_function(scope, "__zipHasAttributeNS", has_attribute_ns);
    crate::js_modules::set_function(scope, "__zipLookupNamespaceURI", lookup_namespace_uri);
    crate::js_modules::set_function(scope, "__zipLookupPrefix", lookup_prefix);
    crate::js_modules::set_function(scope, "__zipQualifiedNameParts", qualified_name_parts);
    crate::js_modules::set_function(scope, "__zipIsDefaultNamespace", is_default_namespace);
    crate::js_modules::run(scope, "src/namespaces/classes.js")
}

/// Adds the namespace methods to the `document` object.
///
/// `document.createElementNS` is a binding of `bindings`, which owns the
/// document, so this module adds nothing here.
pub(crate) fn install_document(_scope: &mut PinScope<'_, '_>, _document: Local<'_, Object>) {}
