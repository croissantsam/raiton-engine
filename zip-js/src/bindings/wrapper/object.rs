use super::*;
use crate::bindings::{element::*, node::*, support::*};
use crate::dom;
use crate::realm;
use crate::realm_local::RealmLocal;
use crate::with_session;
use std::cell::RefCell;
use std::collections::HashMap;
use v8::{
    AccessorConfiguration, Context, Global, IndexedPropertyHandlerConfiguration, Local, MapFnTo,
    NamedPropertyHandlerConfiguration, Object, ObjectTemplate, PinScope, PropertyAttribute,
};
use zip_dom::NodeId;

/// One template per wrapper shape in the open realm.
///
/// The accessors of a node wrapper are the same for every node of a shape, so a
/// template defines them once and each wrapper only gets its node id, prototype,
/// interface constructor and methods. Installing the accessors on every wrapper
/// made `document.createElement` slow: thousands of property definitions and
/// their map transitions for each tree a page builds.
static WRAPPER_TEMPLATES: RealmLocal<RefCell<HashMap<String, Global<ObjectTemplate>>>> =
    RealmLocal::new(Default::default);

/// Drops the wrapper templates of the realm that is closing.
pub(crate) fn clear_templates() {
    WRAPPER_TEMPLATES.clear_active();
}

/// Adds a read-only accessor to a wrapper template, and its hidden alias.
fn template_getter(
    scope: &mut PinScope<'_, '_>,
    template: Local<'_, ObjectTemplate>,
    name: &str,
    getter: impl MapFnTo<v8::AccessorNameGetterCallback> + Copy,
) {
    let Some(key) = string(scope, name) else {
        return;
    };
    let configuration = AccessorConfiguration::new(getter)
        .property_attribute(PropertyAttribute::READ_ONLY | PropertyAttribute::DONT_ENUM);
    template.set_accessor_with_configuration(key.into(), configuration);
    let hidden = format!("__zip${name}");
    let Some(hidden_key) = string(scope, &hidden) else {
        return;
    };
    let hidden_configuration = AccessorConfiguration::new(getter)
        .property_attribute(PropertyAttribute::READ_ONLY | PropertyAttribute::DONT_ENUM);
    template.set_accessor_with_configuration(hidden_key.into(), hidden_configuration);
    template_mark_builtin(scope, template, name);
}

/// Adds only the hidden alias of a read-only accessor to a wrapper template.
fn template_hidden_getter(
    scope: &mut PinScope<'_, '_>,
    template: Local<'_, ObjectTemplate>,
    name: &str,
    getter: impl MapFnTo<v8::AccessorNameGetterCallback> + Copy,
) {
    let hidden = format!("__zip${name}");
    let Some(hidden_key) = string(scope, &hidden) else {
        return;
    };
    let hidden_configuration = AccessorConfiguration::new(getter)
        .property_attribute(PropertyAttribute::READ_ONLY | PropertyAttribute::DONT_ENUM);
    template.set_accessor_with_configuration(hidden_key.into(), hidden_configuration);
}

/// Adds only the hidden alias of a read-write accessor to a wrapper template.
fn template_hidden_getter_setter(
    scope: &mut PinScope<'_, '_>,
    template: Local<'_, ObjectTemplate>,
    name: &str,
    getter: impl MapFnTo<v8::AccessorNameGetterCallback> + Copy,
    setter: impl MapFnTo<v8::AccessorNameSetterCallback> + Copy,
) {
    let hidden = format!("__zip${name}");
    let Some(hidden_key) = string(scope, &hidden) else {
        return;
    };
    let configuration = AccessorConfiguration::new(getter)
        .setter(setter)
        .property_attribute(PropertyAttribute::DONT_ENUM);
    template.set_accessor_with_configuration(hidden_key.into(), configuration);
}

