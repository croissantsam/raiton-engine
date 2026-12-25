use super::super::support::*;
use super::super::wrapper;
use super::*;
use v8::{FunctionCallbackArguments, Local, Object, PinScope, ReturnValue, Value};

/// Installs the methods of `Document` on `Document.prototype`.
///
/// A method of the interface lives on the prototype object, as WebIDL says, so
/// a method of a frame realm can be called with a document of the page as
/// `this`. The node it creates then belongs to the realm of that document, not
/// to the realm that runs the method.
pub(crate) fn install_document_methods(scope: &mut PinScope<'_, '_>) {
    let Some(prototype) = interface_prototype(scope, "Document") else {
        return;
    };
    set_function(scope, prototype, "write", document_write);
    set_function(scope, prototype, "writeln", document_writeln);
    set_function(scope, prototype, "open", document_open);
    set_function(scope, prototype, "close", document_close);
    set_function(scope, prototype, "execCommand", document_exec_command);
    set_function(scope, prototype, "createElement", document_create_element);
    set_function(
        scope,
        prototype,
        "createElementNS",
        document_create_element_ns,
    );
    set_function(scope, prototype, "createComment", document_create_comment);
    set_function(scope, prototype, "createTextNode", document_create_text);
    set_function(
        scope,
        prototype,
        "createProcessingInstruction",
        document_create_processing_instruction,
    );
    set_function(
        scope,
        prototype,
        "createCDATASection",
        document_create_cdata_section,
    );
    set_function(
        scope,
        prototype,
        "createDocumentFragment",
        document_create_fragment,
    );
    set_function(scope, prototype, "adoptNode", document_adopt_node);
    set_function(scope, prototype, "importNode", document_import_node);
    set_function(
        scope,
        prototype,
        "getElementById",
        document_get_element_by_id,
    );
    set_function(
        scope,
        prototype,
        "createAttribute",
        document_create_attribute,
    );
    set_function(
        scope,
        prototype,
        "createAttributeNS",
        document_create_attribute_ns,
    );
    install_realm_wrappers(scope);
}

/// Wraps the methods whose result must belong to the realm of their receiver.
///
/// `Node.prototype.cloneNode` and `Range.prototype.cloneContents` build a node,
/// and the DOM standard gives that node to the realm of the node document of
/// the receiver, not to the realm that runs the method.
pub(crate) fn install_realm_wrappers(scope: &mut PinScope<'_, '_>) {
    if let Some(node) = wrapper::prototype_object(scope, "node") {
        set_function(scope, node, "cloneNode", node_clone_in_realm);
    }
    // `Range.prototype.cloneContents` is JavaScript of `range.rs` that reads the
    // `document` of the realm where it was compiled. The original stays under a
    // private name of the prototype, so the wrapper calls the method of the
    // realm that receives the call.
    if let Some(range) = interface_prototype(scope, "Range")
        && let (Some(method), Some(private)) = (
            string(scope, "cloneContents").and_then(|key| range.get(scope, key.into())),
            string(scope, "__zipRealmCloneContents"),
        )
    {
        range.set(scope, private.into(), method);
        set_function(scope, range, "cloneContents", range_clone_contents_in_realm);
    }
}

/// Runs `Node.prototype.cloneNode` in the realm of its node.
pub(crate) fn node_clone_in_realm(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    return_value: ReturnValue<'_, Value>,
) {
    in_realm_of(scope, arguments.this(), |scope| {
        super::super::tree::node_clone(scope, arguments, return_value);
    });
}

/// Runs `Range.prototype.cloneContents` in the realm of its range.
pub(crate) fn range_clone_contents_in_realm(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let Some(context) = wrapper::realm_of_object(scope, arguments.this()) else {
        return;
    };
    let scope = &mut v8::ContextScope::new(scope, context);
    let Some(range) = interface_prototype(scope, "Range") else {
        return;
    };
    let Some(method) =
        string(scope, "__zipRealmCloneContents").and_then(|key| range.get(scope, key.into()))
    else {
        return;
    };
    let Ok(function) = Local::<v8::Function>::try_from(method) else {
        return;
    };
    if let Some(value) = function.call(scope, arguments.this().into(), &[]) {
        return_value.set(value);
    }
}

/// Calls the factory `global_name` of the realm that runs the method.
pub(crate) fn call_realm_factory(
    scope: &mut PinScope<'_, '_>,
    receiver: Local<'_, Object>,
    global_name: &str,
    args: &[Local<'_, Value>],
    return_value: &mut ReturnValue<'_, Value>,
) {
    let Some(function) = crate::js_modules::lookup(scope, global_name)
        .and_then(|value| Local::<v8::Function>::try_from(value).ok())
    else {
        return;
    };
    if let Some(value) = function.call(scope, receiver.into(), args) {
        return_value.set(value);
    }
}
