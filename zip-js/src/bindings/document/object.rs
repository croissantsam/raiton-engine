use super::super::support::*;
use super::super::wrapper;
use super::super::wrapper::*;
use super::*;
use crate::with_session;
use v8::{Local, Object, PinScope};
use zip_dom::NodeId;

/// Builds the `document` object of the page.
pub(crate) fn document_object<'s>(scope: &mut PinScope<'s, '_>) -> Local<'s, Object> {
    let Some(root) = with_session(|session| session.document.root()) else {
        return Object::new(scope);
    };
    document_object_for(scope, root)
}

/// Builds the `document` object of `root`, with every method it needs.
///
/// The wrapper of one node is cached, so a second call for the same root
/// returns the same object.
pub(crate) fn document_object_for<'s>(
    scope: &mut PinScope<'s, '_>,
    root: NodeId,
) -> Local<'s, Object> {
    // The wrapper is cached by node, and the installers below compile their
    // JavaScript, so a second call for the same root must return the cached
    // object without installing anything again. `ownerDocument` reads this on
    // every call, and a test file reads it many times per test.
    let existing =
        wrapper::cached_node(scope, root).or_else(|| crate::realm::node_wrapper(scope, root));
    if let Some(existing) = existing
        && is_document_object(scope, existing)
    {
        return existing;
    }
    // The classes and the module hooks belong to the realm, not to one
    // document, and they compile their JavaScript. A second document must not
    // install them again: `dom/common.js` creates two documents per test.
    let realm_installed = realm_surface(scope);
    if !realm_installed {
        install_classes(scope);
        // The methods go onto `Document.prototype` before a module wraps one:
        // `processing` and `attrs` keep the creator they find and call it.
        install_document_methods(scope);
    }
    let document = node_object(scope, root);
    set_prototype_to_document(scope, document, root);
    set_getter_setter(
        scope,
        document,
        "title",
        document_get_title,
        document_set_title,
    );
    set_getter(scope, document, "contentType", document_get_content_type);
    set_getter_setter(
        scope,
        document,
        "location",
        document_get_location,
        document_set_location,
    );
    set_getter(scope, document, "compatMode", document_get_compat_mode);
    set_getter(scope, document, "readyState", document_get_ready_state);
    set_getter(scope, document, "characterSet", document_get_character_set);
    set_getter(scope, document, "charset", document_get_character_set);
    set_getter(scope, document, "inputEncoding", document_get_character_set);
    set_getter(scope, document, "URL", document_get_url);
    set_getter(scope, document, "documentURI", document_get_url);
    set_getter_setter(
        scope,
        document,
        "body",
        document_get_body,
        document_set_body,
    );
    set_getter(scope, document, "head", document_get_head);
    set_getter(scope, document, "doctype", document_get_doctype);
    set_getter(
        scope,
        document,
        "documentElement",
        document_get_document_element,
    );
    // The old name of the same getter: `DOMParser` cases of the suite read
    // `rootElement` on a parsed document.
    set_getter(
        scope,
        document,
        "rootElement",
        document_get_document_element,
    );
    install_parent_node(scope, document);
    if !realm_installed {
        crate::js_modules::set_function(scope, "__zipNewDocument", document_new);
        crate::js_modules::set_function(scope, "__zipDocumentObject", document_of_node);
        crate::js_modules::set_function(scope, "__zipCreateHTMLDocument", create_html_document);
        crate::js_modules::set_function(scope, "__zipCreateDocument", create_document);
        crate::js_modules::set_function(scope, "__zipCloneDocument", clone_document);
        crate::js_modules::set_function(scope, "__zipDoctypePart", doctype_part);
        crate::js_modules::set_function(scope, "__zipCreateDocumentType", create_document_type);
        // These three compile JavaScript, and what they install belongs to the
        // realm, not to one document.
        crate::range::install_document(scope, document);
        crate::iterator::install_document(scope, document);
        crate::processing::install_document(scope, document);
        mark_realm_surface(scope);
    }
    // These only set functions on the object, so every document gets them.
    crate::mutation::install_document(scope, document);
    crate::selection::install_document(scope, document);
    crate::collections::install_document(scope, document);
    crate::tokens::install_document(scope, document);
    crate::attrs::install_document(scope, document);
    crate::namespaces::install_document(scope, document);
    crate::interfaces::install_document(scope, document);
    crate::dataset::install_document(scope, document);
    crate::order::install_document(scope, document);
    crate::style::install_document(scope, document);
    crate::parser::install_document(scope, document);
    set_getter(
        scope,
        document,
        "implementation",
        document_implementation_for,
    );
    crate::traversal::install_factory(scope, document, "createTreeWalker", "__zipCreateTreeWalker");
    crate::traversal::install_factory(scope, document, "createRange", "__zipCreateRange");
    // A doctype also reaches the page through `firstChild`, which builds its
    // wrapper elsewhere, so the wrapper goes into the cache now with the
    // `DocumentType` interface.
    if let Some(doctype) = with_session(|session| session.document.doctype_of(root)).flatten() {
        doctype_object(scope, doctype);
    }
    mark_document_object(scope, document);
    crate::bindings::guard_dom_object(scope, document);
    document
}

