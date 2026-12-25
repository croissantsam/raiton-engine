use super::super::support::*;
use super::super::wrapper::*;
use super::*;
use crate::dom;
use crate::with_session;
use crate::with_session_mut;
use v8::{FunctionCallbackArguments, Local, Object, PinScope, ReturnValue, Value};
use zip_dom::NodeId;

/// Runs `Document.prototype.createAttribute`.
///
/// The attribute objects live in the JavaScript of `attrs`, so this enters the
/// realm of the document that receives the call and runs the factory of that
/// realm there: an attribute made for a page document by a method of a frame
/// realm is an attribute of the page realm.
pub(crate) fn document_create_attribute(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let name = arguments.get(0);
    in_realm_of(scope, arguments.this(), |scope| {
        call_realm_factory(
            scope,
            arguments.this(),
            "__zipCreateAttribute",
            &[name],
            &mut return_value,
        );
    });
}

/// Runs `Document.prototype.createAttributeNS`.
pub(crate) fn document_create_attribute_ns(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let namespace = arguments.get(0);
    let qualified = arguments.get(1);
    in_realm_of(scope, arguments.this(), |scope| {
        call_realm_factory(
            scope,
            arguments.this(),
            "__zipCreateAttributeNS",
            &[namespace, qualified],
            &mut return_value,
        );
    });
}

/// Runs the `Document` constructor: a new, empty XML document.
pub(crate) fn document_new(
    scope: &mut PinScope<'_, '_>,
    _arguments: FunctionCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let Some(root) = with_session_mut(|session| session.document.create_document(false)) else {
        return;
    };
    crate::realm::note_document_root(scope, root);
    let object = document_object_for(scope, root);
    set_prototype_to(scope, object, "Document");
    return_value.set(object.into());
}

/// Returns the document object of a document wrapper.
pub(crate) fn document_of_node(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let Some(object) = arguments.get(0).to_object(scope) else {
        return;
    };
    let Some(node) = node_from_object(scope, object) else {
        return;
    };
    let is_root = with_session(|session| session.document.is_document_root(node)).unwrap_or(false);
    if !is_root {
        return;
    }
    return_value.set(document_object_for(scope, node).into());
}

/// Runs `DOMImplementation.createHTMLDocument`.
///
/// The document has a doctype, `html`, `head`, an optional `title` in the head
/// and `body`, in that order, as the DOM standard says.
pub(crate) fn create_html_document(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let given = arguments.length() > 0 && !arguments.get(0).is_undefined();
    let title = given.then(|| arguments.get(0).to_rust_string_lossy(scope));
    let receiver = arguments.this();
    in_realm_of(scope, receiver, |scope| {
        let root = with_session_mut(|session| {
            build_html_document(&mut session.document, title.as_deref())
        });
        if let Some(Some(root)) = root {
            crate::realm::note_document_root(scope, root);
            let document = document_object_for(scope, root);
            give_html_interfaces(scope, root, document);
            return_value.set(document.into());
        }
    });
}

/// Gives the elements of a created HTML document the interface of their tag.
///
/// Only `createElement` gives an interface today, so the four elements the
/// builder makes take theirs here.
pub(crate) fn give_html_interfaces(
    scope: &mut PinScope<'_, '_>,
    root: NodeId,
    document: Local<'_, Object>,
) {
    for (name, interface) in [
        ("html", "HTMLHtmlElement"),
        ("head", "HTMLHeadElement"),
        ("body", "HTMLBodyElement"),
        ("title", "HTMLTitleElement"),
    ] {
        if let Some(node) = find_below(root, name) {
            let object = node_object(scope, node);
            set_prototype_to(scope, object, interface);
            remember_owner(scope, object, document);
        }
    }
    let doctype = with_session(|session| {
        session.document.node(root).and_then(|node| {
            node.children()
                .iter()
                .copied()
                .find(|child| dom::kind(&session.document, *child) == Some(dom::NodeKind::Doctype))
        })
    })
    .flatten();
    if let Some(doctype) = doctype {
        let object = node_object(scope, doctype);
        remember_owner(scope, object, document);
    }
}

/// Finds the first element with `name` at or below `root`.
pub(crate) fn find_below(root: NodeId, name: &str) -> Option<NodeId> {
    with_session(|session| {
        let mut stack = vec![root];
        while let Some(current) = stack.pop() {
            let Some(node) = session.document.node(current) else {
                continue;
            };
            if session.document.element_name(current) == Some(name) {
                return Some(current);
            }
            for child in node.children().iter().rev() {
                stack.push(*child);
            }
        }
        None
    })
    .flatten()
}

