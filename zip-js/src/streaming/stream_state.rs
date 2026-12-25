use super::*;
use crate::bindings::{node_from_object, node_object, string};
use crate::dom;
use crate::with_session_mut;
use html5lib_parser::{FragmentStream, Namespace as ParserNamespace};
use v8::{Local, Object, PinScope, Value};
use zip_dom::{Document, Namespace, NodeData, NodeId};

// ------------------------------------------------------------------- state --

pub(super) struct ScriptTask {
    pub(super) node: NodeId,
    pub(super) blocking: bool,
}

pub(super) struct StreamState {
    pub(super) parser: FragmentStream<HtmlStreamSink>,
    pub(super) handle: u32,
    pub(super) safe: bool,
    pub(super) run_scripts: bool,
    pub(super) finished: bool,
    pub(super) template_target: bool,
    pub(super) intended_document: Option<NodeId>,
    pub(super) queued_input: std::collections::VecDeque<String>,
    pub(super) blocked: Option<u32>,
    pub(super) tasks: HashMap<u32, ScriptTask>,
    pub(super) next_task: u32,
    pub(super) deferred: Vec<(NodeId, String)>,
    pub(super) close_requested: bool,
    pub(super) abort_requested: bool,
}

pub(super) fn stream_state_take(handle: u32) -> Option<StreamState> {
    STREAMS.with(|cell| cell.borrow_mut().remove(&handle))
}

pub(super) fn stream_state_put(state: StreamState) {
    STREAMS.with(|cell| {
        cell.borrow_mut().insert(state.handle, state);
    });
}

pub(super) fn node_is_connected(scope: &mut PinScope<'_, '_>, node: NodeId) -> bool {
    if with_session_mut(|session| dom::is_connected(&session.document, node)).unwrap_or(false) {
        return true;
    }
    let object = node_object(scope, node);
    if let Some(key) = string(scope, "isConnected")
        && let Some(value) = object.get(scope, key.into())
        && value.boolean_value(scope)
    {
        return true;
    }
    // A shadow root is detached in the DOM arena; its host gives connection.
    let global = scope.get_current_context().global(scope);
    if let Some(hook) = crate::js_modules::lookup(scope, "__zipShadowHost")
        && hook.is_function()
    {
        let hook = hook.cast::<v8::Function>();
        let try_catch = std::pin::pin!(v8::TryCatch::new(scope));
        let try_catch = try_catch.init();
        if let Some(host) = hook.call(&try_catch, global.into(), &[object.into()])
            && !host.is_null_or_undefined()
            && let Some(host_object) = host.to_object(&try_catch)
            && let Some(host_node) = node_from_object(&try_catch, host_object)
        {
            return with_session_mut(|session| dom::is_connected(&session.document, host_node))
                .unwrap_or(false);
        }
    }
    false
}

pub(super) fn target_is_connected(scope: &mut PinScope<'_, '_>, target: NodeId) -> bool {
    node_is_connected(scope, target)
}

pub(super) fn option_flag(
    scope: &mut PinScope<'_, '_>,
    options: Local<'_, Value>,
    name: &str,
) -> bool {
    let Ok(object) = Local::<Object>::try_from(options) else {
        return false;
    };
    let Some(key) = string(scope, name) else {
        return false;
    };
    let Some(value) = object.get(scope, key.into()) else {
        return false;
    };
    value.boolean_value(scope)
}

pub(super) fn is_script_element(document: &Document, node: NodeId) -> bool {
    document
        .node(node)
        .and_then(|node| node.data().as_element())
        .is_some_and(|element| {
            element.name().eq_ignore_ascii_case("script")
                && matches!(element.namespace(), Namespace::Html | Namespace::Svg)
        })
}

pub(super) fn is_html_element(document: &Document, node: NodeId) -> bool {
    document
        .node(node)
        .and_then(|node| node.data().as_element())
        .is_some_and(|element| element.namespace() == Namespace::Html && element.name() == "html")
}

pub(super) fn is_plain_document_fragment(
    scope: &mut PinScope<'_, '_>,
    document: &Document,
    node: NodeId,
) -> bool {
    let is_fragment = document
        .node(node)
        .is_some_and(|node| matches!(node.data(), NodeData::TemplateContents));
    if !is_fragment {
        return false;
    }
    // Template contents have a template parent in the store; a shadow root
    // has the hidden flag on its wrapper.
    if document
        .node(node)
        .and_then(|node| node.parent())
        .is_some_and(|parent| {
            document
                .node(parent)
                .and_then(|node| node.data().as_element())
                .is_some_and(|element| {
                    element.namespace() == Namespace::Html && element.name() == "template"
                })
        })
    {
        return false;
    }
    let object = node_object(scope, node);
    if let Some(key) = string(scope, "__zipShadowRoot")
        && let Some(value) = object.get(scope, key.into())
        && value.boolean_value(scope)
    {
        return false;
    }
    true
}

pub(super) fn template_content(document: &Document, node: NodeId) -> Option<NodeId> {
    let element = document.node(node)?.data().as_element()?;
    if element.namespace() != Namespace::Html || element.name() != "template" {
        return None;
    }
    document
        .node(node)?
        .children()
        .iter()
        .copied()
        .find(|child| {
            document
                .node(*child)
                .is_some_and(|node| matches!(node.data(), NodeData::TemplateContents))
        })
}

