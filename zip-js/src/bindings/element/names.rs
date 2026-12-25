use super::super::support::*;
use super::super::wrapper::*;
use crate::with_session;
use v8::{Local, Name, Object, PinScope, PropertyCallbackArguments, ReturnValue, Value};
use zip_dom::NodeId;

use super::attributes::write_attribute;

/// Returns the `tagName` of an element: its qualified name, uppercased only
/// when the element is in the HTML namespace and its tree belongs to an HTML
/// document.
///
/// A document made by `createDocument` is an XML document even when its root
/// element is in the XHTML namespace, so an element there keeps the case of
/// the name it was created with. A node whose tree is not rooted in a document,
/// such as an element of a fragment, keeps the HTML rule: `createElement`
/// makes an HTML element out of it.
pub(crate) fn tag_name(document: &zip_dom::Document, node: NodeId) -> String {
    tag_name_in(document, node, None)
}

/// Returns the `tagName` of an element, with the case rule of the document
/// that owns a detached node.
///
/// The store knows no document for a detached node, so the caller passes the
/// kind of the document its wrapper recorded; without it the HTML rule holds.
pub(crate) fn tag_name_in(
    document: &zip_dom::Document,
    node: NodeId,
    owner_is_html: Option<bool>,
) -> String {
    let Some(element) = document
        .node(node)
        .and_then(|node| node.data().as_element())
    else {
        return String::new();
    };
    let name = element.qualified_name();
    if element.namespace_uri() != zip_dom::Namespace::Html.uri() {
        return name.to_owned();
    }
    let html_document = document
        .document_of(node)
        .map(|root| document.is_html_document(root))
        .or(owner_is_html)
        .unwrap_or(true);
    if html_document {
        name.to_ascii_uppercase()
    } else {
        name.to_owned()
    }
}

