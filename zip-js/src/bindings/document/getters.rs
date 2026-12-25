use super::super::support::*;
use super::super::wrapper::*;
use super::*;
use crate::dom;
use crate::with_session;
use v8::{
    FunctionCallbackArguments, Local, Name, Object, PinScope, PropertyCallbackArguments,
    ReturnValue, Value,
};
use zip_dom::NodeId;

/// Runs `document.getElementById`.
pub(crate) fn document_get_element_by_id(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let id = arguments.get(0).to_rust_string_lossy(scope);
    // An empty id matches nothing, even the element that carries `id=""`.
    if id.is_empty() {
        return_value.set(v8::null(scope).into());
        return;
    }
    let root = root_of_receiver(scope, arguments.this());
    let node = with_session(|session| match root {
        Some(root) if root != session.page => session.document.find_by_id_of(root, &id),
        _ => dom::find_by_id(&session.document, &id),
    })
    .flatten();
    match node {
        Some(node) => return_value.set(node_object(scope, node).into()),
        None => return_value.set(v8::null(scope).into()),
    }
}

/// Reads `document.implementation` and records the document on the object.
///
/// The implementation object is one per realm, but a doctype it creates belongs
/// to the document that handed it out, so the object carries that document for
/// `createDocumentType` to copy onto the new node.
pub(crate) fn document_implementation_for(
    scope: &mut PinScope<'_, '_>,
    _name: Local<'_, Name>,
    arguments: PropertyCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let receiver = arguments.holder();
    // The object belongs to the realm of the document that hands it out, so a
    // frame document gives a `DOMImplementation` of its own realm.
    let context = node_from_object(scope, receiver)
        .and_then(|node| crate::realm::context_of_node(scope, node))
        .unwrap_or_else(|| scope.get_current_context());
    let scope = &mut v8::ContextScope::new(scope, context);
    let global = scope.get_current_context().global(scope);
    let Some(factory) = crate::js_modules::lookup(scope, "__zipImplementation")
        .and_then(|value| Local::<v8::Function>::try_from(value).ok())
    else {
        return;
    };
    // The document object is the key, so each document has its own
    // `DOMImplementation` object in the realm.
    let Some(instance) = factory
        .call(scope, global.into(), &[receiver.into()])
        .and_then(|value| value.to_object(scope))
    else {
        return;
    };
    if let Some(key) = string(scope, "__zipDocument") {
        instance.set(scope, key.into(), receiver.into());
    }
    return_value.set(instance.into());
}

/// Builds the wrapper of a doctype, with the `DocumentType` interface.
pub(crate) fn doctype_object<'s>(scope: &mut PinScope<'s, '_>, node: NodeId) -> Local<'s, Object> {
    let object = node_object(scope, node);
    set_prototype_to(scope, object, "DocumentType");
    object
}

/// Reads `document.location`: the `Location` object of the realm, as the
/// window exposes it.
pub(crate) fn document_get_location(
    scope: &mut PinScope<'_, '_>,
    _name: Local<'_, Name>,
    arguments: PropertyCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    // A document that is not the active document of its realm (one made by
    // `new Document()`, `createHTMLDocument` or `DOMParser`) has no Location.
    let root = root_of_receiver(scope, arguments.holder());
    let active = root.is_some_and(|root| crate::realm::realm_root_of_document(root) == Some(root));
    if active {
        let global = scope.get_current_context().global(scope);
        if let Some(key) = string(scope, "location")
            && let Some(value) = global.get(scope, key.into())
        {
            return_value.set(value);
            return;
        }
    }
    return_value.set(v8::null(scope).into());
}

/// Writes `document.location`: the same navigation as `window.location =`.
pub(crate) fn document_set_location(
    scope: &mut PinScope<'_, '_>,
    _name: Local<'_, Name>,
    value: Local<'_, Value>,
    _arguments: PropertyCallbackArguments<'_>,
    _return_value: ReturnValue<'_, ()>,
) {
    let global = scope.get_current_context().global(scope);
    if let Some(key) = string(scope, "location")
        && let Some(location) = global.get(scope, key.into())
        && let Some(location) = location.to_object(scope)
        && let Some(href_key) = string(scope, "href")
    {
        let _ = location.set(scope, href_key.into(), value);
    }
}

