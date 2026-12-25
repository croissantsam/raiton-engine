use super::super::support::*;
use super::super::wrapper::*;
use super::*;
use crate::dom;
use crate::with_session;
use crate::with_session_mut;
use v8::{FunctionCallbackArguments, Local, Object, PinScope, ReturnValue, Value};
use zip_dom::NodeId;

/// Reports whether the XML document at `root` is an XHTML document.
///
/// The store keeps only the HTML and XML kinds, so an XML document whose
/// document element is in the XHTML namespace is an XHTML document, as the
/// content type says. An HTML document answers `true` here too; a caller that
/// needs to tell them apart reads `is_html_document` first.
pub(crate) fn is_xhtml_document(document: &zip_dom::Document, root: NodeId) -> bool {
    document_element_has_namespace(document, root, XHTML_NAMESPACE)
}

/// Returns true when the document element sits in `namespace`.
pub(crate) fn document_element_has_namespace(
    document: &zip_dom::Document,
    root: NodeId,
    namespace: &str,
) -> bool {
    document.document_element_of(root).is_some_and(|element| {
        document.node(element).is_some_and(|node| {
            matches!(node.data(), zip_dom::NodeData::Element(element)
                if element.namespace_uri() == namespace)
        })
    })
}

/// Notes the content type the creator asked for.
///
/// `document.contentType` reads it before the store, because the store knows
/// only HTML and XML: without it a document that holds a `parsererror` element
/// in the XHTML namespace would report itself as XHTML.
pub(crate) fn record_content_type(
    scope: &mut PinScope<'_, '_>,
    document: Local<'_, Object>,
    content_type: &str,
) {
    let (Some(key), Some(value)) = (
        string(scope, "__zipContentType"),
        string(scope, content_type),
    ) else {
        return;
    };
    document.set(scope, key.into(), value.into());
}

/// Runs `Document.prototype.cloneNode`: a new document root, with a copy of
/// every child when `deep` is true.
///
/// The store refuses to clone a document root, so the copy is built here: the
/// new root keeps the HTML or XML kind of the source, and each child goes
/// through the store's clone and then joins the new root. No wrapper is copied,
/// so the copy shares no node with the source.
pub(crate) fn clone_document(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let Some(object) = arguments.get(0).to_object(scope) else {
        throw_type_error(scope, "not a DOM node");
        return;
    };
    let Some(source) = node_from_object(scope, object) else {
        throw_type_error(scope, "not a DOM node");
        return;
    };
    let deep = arguments.get(1).boolean_value(scope);
    let copy = with_session_mut(|session| {
        let document = &mut session.document;
        if !document.is_document_root(source) {
            return None;
        }
        let html = document.is_html_document(source);
        let children: Vec<NodeId> = if deep {
            document
                .node(source)
                .map(|node| node.children().to_vec())
                .unwrap_or_default()
        } else {
            Vec::new()
        };
        let root = document.create_document(html);
        for child in children {
            let clone = dom::clone_node(document, child, true).ok()?;
            dom::insert_before(document, root, clone, None).ok()?;
        }
        Some(root)
    });
    if let Some(Some(root)) = copy {
        let source_is_xml = std::cell::Cell::new(false);
        in_realm_of(scope, object, |scope| {
            if let Some(xml) = interface_prototype(scope, "XMLDocument") {
                let xml: Local<'_, Value> = xml.into();
                if object.get_prototype(scope) == Some(xml) {
                    source_is_xml.set(true);
                }
            }
        });
        in_realm_of(scope, object, |scope| {
            crate::realm::note_document_root(scope, root);
            let document = document_object_for(scope, root);
            if source_is_xml.get() {
                set_prototype_to(scope, document, "XMLDocument");
            }
            return_value.set(document.into());
        });
    }
}

/// Runs the JavaScript side of the document once per realm.
pub(crate) fn install_classes(scope: &mut PinScope<'_, '_>) {
    let _ = crate::js_modules::run(scope, "src/bindings/document/js/core.js");
}

/// Gives a document wrapper the `Document` interface as its prototype.
///
/// Only `DOMImplementation.createDocument` makes a document whose interface is
/// `XMLDocument`, which inherits `Document`; it sets that prototype itself. A
/// document the parser makes is a `Document`, even when it is XML: the
/// `DOMParser` cases assert that such a document is not an `XMLDocument`.
pub(crate) fn set_prototype_to_document(
    scope: &mut PinScope<'_, '_>,
    document: Local<'_, Object>,
    _root: NodeId,
) {
    set_prototype_to(scope, document, "Document");
}