/// Creates an HTML document with `title` in its head.
pub(crate) fn build_html_document(
    document: &mut zip_dom::Document,
    title: Option<&str>,
) -> Option<NodeId> {
    let root = document.create_document(true);
    let doctype = document.create_doctype(zip_dom::Doctype::new("html"));
    document.append_child(root, doctype).ok()?;
    let html = document.create_element("html");
    document.append_child(root, html).ok()?;
    let head = document.create_element("head");
    document.append_child(html, head).ok()?;
    if let Some(title) = title {
        let title_node = document.create_element("title");
        document.append_child(head, title_node).ok()?;
        document.append_text(title_node, title).ok()?;
    }
    let body = document.create_element("body");
    document.append_child(html, body).ok()?;
    Some(root)
}

/// Runs `DOMImplementation.createDocumentType`.
///
/// The doctype is a detached node; `createDocument` attaches it when a caller
/// passes it back.
pub(crate) fn create_document_type(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let name = arguments.get(0).to_rust_string_lossy(scope);
    // The suite accepts any doctype name except one that holds NUL, ASCII
    // whitespace or `>`, which it reports as an invalid character.
    if name.chars().any(|character| {
        matches!(
            character,
            '\0' | '\t' | '\n' | '\u{000C}' | '\r' | ' ' | '>'
        )
    }) {
        throw_dom_exception(
            scope,
            "InvalidCharacterError",
            "the doctype name holds an invalid character",
        );
        return;
    }
    let public_id = arguments.get(1).to_rust_string_lossy(scope);
    let system_id = arguments.get(2).to_rust_string_lossy(scope);
    let optional = |value: String| (!value.is_empty()).then(|| value.into_boxed_str());
    let doctype = zip_dom::Doctype::with_ids(
        name.into_boxed_str(),
        optional(public_id),
        optional(system_id),
    );
    let receiver = arguments.this();
    in_realm_of(scope, receiver, |scope| {
        let node = with_session_mut(|session| session.document.create_doctype(doctype));
        if let Some(node) = node {
            let object = doctype_object(scope, node);
            remember_owner(scope, object, receiver);
            return_value.set(object.into());
        }
    });
}

/// Runs `DOMImplementation.createDocument`.
///
/// The result is an XML document. A qualified name gives it a root element;
/// the third argument, a doctype, is accepted and ignored.
pub(crate) fn create_document(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    // The IDL is `createDocument(optional DOMString namespace, [LegacyNullToEmptyString]
    // DOMString qualifiedName, optional DocumentType? doctype = null)`: the
    // qualified name is required, a `null` name is empty, and `undefined` is
    // the text "undefined", as `String(undefined)` gives.
    if arguments.length() < 2 {
        throw_type_error(scope, "createDocument needs a qualified name");
        return;
    }
    let namespace = argument_string(scope, arguments.get(0)).unwrap_or_default();
    let qualified = if arguments.get(1).is_null() {
        String::new()
    } else {
        arguments.get(1).to_rust_string_lossy(scope)
    };
    let doctype_value = arguments.get(2);
    let doctype = if doctype_value.is_null_or_undefined() {
        None
    } else {
        let node = node_argument(scope, doctype_value);
        let is_doctype = node.is_some_and(|node| {
            with_session(|session| {
                session
                    .document
                    .node(node)
                    .is_some_and(|node| matches!(node.data(), zip_dom::NodeData::Doctype(_)))
            })
            .unwrap_or(false)
        });
        if !is_doctype {
            throw_type_error(scope, "the third argument is not a doctype");
            return;
        }
        node
    };
    let parts = if qualified.is_empty() {
        None
    } else {
        match crate::namespaces::parse_qualified_name(&namespace, &qualified) {
            Ok(parts) => Some(parts),
            Err(name) => {
                throw_dom_exception(scope, name, "the name is not a valid qualified name");
                return;
            }
        }
    };
    let receiver = arguments.this();
    in_realm_of(scope, receiver, |scope| {
        let root = with_session_mut(|session| {
            let document = &mut session.document;
            let root = document.create_document(false);
            // The doctype joins the new document itself; `insert_before` moves it
            // when it already hangs under a root, and the suite asserts identity.
            if let Some(doctype) = doctype {
                dom::insert_before(document, root, doctype, None).ok()?;
            }
            if let Some((prefix, local)) = parts {
                let element = document.create_element_ns(&namespace, prefix.as_deref(), &local);
                document.append_child(root, element).ok()?;
            }
            Some(root)
        });
        if let Some(Some(root)) = root {
            crate::realm::note_document_root(scope, root);
            let document = document_object_for(scope, root);
            set_prototype_to(scope, document, "XMLDocument");
            // The store only knows HTML and XML, so the creator notes the type it
            // asked for: the namespace gives an XHTML or an SVG document even
            // when the document has no element of its own.
            let content_type = if namespace == XHTML_NAMESPACE {
                "application/xhtml+xml"
            } else if namespace == SVG_NAMESPACE {
                "image/svg+xml"
            } else {
                "application/xml"
            };
            record_content_type(scope, document, content_type);
            return_value.set(document.into());
        }
    });
}