/// Reports whether the document that made a detached node is an HTML one.
///
/// A creator notes its document on the wrapper as `__zipOwner`, so an element
/// made by an XHTML document keeps its case before it joins the tree.
pub(crate) fn owner_is_html_document(
    scope: &mut PinScope<'_, '_>,
    holder: Local<'_, Object>,
) -> Option<bool> {
    let key = v8::String::new(scope, "__zipOwner")?;
    let owner = holder.get(scope, key.into())?;
    if !owner.is_object() {
        return None;
    }
    let owner = owner.to_object(scope)?;
    let node = node_from_object(scope, owner)?;
    with_session(|session| session.document.is_html_document(node))
}
/// Reads `tagName`.
pub(crate) fn element_get_tag(
    scope: &mut PinScope<'_, '_>,
    _name: Local<'_, Name>,
    arguments: PropertyCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let Some(node) = node_from_object(scope, arguments.holder()) else {
        return;
    };
    let owner = owner_is_html_document(scope, arguments.holder());
    let name =
        with_session(|session| tag_name_in(&session.document, node, owner)).unwrap_or_default();
    if let Some(name) = string(scope, &name) {
        return_value.set(name.into());
    }
}
/// Reads `namespaceURI`.
pub(crate) fn element_get_namespace_uri(
    scope: &mut PinScope<'_, '_>,
    _name: Local<'_, Name>,
    arguments: PropertyCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let Some(node) = node_from_object(scope, arguments.holder()) else {
        return;
    };
    let uri = with_session(|session| {
        session
            .document
            .element_namespace_uri(node)
            .filter(|uri| !uri.is_empty())
            .map(str::to_owned)
    })
    .flatten();
    match uri.and_then(|uri| string(scope, &uri)) {
        Some(uri) => return_value.set(uri.into()),
        None => return_value.set(v8::null(scope).into()),
    }
}
/// Reads `prefix`.
pub(crate) fn element_get_prefix(
    scope: &mut PinScope<'_, '_>,
    _name: Local<'_, Name>,
    arguments: PropertyCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let Some(node) = node_from_object(scope, arguments.holder()) else {
        return;
    };
    let prefix = with_session(|session| {
        let element = session.document.node(node)?.data().as_element()?;
        element.prefix().map(str::to_owned)
    })
    .flatten();
    match prefix.and_then(|prefix| string(scope, &prefix)) {
        Some(prefix) => return_value.set(prefix.into()),
        None => return_value.set(v8::null(scope).into()),
    }
}
/// Reads `localName`.
pub(crate) fn element_get_local_name(
    scope: &mut PinScope<'_, '_>,
    _name: Local<'_, Name>,
    arguments: PropertyCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let Some(node) = node_from_object(scope, arguments.holder()) else {
        return;
    };
    let name = with_session(|session| {
        let element = session.document.node(node)?.data().as_element()?;
        Some(element.name().to_owned())
    })
    .flatten();
    if let Some(name) = name.and_then(|name| string(scope, &name)) {
        return_value.set(name.into());
    }
}
/// Reads `id`.
pub(crate) fn element_get_id(
    scope: &mut PinScope<'_, '_>,
    _name: Local<'_, Name>,
    arguments: PropertyCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let Some(node) = node_from_object(scope, arguments.holder()) else {
        return;
    };
    let value = with_session(|session| {
        session
            .document
            .attribute(node, "id")
            .unwrap_or_default()
            .to_owned()
    })
    .unwrap_or_default();
    if let Some(value) = string(scope, &value) {
        return_value.set(value.into());
    }
}
/// Writes `id`.
pub(crate) fn element_set_id(
    scope: &mut PinScope<'_, '_>,
    _name: Local<'_, Name>,
    value: Local<'_, Value>,
    arguments: PropertyCallbackArguments<'_>,
    _return_value: ReturnValue<'_, ()>,
) {
    let Some(node) = node_from_object(scope, arguments.holder()) else {
        return;
    };
    let value = super::super::dom_string(scope, value);
    write_attribute(scope, node, "id", &value, "id");
}
/// Reads `className`.
pub(crate) fn element_get_class(
    scope: &mut PinScope<'_, '_>,
    _name: Local<'_, Name>,
    arguments: PropertyCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let Some(node) = node_from_object(scope, arguments.holder()) else {
        return;
    };
    let is_svg = with_session(|session| {
        session.document.element_namespace_uri(node) == Some("http://www.w3.org/2000/svg")
    })
    .unwrap_or(false);
    if is_svg
        && let Some(function) = crate::js_modules::lookup(scope, "__zipSvgClassGet")
        && function.is_function()
    {
        let global = scope.get_current_context().global(scope);
        let try_catch = std::pin::pin!(v8::TryCatch::new(scope));
        let try_catch = try_catch.init();
        if let Some(result) = function.cast::<v8::Function>().call(
            &try_catch,
            global.into(),
            &[arguments.holder().into()],
        ) {
            return_value.set(result);
        }
        return;
    }
    let value = with_session(|session| {
        session
            .document
            .attribute(node, "class")
            .unwrap_or_default()
            .to_owned()
    })
    .unwrap_or_default();
    if let Some(value) = string(scope, &value) {
        return_value.set(value.into());
    }
}
/// Writes `className`.
pub(crate) fn element_set_class(
    scope: &mut PinScope<'_, '_>,
    _name: Local<'_, Name>,
    value: Local<'_, Value>,
    arguments: PropertyCallbackArguments<'_>,
    _return_value: ReturnValue<'_, ()>,
) {
    let Some(node) = node_from_object(scope, arguments.holder()) else {
        return;
    };
    let is_svg = with_session(|session| {
        session.document.element_namespace_uri(node) == Some("http://www.w3.org/2000/svg")
    })
    .unwrap_or(false);
    if is_svg
        && let Some(function) = crate::js_modules::lookup(scope, "__zipSvgClassSet")
        && function.is_function()
    {
        let global = scope.get_current_context().global(scope);
        let try_catch = std::pin::pin!(v8::TryCatch::new(scope));
        let try_catch = try_catch.init();
        let holder = arguments.holder();
        function
            .cast::<v8::Function>()
            .call(&try_catch, global.into(), &[holder.into(), value]);
        return;
    }
    let value = value.to_rust_string_lossy(scope);
    write_attribute(scope, node, "class", &value, "class");
}
/// Returns whether the owner document of an element wrapper is an XML one.
pub(crate) fn owner_is_xml_document(
    scope: &mut PinScope<'_, '_>,
    holder: Local<'_, Object>,
) -> bool {
    if let Some(key) = string(scope, "__zipOwner")
        && let Some(owner) = holder.get(scope, key.into())
        && owner.is_object()
        && let Some(owner) = owner.to_object(scope)
    {
        return super::super::document::document_is_xml(scope, owner);
    }
    let Some(node) = node_from_object(scope, holder) else {
        return false;
    };
    let Some(root) = with_session(|session| session.document.root_of(node)).flatten() else {
        return false;
    };
    let owner = node_object(scope, root);
    super::super::document::document_is_xml(scope, owner)
}
