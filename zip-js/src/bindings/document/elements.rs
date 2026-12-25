use super::super::support::*;
use super::super::wrapper::*;
use super::*;
use crate::dom;
use crate::with_session;
use crate::with_session_mut;
use v8::{FunctionCallbackArguments, PinScope, ReturnValue, Value};

/// Runs `document.createElement`.
pub(crate) fn document_create_element(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let name = arguments.get(0).to_rust_string_lossy(scope);
    if !crate::namespaces::is_valid_name(&name) {
        throw_dom_exception(
            scope,
            "InvalidCharacterError",
            "the tag name is not a valid name",
        );
        return;
    }
    let receiver = arguments.this();
    let root = root_of_receiver(scope, receiver);
    // `createElement` gives an HTML element in an HTML document, and also in
    // an XHTML document; only the lowercasing of the name belongs to an HTML
    // document alone. An XML document makes a null-namespace element. A
    // document a creator made notes its type, and that note decides: a
    // `DOMParser` XHTML document holds no `xmlns`, so its element alone would
    // read as XML. A document loaded from a resource takes the type its URL
    // names, which the extension decides.
    enum Kind {
        Html,
        Xhtml,
        Xml,
    }
    let noted = noted_content_type(scope, receiver);
    let kind = match noted.as_deref() {
        Some("text/html") => Some(Kind::Html),
        Some("application/xhtml+xml") => Some(Kind::Xhtml),
        Some(_) => Some(Kind::Xml),
        None => resource_content_type(scope, receiver)
            .map(|content_type| match content_type {
                "text/html" => Kind::Html,
                "application/xhtml+xml" => Kind::Xhtml,
                _ => Kind::Xml,
            })
            .or_else(|| {
                root.and_then(|root| {
                    with_session(|session| {
                        let document = &session.document;
                        if document.is_html_document(root) {
                            Some(Kind::Html)
                        } else if is_xhtml_document(document, root) {
                            Some(Kind::Xhtml)
                        } else {
                            Some(Kind::Xml)
                        }
                    })
                })
                .flatten()
            }),
    }
    .unwrap_or(Kind::Html);
    let html_namespace = matches!(kind, Kind::Html | Kind::Xhtml);
    in_realm_of(scope, receiver, |scope| {
        let node = with_session_mut(|session| match kind {
            Kind::Html => session.document.create_element(&name),
            Kind::Xhtml => session
                .document
                .create_element_ns(XHTML_NAMESPACE, None, &name),
            Kind::Xml => session.document.create_element_ns("", None, &name),
        });
        if let Some(node) = node {
            let object = node_object(scope, node);
            remember_owner(scope, object, receiver);
            crate::custom_elements::created(
                scope,
                object,
                arguments.get(1),
                receiver,
                html_namespace,
            );
            return_value.set(object.into());
        }
    });
}

/// Runs `document.createElementNS`.
pub(crate) fn document_create_element_ns(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let namespace_value = arguments.get(0);
    let namespace = if namespace_value.is_null_or_undefined() {
        String::new()
    } else {
        namespace_value.to_rust_string_lossy(scope)
    };
    let qualified = arguments.get(1).to_rust_string_lossy(scope);
    let (prefix, local_name) = match crate::namespaces::parse_qualified_name(&namespace, &qualified)
    {
        Ok(parts) => parts,
        Err(name) => {
            throw_dom_exception(scope, name, "the name or the namespace is not valid");
            return;
        }
    };
    let receiver = arguments.this();
    in_realm_of(scope, receiver, |scope| {
        let node = with_session_mut(|session| {
            session
                .document
                .create_element_ns(&namespace, prefix.as_deref(), &local_name)
        });
        if let Some(node) = node {
            let object = node_object(scope, node);
            remember_owner(scope, object, receiver);
            crate::custom_elements::created(
                scope,
                object,
                arguments.get(2),
                receiver,
                namespace == XHTML_NAMESPACE,
            );
            return_value.set(object.into());
        }
    });
}

/// Runs `document.createComment`.
pub(crate) fn document_create_comment(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let text = arguments.get(0).to_rust_string_lossy(scope);
    let receiver = arguments.this();
    in_realm_of(scope, receiver, |scope| {
        let node = with_session_mut(|session| session.document.create_comment(&text));
        if let Some(node) = node {
            let object = node_object(scope, node);
            remember_owner(scope, object, receiver);
            return_value.set(object.into());
        }
    });
}

/// Runs `document.createTextNode`.
pub(crate) fn document_create_text(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let text = arguments.get(0).to_rust_string_lossy(scope);
    let receiver = arguments.this();
    in_realm_of(scope, receiver, |scope| {
        let node = with_session_mut(|session| session.document.create_text(&text));
        if let Some(node) = node {
            let object = node_object(scope, node);
            remember_owner(scope, object, receiver);
            return_value.set(object.into());
        }
    });
}

/// Runs `document.createCDATASection`.
///
/// Only an XML document has a CDATA section, and no section can hold the
/// characters that end one.
pub(crate) fn document_create_cdata_section(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let root = root_of_receiver(scope, arguments.this());
    let html = root
        .and_then(|root| with_session(|session| session.document.is_html_document(root)))
        .unwrap_or(true);
    if html {
        throw_dom_exception(
            scope,
            "NotSupportedError",
            "an HTML document has no CDATA section",
        );
        return;
    }
    let data = arguments.get(0).to_rust_string_lossy(scope);
    // The characters `]]>` cannot appear in a section, because they end it.
    if data.contains("]]>") {
        throw_dom_exception(
            scope,
            "InvalidCharacterError",
            "a CDATA section cannot hold the string \"]]>\"",
        );
        return;
    }
    // The store has a CDATA node kind, so the section reports `nodeType` 4 and
    // the name `#cdata-section`, as the DOM standard says.
    let receiver = arguments.this();
    in_realm_of(scope, receiver, |scope| {
        let node = with_session_mut(|session| session.document.create_cdata(&data));
        if let Some(node) = node {
            let object = node_object(scope, node);
            remember_owner(scope, object, receiver);
            return_value.set(object.into());
        }
    });
}

/// Runs `document.createProcessingInstruction`.
pub(crate) fn document_create_processing_instruction(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let target = arguments.get(0).to_rust_string_lossy(scope);
    let data = arguments.get(1).to_rust_string_lossy(scope);
    let receiver = arguments.this();
    in_realm_of(scope, receiver, |scope| {
        let node = with_session_mut(|session| {
            dom::create_processing_instruction(&mut session.document, &target, &data)
        });
        if let Some(node) = node {
            let object = node_object(scope, node);
            remember_owner(scope, object, receiver);
            return_value.set(object.into());
        }
    });
}

/// Runs `document.createDocumentFragment`.
pub(crate) fn document_create_fragment(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let receiver = arguments.this();
    in_realm_of(scope, receiver, |scope| {
        let node = with_session_mut(|session| dom::create_fragment(&mut session.document));
        if let Some(node) = node {
            let object = node_object(scope, node);
            install_parent_node(scope, object);
            remember_owner(scope, object, receiver);
            return_value.set(object.into());
        }
    });
}
