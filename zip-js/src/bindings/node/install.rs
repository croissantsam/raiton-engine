use super::*;
use crate::ScriptError;
use crate::bindings::{element::*, query::*, support::*, tree::*, wrapper::*};
use v8::{FunctionCallbackArguments, PinScope, ReturnValue, Value};
/// Adds the tree methods that every node wrapper shares to `Node.prototype`.
pub(crate) fn install_node_methods(scope: &mut PinScope<'_, '_>) -> Result<(), ScriptError> {
    let node =
        prototype_object(scope, "node").ok_or_else(|| error("cannot find the Node prototype"))?;
    set_function(scope, node, "appendChild", node_append_child);
    set_function(scope, node, "removeChild", node_remove_child);
    set_function(scope, node, "insertBefore", node_insert_before);
    set_function(scope, node, "remove", node_remove);
    set_function(scope, node, "cloneNode", node_clone);
    set_function(scope, node, "contains", node_contains);
    set_function(scope, node, "getRootNode", node_get_root_node);
    set_function(scope, node, "isSameNode", node_is_same);
    set_function(scope, node, "replaceChild", node_replace_child);
    crate::js_modules::set_function(scope, "__zipNodeRead", node_read);
    crate::js_modules::set_function(scope, "__zipSetData", node_set_data);
    crate::js_modules::set_function(scope, "__zipSetTextContent", node_set_text_content);
    crate::js_modules::set_function(scope, "__zipReplaceAll", node_replace_all);
    crate::js_modules::set_function(scope, "__zipWholeText", node_whole_text);
    crate::js_modules::set_function(scope, "__zipQuerySelector", node_query_selector);
    crate::js_modules::set_function(scope, "__zipSupportsSelector", supports_selector);
    crate::js_modules::set_function(scope, "__zipParseSelector", parse_selector);
    crate::js_modules::set_function(scope, "__zipQueryAll", node_query_all);
    crate::js_modules::set_function(scope, "__zipMatches", node_matches);
    crate::js_modules::set_function(scope, "__zipClosest", node_closest);
    crate::js_modules::set_function(scope, "__zipChildAt", child_at);
    crate::js_modules::set_function(scope, "__zipChildCount", child_count);
    crate::js_modules::set_function(scope, "__zipDocumentRevision", document_revision);
    crate::js_modules::set_function(scope, "__zipInnerHTML", inner_html);
    crate::js_modules::set_function(scope, "__zipSetInnerHTML", set_inner_html);
    crate::js_modules::set_function(scope, "__zipOuterHTML", outer_html);
    crate::js_modules::set_function(scope, "__zipSetOuterHTML", set_outer_html);
    crate::js_modules::set_function(scope, "__zipConstructNode", construct_node);
    crate::js_modules::set_function(scope, "__zipIsNode", node_brand);
    crate::js_modules::set_function(scope, "__zipIsProxy", value_is_proxy);
    install_text_surface(scope)?;
    Ok(())
}

/// The JavaScript of the `textContent` setter and of `Text.wholeText`.
///
/// The accessors stay in JavaScript because a V8 accessor callback sees only
/// the object that holds the accessor, and `textContent` lives on
/// `Node.prototype`, above the receiver it must read. The getter of
/// `textContent` is the one `classes.js` installed, which already reads the
/// receiver; this adds the setter next to it.
/// Compiles the `textContent` setter and the `wholeText` getter.
pub(crate) fn install_text_surface(scope: &mut PinScope<'_, '_>) -> Result<(), ScriptError> {
    crate::js_modules::run(scope, "src/bindings/node/text_surface.js")
}

/// Reports whether a value is a genuine node wrapper (brand check).
fn node_brand(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let value = arguments.get(0);
    let is_node = value
        .to_object(scope)
        .and_then(|object| node_from_object(scope, object))
        .is_some();
    return_value.set(v8::Boolean::new(scope, is_node).into());
}

/// Reports whether a value is a JavaScript Proxy.
fn value_is_proxy(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    return_value.set(v8::Boolean::new(scope, arguments.get(0).is_proxy()).into());
}