/// Reads `document.compatMode`.
///
/// Every document the store makes is standards mode, and a parser notes the
/// mode its parse gives: a parsed HTML text with no doctype is in quirks mode.
pub(crate) fn document_get_compat_mode(
    scope: &mut PinScope<'_, '_>,
    _name: Local<'_, Name>,
    arguments: PropertyCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    // A page document has no noted mode: its parse gives quirks mode when the
    // HTML parser read no standards doctype. Every other document (created by
    // a script, or parsed as XML) stays in standards mode.
    let holder = arguments.holder();
    let noted = noted_string(scope, holder, "__zipCompatMode").unwrap_or_else(|| {
        let is_page = crate::bindings::node_from_object(scope, holder)
            .and_then(|node| crate::with_session(|session| node == session.page))
            .unwrap_or(false);
        let quirks = is_page
            && crate::with_session(|session| session.document.quirks_mode()).unwrap_or(false);
        if quirks {
            String::from("BackCompat")
        } else {
            String::from("CSS1Compat")
        }
    });
    if let Some(value) = string(scope, &noted) {
        return_value.set(value.into());
    }
}

/// Reads `document.readyState`.
///
/// A page parses its document before a script runs, and a frame builds its own
/// document before it runs a script, so every document a script can read is
/// already complete.
pub(crate) fn document_get_ready_state(
    scope: &mut PinScope<'_, '_>,
    _name: Local<'_, Name>,
    arguments: PropertyCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let state = noted_string(scope, arguments.holder(), "__zipReadyState")
        .unwrap_or_else(|| String::from("complete"));
    if let Some(value) = string(scope, &state) {
        return_value.set(value.into());
    }
}

/// Reads `document.characterSet`, `charset` and `inputEncoding`.
///
/// The name is the canonical one of the label the first `meta` element of the
/// document declares, and UTF-8 when it declares none. The parser decodes every
/// document as UTF-8 today, so a declared legacy encoding names the document
/// but leaves its text alone: the two files of `dom/nodes` that check the name
/// are what reads this.
pub(crate) fn document_get_character_set(
    scope: &mut PinScope<'_, '_>,
    _name: Local<'_, Name>,
    arguments: PropertyCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let label = noted_string(scope, arguments.holder(), "__zipCharset")
        .or_else(|| declared_charset(scope, arguments.holder()));
    let name = label
        .as_deref()
        .and_then(zip_net::TextEncoding::canonical_name_of_label)
        .unwrap_or("UTF-8");
    if let Some(value) = string(scope, name) {
        return_value.set(value.into());
    }
}

/// Reads the `charset` label that a document declares.
///
/// A document declares its encoding in the first `meta` element that names one:
/// with `charset`, or with the `charset` parameter of an `http-equiv` of
/// `content-type`. A document that declares none, and an XML document, has no
/// label.
///
/// The HTML standard ends its prescan at 1024 bytes and this walk does not, so a
/// declaration past that point still names the document here.
pub(crate) fn declared_charset(
    scope: &PinScope<'_, '_>,
    holder: Local<'_, Object>,
) -> Option<String> {
    let root = root_of_receiver(scope, holder)?;
    with_session(|session| {
        let document = &session.document;
        let mut stack = vec![root];
        while let Some(node) = stack.pop() {
            if document
                .element_name(node)
                .is_some_and(|name| name.eq_ignore_ascii_case("meta"))
            {
                if let Some(label) = meta_charset(document, node) {
                    return Some(label);
                }
            }
            if let Some(found) = document.node(node) {
                for child in found.children().iter().rev() {
                    stack.push(*child);
                }
            }
        }
        None
    })
    .flatten()
}

/// Returns the label that one `meta` element declares, when it declares one.
pub(crate) fn meta_charset(document: &zip_dom::Document, meta: NodeId) -> Option<String> {
    if let Some(charset) = document.attribute(meta, "charset") {
        let label = charset.trim();
        if !label.is_empty() {
            return Some(label.to_owned());
        }
    }
    if !document
        .attribute(meta, "http-equiv")
        .is_some_and(|value| value.trim().eq_ignore_ascii_case("content-type"))
    {
        return None;
    }
    charset_of_content(document.attribute(meta, "content")?)
}

/// Returns the `charset` parameter of a `content` attribute value.
pub(crate) fn charset_of_content(content: &str) -> Option<String> {
    content.split(';').skip(1).find_map(|parameter| {
        let (name, value) = parameter.split_once('=')?;
        if !name.trim().eq_ignore_ascii_case("charset") {
            return None;
        }
        let value = value
            .trim()
            .trim_matches(|character| character == '"' || character == '\'');
        (!value.is_empty()).then(|| value.to_owned())
    })
}

/// Reads `document.URL` and `document.documentURI`.
///
/// A document the store makes is detached from a loader, so its URL is the URL
/// of an empty page. A parser notes the URL its parse inherits instead: a
/// document from `DOMParser` takes the URL of the document that owns the
/// parser.
pub(crate) fn document_get_url(
    scope: &mut PinScope<'_, '_>,
    _name: Local<'_, Name>,
    arguments: PropertyCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let url = noted_string(scope, arguments.holder(), "__zipDocumentURL")
        .unwrap_or_else(|| String::from("about:blank"));
    if let Some(value) = string(scope, &url) {
        return_value.set(value.into());
    }
}

