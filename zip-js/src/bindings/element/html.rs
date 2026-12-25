use super::super::support::*;
use super::super::wrapper::*;
use crate::dom;
use crate::{with_session, with_session_mut};
use v8::{FunctionCallbackArguments, Local, PinScope, ReturnValue, Value};
use zip_dom::NodeId;
/// Replaces the children of an element with a parsed fragment.
///
/// `xml` selects the XML parser: a markup error then throws `SyntaxError` and
/// leaves the tree unchanged.
pub(crate) fn apply_inner_html(scope: &mut PinScope<'_, '_>, node: NodeId, html: &str, xml: bool) {
    let run_scripts = if xml {
        false
    } else {
        let object = node_object(scope, node);
        let raw_options: Local<'_, Value> = v8::undefined(scope).into();
        let options =
            crate::positional::resolve_parser_options(scope, object, "innerHTML", raw_options)
                .unwrap_or(raw_options);
        crate::positional::option_flag(scope, options, "runScripts")
    };
    let observing = crate::mutation::observing(scope);
    let before = session_children(node);
    let result = if xml {
        match with_session_mut(|session| dom::set_xml_inner_html(&mut session.document, node, html))
        {
            Some(Ok(true)) => Ok(()),
            Some(Ok(false)) => {
                throw_dom_exception(scope, "SyntaxError", "the markup is not well-formed XML");
                return;
            }
            Some(Err(error)) => Err(error),
            None => return,
        }
    } else {
        match with_session_mut(|session| dom::set_inner_html(&mut session.document, node, html)) {
            Some(Ok(())) => Ok(()),
            Some(Err(error)) => Err(error),
            None => return,
        }
    };
    match result {
        Ok(()) => {
            crate::shadow::notify(scope, node);
            let added = session_children(node);
            if !run_scripts {
                for child in &added {
                    crate::connection::mark_subtree(*child);
                }
            }
            crate::custom_elements::upgrade_nodes(scope, &added);
            crate::connection::post_connection(scope, node, &added);
            crate::interfaces::form_inserted(scope, node);
            if observing {
                let after = session_children(node);
                // A node with no children keeps none when the text is empty, so
                // the write changes nothing and announces no record.
                if !before.is_empty() || !after.is_empty() {
                    crate::mutation::announce_child_list(scope, node, &after, &before, None, None);
                }
            }
            if !before.is_empty() {
                crate::interfaces::focus_tree_removed(scope, &before);
            }
        }
        Err(error) => throw_dom_error(scope, error),
    }
}

/// Replaces the children of an element for the page global.
///
/// The third argument says whether the owner document is an XML one: the
/// markup then parses as XML and a syntax error throws `SyntaxError`.
pub(crate) fn set_inner_html(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    _return_value: ReturnValue<'_, Value>,
) {
    let Some(node) = node_argument(scope, arguments.get(0)) else {
        throw_type_error(scope, "not a DOM node");
        return;
    };
    let html = arguments.get(1).to_rust_string_lossy(scope);
    let xml = arguments.get(2).is_true();
    apply_inner_html(scope, node, &html, xml);
}
/// Reads `Element.outerHTML`.
pub(crate) fn outer_html(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let Some(node) = node_argument(scope, arguments.get(0)) else {
        return;
    };
    if arguments.get(1).is_true() {
        match with_session(|session| dom::outer_html_xml(&session.document, node)) {
            Some(Some(markup)) => {
                if let Some(markup) = string(scope, &markup) {
                    return_value.set(markup.into());
                }
            }
            Some(None) => throw_dom_exception(
                scope,
                "InvalidStateError",
                "the node cannot be serialized as XML",
            ),
            None => {}
        }
        return;
    }
    let markup =
        with_session(|session| dom::outer_html(&session.document, node)).unwrap_or_default();
    if let Some(markup) = string(scope, &markup) {
        return_value.set(markup.into());
    }
}

/// Runs the `Element.outerHTML` setter.
pub(crate) fn set_outer_html(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    _return_value: ReturnValue<'_, Value>,
) {
    let Some(node) = node_argument(scope, arguments.get(0)) else {
        throw_type_error(scope, "not a DOM node");
        return;
    };
    let html = arguments.get(1).to_rust_string_lossy(scope);
    let run_scripts = {
        let object = node_object(scope, node);
        let raw_options: Local<'_, Value> = v8::undefined(scope).into();
        let options =
            crate::positional::resolve_parser_options(scope, object, "outerHTML", raw_options)
                .unwrap_or(raw_options);
        crate::positional::option_flag(scope, options, "runScripts")
    };
    let parent_kind = with_session(|session| {
        let document = &session.document;
        let parent = document.node(node).and_then(|node| node.parent())?;
        dom::kind(document, parent)
    })
    .flatten();
    if parent_kind == Some(dom::NodeKind::Document) {
        throw_dom_exception(
            scope,
            "NoModificationAllowedError",
            "the element is the root of a document",
        );
        return;
    }
    if parent_kind.is_none() {
        return;
    }
    let parent = with_session(|session| session.document.node(node).and_then(|node| node.parent()))
        .flatten();
    let observing = crate::mutation::observing(scope);
    let (previous, next) = if observing {
        session_siblings(node)
    } else {
        (None, None)
    };
    let added =
        match with_session_mut(|session| dom::set_outer_html(&mut session.document, node, &html)) {
            Some(Ok(added)) => added,
            Some(Err(error)) => {
                throw_dom_error(scope, error);
                return;
            }
            None => return,
        };
    if let Some(parent) = parent {
        crate::shadow::notify(scope, parent);
        if !run_scripts {
            for child in &added {
                crate::connection::mark_subtree(*child);
            }
        }
        crate::connection::post_connection(scope, parent, &added);
    }
    if observing && let Some(parent) = parent {
        crate::mutation::announce_child_list(scope, parent, &added, &[node], previous, next);
    }
    crate::interfaces::focus_tree_removed(scope, &[node]);
}

/// Runs `getAttribute`.
pub(crate) fn element_get_attribute(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let Some(node) = node_from_object(scope, arguments.this()) else {
        return;
    };
    let name = arguments.get(0).to_rust_string_lossy(scope);
    // An HTML element lowercases the name, as `setAttribute` does.
    let name = with_session(|session| dom::attribute_name(&session.document, node, &name))
        .unwrap_or_else(|| name.to_ascii_lowercase());
    let value = with_session(|session| {
        let element = session.document.node(node)?.as_element()?;
        element
            .attributes()
            .iter()
            .find(|attribute| {
                let qualified = match attribute.prefix() {
                    Some(prefix) => format!("{prefix}:{}", attribute.name()),
                    None => attribute.name().to_owned(),
                };
                qualified == name
            })
            .map(|attribute| attribute.value().to_owned())
    });
    match value {
        Some(Some(value)) => {
            if let Some(value) = string(scope, &value) {
                return_value.set(value.into());
            }
        }
        Some(None) => return_value.set(v8::null(scope).into()),
        None => {}
    }
}