/// Adds a read-write accessor to a wrapper template, and its hidden alias.
fn template_getter_setter(
    scope: &mut PinScope<'_, '_>,
    template: Local<'_, ObjectTemplate>,
    name: &str,
    getter: impl MapFnTo<v8::AccessorNameGetterCallback> + Copy,
    setter: impl MapFnTo<v8::AccessorNameSetterCallback> + Copy,
) {
    let Some(key) = string(scope, name) else {
        return;
    };
    let configuration = AccessorConfiguration::new(getter)
        .setter(setter)
        .property_attribute(PropertyAttribute::DONT_ENUM);
    template.set_accessor_with_configuration(key.into(), configuration);
    let hidden = format!("__zip${name}");
    let Some(hidden_key) = string(scope, &hidden) else {
        return;
    };
    let hidden_configuration = AccessorConfiguration::new(getter)
        .setter(setter)
        .property_attribute(PropertyAttribute::DONT_ENUM);
    template.set_accessor_with_configuration(hidden_key.into(), hidden_configuration);
    template_mark_builtin(scope, template, name);
}

/// Adds a method to a wrapper object without making it enumerable.
fn set_hidden_function(
    scope: &mut PinScope<'_, '_>,
    object: Local<'_, Object>,
    name: &str,
    callback: impl MapFnTo<v8::FunctionCallback>,
) {
    let Some(key) = string(scope, name) else {
        return;
    };
    let Some(function) = v8::Function::new(scope, callback) else {
        return;
    };
    object.define_own_property(
        scope,
        key.into(),
        function.into(),
        PropertyAttribute::DONT_ENUM,
    );
}

/// Marks an accessor of a template as a built-in property.
fn template_mark_builtin(
    scope: &mut PinScope<'_, '_>,
    template: Local<'_, ObjectTemplate>,
    name: &str,
) {
    let marker = format!("__zip$builtin${name}");
    let Some(key) = string(scope, &marker) else {
        return;
    };
    let value = v8::Boolean::new(scope, true);
    let attributes = PropertyAttribute::READ_ONLY
        | PropertyAttribute::DONT_ENUM
        | PropertyAttribute::DONT_DELETE;
    template.set_with_attr(key.into(), value.into(), attributes);
}