/// Gives `object` the prototype of the global interface called `name`.
pub(crate) fn set_prototype_to(
    scope: &mut PinScope<'_, '_>,
    object: Local<'_, Object>,
    name: &str,
) {
    let global = scope.get_current_context().global(scope);
    let Some(interface) = string(scope, name)
        .and_then(|name| global.get(scope, name.into()))
        .and_then(|value| value.to_object(scope))
    else {
        return;
    };
    let Some(prototype) =
        string(scope, "prototype").and_then(|key| interface.get(scope, key.into()))
    else {
        return;
    };
    object.set_prototype(scope, prototype);
}

/// Records the document that created a detached node on its wrapper.
///
/// Ownership follows the tree, so a node that hangs under no root keeps no
/// document of its own. The wrapper remembers the document whose creator made
/// it, and `ownerDocument` reads that when the tree says nothing.
pub(crate) fn remember_owner(
    scope: &mut PinScope<'_, '_>,
    object: Local<'_, Object>,
    receiver: Local<'_, Object>,
) {
    let Some(document) = node_from_object(scope, receiver) else {
        return;
    };
    let is_document =
        with_session(|session| session.document.is_document_root(document)).unwrap_or(false);
    if !is_document {
        return;
    }
    if let Some(key) = string(scope, "__zipOwner") {
        object.define_own_property(
            scope,
            key.into(),
            receiver.into(),
            crate::bindings::support::hidden_attribute(),
        );
    }
    if let Some(created) = node_from_object(scope, object) {
        crate::realm::remember_owner_document(created, document);
    }
}

/// Reads a string argument; a null or undefined value gives `None`.
pub(crate) fn argument_string(scope: &PinScope<'_, '_>, value: Local<'_, Value>) -> Option<String> {
    if value.is_null_or_undefined() {
        return None;
    }
    Some(value.to_rust_string_lossy(scope))
}

/// Reads one part of a doctype for `DocumentType`.
pub(crate) fn doctype_part(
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
    let part = arguments.get(1).to_rust_string_lossy(scope);
    let value = with_session(|session| {
        let doctype = session.document.node(node)?.data().as_doctype()?;
        Some(match part.as_str() {
            "publicId" => doctype.public_id().unwrap_or("").to_owned(),
            "systemId" => doctype.system_id().unwrap_or("").to_owned(),
            _ => doctype.name().to_owned(),
        })
    })
    .flatten();
    if let Some(value) = value.and_then(|value| string(scope, &value)) {
        return_value.set(value.into());
    }
}

/// Returns the document root of a receiver, with the page root as fallback.
pub(crate) fn root_of_receiver(
    scope: &PinScope<'_, '_>,
    receiver: Local<'_, Object>,
) -> Option<NodeId> {
    let node = node_from_object(scope, receiver);
    let root = node.filter(|node| {
        with_session(|session| session.document.is_document_root(*node)).unwrap_or(false)
    });
    root.or_else(|| with_session(|session| session.page))
}

/// Adds the `ParentNode` queries to a document or fragment wrapper.
pub(crate) fn install_parent_node(scope: &mut PinScope<'_, '_>, object: Local<'_, Object>) {
    let Some(methods) =
        crate::js_modules::lookup(scope, "__zipParentNode").and_then(|it| it.to_object(scope))
    else {
        return;
    };
    let prototype = object
        .get_prototype(scope)
        .and_then(|value| value.to_object(scope));
    for name in [
        "querySelector",
        "querySelectorAll",
        "append",
        "prepend",
        "replaceChildren",
        "moveBefore",
    ] {
        let Some(name_key) = string(scope, name) else {
            continue;
        };
        let Some(value) = methods.get(scope, name_key.into()) else {
            continue;
        };
        object.set(scope, name_key.into(), value);
        // A document and fragment also carry the mixin on the prototype, so
        // `Document.prototype.querySelectorAll` works across realms.
        if let Some(prototype) = prototype {
            prototype.set(scope, name_key.into(), value);
        }
    }
}