/// Reads a string property that a creator noted on a document object.
pub(crate) fn noted_string(
    scope: &mut PinScope<'_, '_>,
    holder: Local<'_, Object>,
    name: &str,
) -> Option<String> {
    let key = string(scope, name)?;
    holder
        .get(scope, key.into())
        .filter(|value| value.is_string())
        .map(|value| value.to_rust_string_lossy(scope))
}

/// Reads the content type a creator noted on the document object.
///
/// `DOMParser` and `createDocument` know the type before the store does, so
/// they note it on the object. A document the parser built has no note.
pub(crate) fn noted_content_type(
    scope: &mut PinScope<'_, '_>,
    holder: Local<'_, Object>,
) -> Option<String> {
    string(scope, "__zipContentType")
        .and_then(|key| holder.get(scope, key.into()))
        .filter(|value| value.is_string())
        .map(|value| value.to_rust_string_lossy(scope))
}

/// Returns the content type that the URL of a document names, when the path
/// of its URL ends in an extension with a type of its own.
///
/// The harness serves an XHTML, SVG and XML resource as `application/xml`, so
/// the stored type cannot tell them apart. The path extension is what the
/// parser of a frame already reads to pick its parser, so it decides the type
/// too: `.xhtml` is XHTML, `.svg` is SVG and `.xml` is XML.
pub(crate) fn resource_content_type(
    scope: &mut PinScope<'_, '_>,
    holder: Local<'_, Object>,
) -> Option<&'static str> {
    let url = noted_string(scope, holder, "URL")?;
    let path = url.split(['?', '#']).next().unwrap_or(url.as_str());
    let name = path.rsplit('/').next().unwrap_or(path);
    let (_, extension) = name.rsplit_once('.')?;
    if extension.eq_ignore_ascii_case("html") || extension.eq_ignore_ascii_case("htm") {
        Some("text/html")
    } else if extension.eq_ignore_ascii_case("xhtml") {
        Some("application/xhtml+xml")
    } else if extension.eq_ignore_ascii_case("svg") {
        Some("image/svg+xml")
    } else if extension.eq_ignore_ascii_case("xml") {
        Some("application/xml")
    } else if extension.eq_ignore_ascii_case("gif") {
        Some("image/gif")
    } else if extension.eq_ignore_ascii_case("png") {
        Some("image/png")
    } else if extension.eq_ignore_ascii_case("jpg") || extension.eq_ignore_ascii_case("jpeg") {
        Some("image/jpeg")
    } else if extension.eq_ignore_ascii_case("bmp") {
        Some("image/bmp")
    } else if extension.eq_ignore_ascii_case("css") {
        Some("text/css")
    } else if extension.eq_ignore_ascii_case("txt") {
        Some("text/plain")
    } else {
        None
    }
}

/// Reads the content type of one document object.
pub(crate) fn document_content_type(
    scope: &mut PinScope<'_, '_>,
    holder: Local<'_, Object>,
) -> String {
    let noted = noted_content_type(scope, holder);
    // A noted type wins, except for plain XML: the namespace of the document
    // element may still make it XHTML or SVG, and a creator notes
    // `application/xml` before it adds that element.
    if let Some(content_type) = noted.as_deref().filter(|noted| *noted != "application/xml") {
        return content_type.to_owned();
    }
    let root = root_of_receiver(scope, holder);
    // A document loaded from a resource reports the type its URL names. The
    // store knows only HTML and XML, and the harness serves XHTML, SVG and XML
    // all as `application/xml`, so the extension decides. A type a creator
    // noted wins over the URL: a `DOMParser` document carries the URL of the
    // page that parsed it.
    if noted.is_none()
        && root.is_some()
        && let Some(content_type) = resource_content_type(scope, holder)
    {
        return content_type.to_owned();
    }
    with_session(|session| {
        let root = root?;
        let document = &session.document;
        let content_type = document.content_type(root)?;
        // An XML document whose element is in the XHTML namespace is an XHTML
        // document. The store only knows HTML and XML.
        if content_type != "application/xml" {
            return Some(content_type.to_owned());
        }
        // A document the creator made from a namespace keeps that namespace in
        // its content type: XHTML reports `application/xhtml+xml` and SVG
        // reports `image/svg+xml`. MathML and an empty namespace stay XML.
        if document_element_has_namespace(document, root, XHTML_NAMESPACE) {
            return Some("application/xhtml+xml".to_owned());
        }
        if document_element_has_namespace(document, root, SVG_NAMESPACE) {
            return Some("image/svg+xml".to_owned());
        }
        Some(content_type.to_owned())
    })
    .flatten()
    .unwrap_or_else(|| "text/html".to_owned())
}