/// Returns the template of one wrapper shape, and makes it on first use.
fn wrapper_template<'s>(
    scope: &mut PinScope<'s, '_>,
    shape: &str,
    kind: Option<dom::NodeKind>,
    element_name: Option<&str>,
    namespace: Option<&str>,
    is_template: bool,
) -> Local<'s, ObjectTemplate> {
    if let Some(template) = WRAPPER_TEMPLATES.with(|cells| {
        cells
            .borrow()
            .get(shape)
            .map(|template| Local::new(scope, template))
    }) {
        return template;
    }
    let template = ObjectTemplate::new(scope);
    let is_document = kind == Some(dom::NodeKind::Document);
    let is_form = kind == Some(dom::NodeKind::Element) && element_name == Some("form");
    let is_select = kind == Some(dom::NodeKind::Element) && element_name == Some("select");
    if is_document {
        let named = NamedPropertyHandlerConfiguration::new()
            .getter(document_named_getter)
            .query(document_named_query)
            .enumerator(document_named_enumerator)
            .flags(v8::PropertyHandlerFlags::NON_MASKING);
        template.set_named_property_handler(named);
        let indexed = IndexedPropertyHandlerConfiguration::new()
            .getter(document_indexed_getter)
            .query(document_indexed_query);
        template.set_indexed_property_handler(indexed);
    } else if is_form {
        let named = NamedPropertyHandlerConfiguration::new()
            .getter(form_named_getter)
            .query(form_named_query)
            .deleter(form_named_deleter)
            .definer(form_named_definer);
        template.set_named_property_handler(named);
        let indexed = IndexedPropertyHandlerConfiguration::new()
            .getter(form_indexed_getter)
            .query(form_indexed_query)
            .deleter(form_indexed_deleter);
        template.set_indexed_property_handler(indexed);
    } else if is_select {
        let indexed = IndexedPropertyHandlerConfiguration::new()
            .getter(select_indexed_getter)
            .setter(select_indexed_setter)
            .query(select_indexed_query)
            .enumerator(select_indexed_enumerator)
            .definer(select_indexed_definer)
            .descriptor(select_indexed_descriptor);
        template.set_indexed_property_handler(indexed);
    }
    template_hidden_getter(scope, template, "nodeType", node_get_type);
    template_getter(scope, template, "nodeName", node_get_name);
    template_getter(scope, template, "parentNode", node_get_parent);
    template_getter(scope, template, "firstChild", node_get_first_child);
    template_getter(scope, template, "lastChild", node_get_last_child);
    match kind {
        Some(dom::NodeKind::Element) => {
            template_getter_setter(
                scope,
                template,
                "textContent",
                element_get_text,
                element_set_text,
            );
            template_getter(scope, template, "tagName", element_get_tag);
            template_getter(scope, template, "namespaceURI", element_get_namespace_uri);
            template_getter(scope, template, "prefix", element_get_prefix);
            template_getter(scope, template, "localName", element_get_local_name);
            if is_template {
                template_getter(scope, template, "content", element_get_content);
            }
            template_getter_setter(scope, template, "id", element_get_id, element_set_id);
            let is_svg = namespace == Some("http://www.w3.org/2000/svg");
            if !is_svg {
                template_getter_setter(
                    scope,
                    template,
                    "className",
                    element_get_class,
                    element_set_class,
                );
            }
            template_hidden_getter_setter(
                scope,
                template,
                "innerHTML",
                element_get_inner_html,
                element_set_inner_html,
            );
        }
        Some(dom::NodeKind::Text | dom::NodeKind::Comment) => {}
        Some(dom::NodeKind::ProcessingInstruction) => {
            template_getter_setter(
                scope,
                template,
                "data",
                character_get_data,
                character_set_data,
            );
            template_getter_setter(
                scope,
                template,
                "nodeValue",
                character_get_data,
                character_set_data,
            );
        }
        _ => {}
    }
    WRAPPER_TEMPLATES.with(|cells| {
        cells
            .borrow_mut()
            .insert(shape.to_owned(), Global::new(scope, template));
    });
    template
}
/// Builds the wrapper object of one node, or returns the one the page has.
///
/// A node has one wrapper for the whole page, whichever realm reads it first,
/// and that wrapper carries the prototypes of the realm that owns the node: the
/// page realm for a page node, the frame realm for a node of a frame document.
/// A frame therefore reads a page node as the page sees it, and `===` holds
/// across the frame boundary, as it does in a browser.
pub(crate) fn node_object<'s>(scope: &mut PinScope<'s, '_>, node: NodeId) -> Local<'s, Object> {
    if let Some(object) = realm::node_wrapper(scope, node) {
        return object;
    }
    let object = match realm::context_of_node(scope, node) {
        Some(context) => {
            // The wrapper is made in the realm of its node, so its prototypes
            // and its class table are the ones the node belongs to. A detached
            // node has no realm and takes the one that reads it.
            let scope = &mut v8::ContextScope::new(scope, context);
            build_node_object(scope, node)
        }
        None => build_node_object(scope, node),
    };
    realm::remember_wrapper(scope, node, object);
    object
}
/// Returns the realm of an object: the context in which it was made.
///
/// A method of a frame realm can be called with a document or a node of the
/// page as `this`. The DOM standard creates a node in the realm of its node
/// document, so a creator reads the realm of its receiver from the context in
/// which that receiver was made.
pub(crate) fn realm_of_object<'s>(
    scope: &PinScope<'s, '_>,
    object: Local<'_, Object>,
) -> Option<Local<'s, Context>> {
    // A node takes the realm of its node document. A frame document names that
    // realm even when the wrapper of the document was first made in the page
    // realm, as the parser makes it before the frame opens.
    if let Some(node) = node_from_object(scope, object)
        && let Some(root) = with_session(|session| {
            let document = &session.document;
            let mut current = node;
            loop {
                match document.node(current)?.parent() {
                    Some(parent) => current = parent,
                    None => return Some(current),
                }
            }
        })
        .flatten()
        && let Some(context) = realm::context_of_root(scope, root)
    {
        return Some(context);
    }
    object.get_creation_context(scope)
}