/// The namespace URI of the HTML elements.
pub(crate) const XHTML_NAMESPACE: &str = "http://www.w3.org/1999/xhtml";

/// The namespace of an SVG document, which reports `image/svg+xml`.
pub(crate) const SVG_NAMESPACE: &str = "http://www.w3.org/2000/svg";

/// The name of the property that marks the realm surface as installed.
pub(crate) const REALM_SURFACE: &str = "__zipRealmSurface";

/// The name of the property that marks a wrapper as a built document object.
pub(crate) const DOCUMENT_OBJECT: &str = "__zipDocumentObjectBuilt";

/// Returns whether `object` already carries the document methods.
///
/// A root node can have a plain wrapper, for example the one the parser creates
/// before it hands the root over, so the cache alone does not say that the
/// document object is ready.
pub(crate) fn is_document_object(scope: &mut PinScope<'_, '_>, object: Local<'_, Object>) -> bool {
    let Some(key) = string(scope, DOCUMENT_OBJECT) else {
        return false;
    };
    object
        .get(scope, key.into())
        .is_some_and(|value| value.is_true())
}

/// Marks `object` as a built document object.
pub(crate) fn mark_document_object(scope: &mut PinScope<'_, '_>, object: Local<'_, Object>) {
    if let Some(key) = string(scope, DOCUMENT_OBJECT) {
        object.set(scope, key.into(), v8::Boolean::new(scope, true).into());
    }
}

/// Returns whether the realm classes and module hooks are already installed.
pub(crate) fn realm_surface(scope: &mut PinScope<'_, '_>) -> bool {
    let global = scope.get_current_context().global(scope);
    let Some(key) = string(scope, REALM_SURFACE) else {
        return false;
    };
    global
        .get(scope, key.into())
        .is_some_and(|value| value.is_true())
}

/// Marks the realm classes and module hooks as installed.
pub(crate) fn mark_realm_surface(scope: &mut PinScope<'_, '_>) {
    let global = scope.get_current_context().global(scope);
    if let Some(key) = string(scope, REALM_SURFACE) {
        global.set(scope, key.into(), v8::Boolean::new(scope, true).into());
    }
}

/// Returns the prototype object of the interface `name` of the realm.
pub(crate) fn interface_prototype<'s>(
    scope: &mut PinScope<'s, '_>,
    name: &str,
) -> Option<Local<'s, Object>> {
    let global = scope.get_current_context().global(scope);
    let constructor = string(scope, name)
        .and_then(|key| global.get(scope, key.into()))?
        .to_object(scope)?;
    string(scope, "prototype")
        .and_then(|key| constructor.get(scope, key.into()))?
        .to_object(scope)
}

/// Runs `body` in the realm of the object `receiver`.
///
/// A method of a frame realm can be called with a document of the page as
/// `this`. The DOM standard creates a node in the realm of its node document,
/// so a creator enters the realm of its receiver: the context in which the
/// document object was made.
pub(crate) fn in_realm_of<'s>(
    scope: &mut PinScope<'s, '_>,
    receiver: Local<'_, Object>,
    body: impl FnOnce(&mut PinScope<'s, '_>),
) {
    match wrapper::realm_of_object(scope, receiver) {
        Some(context) => {
            let scope = &mut v8::ContextScope::new(scope, context);
            body(scope);
        }
        None => body(scope),
    }
}