/// Reads one pseudo-attribute from the data of a processing instruction.
pub(super) fn processing_instruction_attribute(data: &str, wanted: &str) -> Option<String> {
    let mut rest = data.trim_start();
    while !rest.is_empty() {
        let name_end = rest
            .find(|character: char| character.is_whitespace() || character == '=')
            .unwrap_or(rest.len());
        if name_end == 0 {
            rest = rest[1..].trim_start();
            continue;
        }
        let name = &rest[..name_end];
        rest = rest[name_end..].trim_start();
        let Some(after_equals) = rest.strip_prefix('=') else {
            continue;
        };
        rest = after_equals.trim_start();
        let (value, remainder) = match rest.chars().next() {
            Some(quote @ ('"' | '\'')) => {
                let after_quote = &rest[quote.len_utf8()..];
                match after_quote.find(quote) {
                    Some(end) => (
                        after_quote[..end].to_string(),
                        &after_quote[end + quote.len_utf8()..],
                    ),
                    None => (after_quote.to_string(), ""),
                }
            }
            Some(_) => {
                let end = rest
                    .find(|character: char| character.is_whitespace())
                    .unwrap_or(rest.len());
                (rest[..end].to_string(), &rest[end..])
            }
            None => {
                if name.eq_ignore_ascii_case(wanted) {
                    return Some(String::new());
                }
                break;
            }
        };
        if name.eq_ignore_ascii_case(wanted) {
            return Some(value);
        }
        rest = remainder.trim_start();
    }
    None
}

/// Finds the first content patching markers below `scope` for `marker_name`.
///
/// Returns the start marker, its parent, and the matching end marker.
pub(super) fn find_template_markers(
    document: &Document,
    scope: NodeId,
    marker_name: &str,
) -> Option<(NodeId, NodeId, Option<NodeId>)> {
    let mut stack = document
        .node(scope)
        .map(|node| node.children().to_vec())
        .unwrap_or_default();
    stack.reverse();
    while let Some(node) = stack.pop() {
        let Some(data) = document.node(node).map(|current| current.data()) else {
            continue;
        };
        if let NodeData::ProcessingInstruction(instruction) = data {
            let name = processing_instruction_attribute(instruction.data(), "name");
            if instruction.target() == "marker" && name.as_deref() == Some(marker_name) {
                let target = document.node(node).and_then(|current| current.parent())?;
                return Some((node, target, Some(node)));
            }
            if instruction.target() == "start" && name.as_deref() == Some(marker_name) {
                let target = document.node(node).and_then(|current| current.parent())?;
                let siblings = document
                    .node(target)
                    .map(|current| current.children().to_vec())
                    .unwrap_or_default();
                let mut level = 0usize;
                let mut after = false;
                let mut end = None;
                for sibling in siblings {
                    if sibling == node {
                        after = true;
                        continue;
                    }
                    if !after {
                        continue;
                    }
                    let Some(NodeData::ProcessingInstruction(instruction)) =
                        document.node(sibling).map(|current| current.data())
                    else {
                        continue;
                    };
                    if instruction.target() == "start" {
                        level += 1;
                    } else if instruction.target() == "end" {
                        if level == 0 {
                            end = Some(sibling);
                            break;
                        }
                        level -= 1;
                    }
                }
                return Some((node, target, end));
            }
        }
        if let Some(children) = document
            .node(node)
            .map(|current| current.children().to_vec())
        {
            for child in children.into_iter().rev() {
                stack.push(child);
            }
        }
    }
    None
}

pub(super) fn scripting_enabled_for_context(scope: &mut PinScope<'_, '_>, node: NodeId) -> bool {
    let Some(document) = crate::realm::node_document_of(node) else {
        return true;
    };
    let document_object = node_object(scope, document);
    let Some(view_key) = string(scope, "defaultView") else {
        return true;
    };
    let Some(view_value) = document_object.get(scope, view_key.into()) else {
        return false;
    };
    if view_value.is_null_or_undefined() {
        return false;
    }
    let Some(view) = view_value.to_object(scope) else {
        return true;
    };
    let Some(frame_key) = string(scope, "frameElement") else {
        return true;
    };
    let Some(frame_value) = view.get(scope, frame_key.into()) else {
        return true;
    };
    if frame_value.is_null_or_undefined() {
        return true;
    }
    let Some(frame) = frame_value.to_object(scope) else {
        return true;
    };
    let Some(attribute_key) = string(scope, "getAttribute") else {
        return true;
    };
    let Some(attribute_fn) = frame
        .get(scope, attribute_key.into())
        .and_then(|value| Local::<v8::Function>::try_from(value).ok())
    else {
        return true;
    };
    let Some(sandbox_key) = string(scope, "sandbox") else {
        return true;
    };
    let try_catch = std::pin::pin!(v8::TryCatch::new(scope));
    let try_catch = try_catch.init();
    let Some(value) = attribute_fn.call(&try_catch, frame.into(), &[sandbox_key.into()]) else {
        return true;
    };
    if value.is_null_or_undefined() {
        return true;
    }
    let sandbox = value.to_rust_string_lossy(&try_catch);
    sandbox
        .split('\t')
        .flat_map(str::split_whitespace)
        .any(|token| token.eq_ignore_ascii_case("allow-scripts"))
}

pub(super) fn quirks_mode_for_context(scope: &mut PinScope<'_, '_>, node: NodeId) -> bool {
    let Some(document) = crate::realm::node_document_of(node) else {
        return false;
    };
    let document_object = node_object(scope, document);
    let Some(key) = string(scope, "compatMode") else {
        return false;
    };
    document_object.get(scope, key.into()).is_some_and(|value| {
        !value.is_null_or_undefined() && value.to_rust_string_lossy(scope) == "BackCompat"
    })
}

pub(super) fn element_name_and_ns(
    document: &Document,
    node: NodeId,
) -> Option<(String, ParserNamespace)> {
    let element = document.node(node)?.data().as_element()?;
    Some((
        element.name().to_owned(),
        parser_namespace(element.namespace()),
    ))
}
