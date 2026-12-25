use zip_dom::{Document, Namespace, NodeData, NodeId};

use super::markers::*;
use super::types::*;

/// Resolves the content namespace of a template from its patch target.
pub(crate) fn template_content_namespace(
    document: &Document,
    template: NodeId,
    index: &mut PatchIndex,
    redirect_body: bool,
) -> Namespace {
    if !is_template(document, template)
        || customized_builtin_defined(document, template)
        || shadowroot_mode(document, template).is_some()
    {
        return Namespace::Html;
    }
    let Some(for_value) = template_for_value(document, template) else {
        return Namespace::Html;
    };
    let Some(scope) = template_scope(document, template, redirect_body) else {
        return Namespace::Html;
    };
    let Some((_, _, target)) = find_marker(document, index, scope, &for_value) else {
        return Namespace::Html;
    };
    if target_refuses_patch(document, target) {
        return Namespace::Html;
    }
    let Some(element) = document
        .node(target)
        .and_then(|node| node.data().as_element())
    else {
        return Namespace::Html;
    };
    match element.namespace() {
        Namespace::Html => Namespace::Html,
        Namespace::Svg => {
            if matches!(element.name(), "foreignObject" | "desc" | "title") {
                Namespace::Html
            } else {
                Namespace::Svg
            }
        }
        Namespace::MathMl => Namespace::MathMl,
    }
}

/// A patch that the parser applies as the template content is parsed.
pub(crate) struct StreamPatch {
    pub target: NodeId,
    pub start: NodeId,
    pub end: Option<NodeId>,
    pub reference: Option<NodeId>,
    pub interior: Vec<NodeId>,
}

/// Finds the markers of a `<template for>` that the parser can patch as it reads.
pub(crate) fn prepare_stream_patch(
    document: &Document,
    template: NodeId,
    index: &mut PatchIndex,
    redirect_body: bool,
) -> Option<StreamPatch> {
    if !is_template(document, template)
        || customized_builtin_defined(document, template)
        || shadowroot_mode(document, template).is_some()
    {
        return None;
    }
    let for_value = template_for_value(document, template)?;
    let scope = template_scope(document, template, redirect_body)?;
    let (kind, marker, marker_parent) = find_marker(document, index, scope, &for_value)?;
    if target_refuses_patch(document, marker_parent) {
        return None;
    }
    match kind {
        MarkerKind::Point => Some(StreamPatch {
            target: marker_parent,
            start: marker,
            end: Some(marker),
            reference: Some(marker),
            interior: Vec::new(),
        }),
        MarkerKind::Start => {
            let end = matching_end(document, marker, marker_parent);
            let siblings = children_of(document, marker_parent);
            let start_position = siblings
                .iter()
                .position(|item| *item == marker)
                .unwrap_or(siblings.len());
            let end_position = end
                .and_then(|end| siblings.iter().position(|item| *item == end))
                .unwrap_or(siblings.len());
            let interior: Vec<NodeId> = siblings
                .into_iter()
                .skip(start_position + 1)
                .take(end_position.saturating_sub(start_position + 1))
                .collect();
            Some(StreamPatch {
                target: marker_parent,
                start: marker,
                end,
                reference: end,
                interior,
            })
        }
    }
}

/// Reports whether an element can host a declarative shadow root.
pub(crate) fn valid_shadow_host(document: &Document, node: NodeId) -> bool {
    document
        .node(node)
        .and_then(|node| node.data().as_element())
        .is_some_and(|element| {
            element.namespace() == Namespace::Html
                && (matches!(
                    element.name(),
                    "article"
                        | "aside"
                        | "blockquote"
                        | "body"
                        | "div"
                        | "footer"
                        | "h1"
                        | "h2"
                        | "h3"
                        | "h4"
                        | "h5"
                        | "h6"
                        | "header"
                        | "main"
                        | "nav"
                        | "p"
                        | "section"
                        | "span"
                ) || element.name().contains('-'))
        })
}

/// Finds the templates that attach a declarative shadow root in a fragment.
pub(crate) fn fragment_shadow_winners(document: &Document, root: NodeId) -> Vec<NodeId> {
    let mut winners = Vec::new();
    let mut claimed = Vec::new();
    let mut stack = children_of(document, root);
    stack.reverse();
    while let Some(node) = stack.pop() {
        let Some(current) = document.node(node) else {
            continue;
        };
        if matches!(current.data(), NodeData::TemplateContents) {
            continue;
        }
        if is_template(document, node) && shadowroot_mode(document, node).is_some() {
            if let Some(parent) = parent_of(document, node)
                && parent != root
                && valid_shadow_host(document, parent)
                && !claimed.contains(&parent)
            {
                claimed.push(parent);
                winners.push(node);
            }
            continue;
        }
        for child in current.children().iter().rev() {
            stack.push(*child);
        }
    }
    winners
}