/// Builds the wrapper object of one node in the current realm and caches it
/// there.
pub(crate) fn build_node_object<'s>(
    scope: &mut PinScope<'s, '_>,
    node: NodeId,
) -> Local<'s, Object> {
    if let Some(object) = cached_node(scope, node) {
        return object;
    }
    // The name handler of a form must not see the internal properties of its
    // wrapper while the wrapper is built: each miss would call the JavaScript
    // helper and make `document.createElement("form")` many times slower.
    let _form_hook = super::form::enter_form_hook();
    let kind = with_session(|session| dom::kind(&session.document, node)).flatten();
    let element_name =
        with_session(|session| session.document.element_name(node).map(str::to_owned)).flatten();
    if kind == Some(dom::NodeKind::Element)
        && matches!(
            element_name.as_deref(),
            Some("animate" | "set" | "animateMotion" | "animateTransform" | "animateColor")
        )
    {
        crate::smil::ensure_lazy(scope);
    }
    let namespace = if kind == Some(dom::NodeKind::Element) {
        with_session(|session| {
            session
                .document
                .element_namespace_uri(node)
                .map(str::to_owned)
        })
        .flatten()
    } else {
        None
    };
    let is_template = kind == Some(dom::NodeKind::Element) && is_template_node(node);
    let shape = format!(
        "{:?}|{}|{}|{}|{}",
        kind,
        element_name.as_deref().unwrap_or(""),
        namespace.as_deref().unwrap_or(""),
        is_template,
        kind.map(dom::NodeKind::prototype_name).unwrap_or("")
    );
    let template = wrapper_template(
        scope,
        &shape,
        kind,
        element_name.as_deref(),
        namespace.as_deref(),
        is_template,
    );
    let object = template
        .new_instance(scope)
        .unwrap_or_else(|| Object::new(scope));
    if let Some(key) = string(scope, "__node") {
        let id = v8::Number::new(scope, f64::from(node.get())).into();
        let attributes = PropertyAttribute::READ_ONLY
            | PropertyAttribute::DONT_ENUM
            | PropertyAttribute::DONT_DELETE;
        object.define_own_property(scope, key.into(), id, attributes);
    }
    if let Some(kind) = kind {
        if let Some(prototype) = prototype(scope, kind) {
            object.set_prototype(scope, prototype);
        }
        if kind == dom::NodeKind::Doctype {
            crate::bindings::document::set_prototype_to(scope, object, "DocumentType");
        }
    }
    if let Some(dom::NodeKind::Element) = kind {
        // The wrapper keeps `Element.prototype`, and its own `constructor`
        // names the interface of its tag.
        if let Some(function) = crate::js_modules::lookup(scope, "__zipElementInterfaceConstructor")
            && function.is_function()
            && let Some(constructor) = string(scope, "constructor")
            && let Some(interface) = {
                let global = scope.get_current_context().global(scope);
                function
                    .cast::<v8::Function>()
                    .call(scope, global.into(), &[object.into()])
            }
            && !interface.is_null_or_undefined()
        {
            object.define_own_property(
                scope,
                constructor.into(),
                interface,
                PropertyAttribute::DONT_ENUM,
            );
            let is_svg = namespace.as_deref() == Some("http://www.w3.org/2000/svg");
            let is_mathml = namespace.as_deref() == Some("http://www.w3.org/1998/Math/MathML");
            let is_html_option = namespace.as_deref() == Some("http://www.w3.org/1999/xhtml")
                && element_name.as_deref() == Some("option");
            let is_html_body = namespace.as_deref() == Some("http://www.w3.org/1999/xhtml")
                && element_name.as_deref() == Some("body");
            let is_html_select = namespace.as_deref() == Some("http://www.w3.org/1999/xhtml")
                && element_name.as_deref() == Some("select");
            let is_html_resource = namespace.as_deref() == Some("http://www.w3.org/1999/xhtml")
                && matches!(
                    element_name.as_deref(),
                    Some("link" | "meta" | "source" | "style")
                );
            if (is_svg
                || is_mathml
                || is_html_option
                || is_html_body
                || is_html_select
                || is_html_resource)
                && interface.is_object()
                && let Some(proto_key) = string(scope, "prototype")
                && let Some(proto_value) = interface
                    .to_object(scope)
                    .and_then(|obj| obj.get(scope, proto_key.into()))
                && let Some(proto_object) = proto_value.to_object(scope)
            {
                object.set_prototype(scope, proto_object.into());
            }
        }
        set_hidden_function(scope, object, "setAttribute", element_set_attribute);
        set_hidden_function(scope, object, "getAttribute", element_get_attribute);
    }
    crate::bindings::guard_dom_object(scope, object);
    object
}
