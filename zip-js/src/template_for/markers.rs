use std::collections::HashMap;

use zip_dom::{Document, Namespace, NodeData, NodeId};

use super::types::*;

mod pseudo;

use pseudo::marker_name;

/// The template contents fragment of a template element.
pub(crate) fn template_contents(document: &Document, template: NodeId) -> Option<NodeId> {
    match document.node(template)?.data() {
        NodeData::Element(element) => {
            if element.namespace() != Namespace::Html || element.name() != "template" {
                return None;
            }
        }
        _ => return None,
    }
    document
        .node(template)?
        .children()
        .iter()
        .copied()
        .find(|child| {
            document
                .node(*child)
                .is_some_and(|node| matches!(node.data(), NodeData::TemplateContents))
        })
}

/// Reads the `for` attribute of a template, when it is non-empty.
pub(crate) fn template_for_value(document: &Document, template: NodeId) -> Option<String> {
    let value = document.attribute(template, "for")?;
    if value.is_empty() {
        return None;
    }
    Some(value.to_owned())
}

/// Returns the `shadowrootmode` value when it is `open` or `closed`.
pub(crate) fn shadowroot_mode(document: &Document, template: NodeId) -> Option<String> {
    let value = document.attribute(template, "shadowrootmode")?;
    if matches!(value, "open" | "closed") {
        Some(value.to_owned())
    } else {
        None
    }
}

/// Reports whether a template is a defined customized built-in element.
pub(crate) fn customized_builtin_defined(document: &Document, template: NodeId) -> bool {
    let Some(value) = document.attribute(template, "is") else {
        return false;
    };
    !value.is_empty() && crate::custom_elements::builtin_defined(value, "template")
}

/// Reports whether a patch target cannot receive patched content.
///
/// MathML text integration points and `annotation-xml` targets are refused so
/// serializing and reparsing cannot change the namespace of the content.
pub(crate) fn target_refuses_patch(document: &Document, target: NodeId) -> bool {
    document
        .node(target)
        .and_then(|node| node.data().as_element())
        .is_some_and(|element| {
            element.namespace() == Namespace::MathMl
                && matches!(
                    element.name(),
                    "mi" | "mo" | "mn" | "ms" | "mtext" | "annotation-xml"
                )
        })
}

/// Returns the parent of a node.
pub(crate) fn parent_of(document: &Document, node: NodeId) -> Option<NodeId> {
    document.node(node).and_then(|node| node.parent())
}

/// Returns the children of a node.
pub(crate) fn children_of(document: &Document, node: NodeId) -> Vec<NodeId> {
    document
        .node(node)
        .map(|node| node.children().to_vec())
        .unwrap_or_default()
}

/// Returns the previous and next sibling of a child before a write.
pub(crate) fn siblings_of(
    document: &Document,
    parent: NodeId,
    child: NodeId,
) -> (Option<NodeId>, Option<NodeId>) {
    let children = document
        .node(parent)
        .map(|node| node.children())
        .unwrap_or(&[]);
    let Some(index) = children.iter().position(|item| *item == child) else {
        return (None, None);
    };
    (
        index
            .checked_sub(1)
            .and_then(|index| children.get(index).copied()),
        children.get(index + 1).copied(),
    )
}

/// Adds every named marker in the subtree of `scope` to `table`.
pub(crate) fn collect_markers(
    document: &Document,
    scope: NodeId,
    table: &mut HashMap<String, Vec<NodeId>>,
) {
    let mut stack = children_of(document, scope);
    stack.reverse();
    while let Some(node) = stack.pop() {
        let Some(current) = document.node(node) else {
            continue;
        };
        if let NodeData::ProcessingInstruction(instruction) = current.data() {
            let target = instruction.target();
            if target == "marker" || target == "start" {
                if let Some(name) = marker_name(instruction.data()) {
                    table.entry(name).or_default().push(node);
                }
            }
            continue;
        }
        // Markers inside another template's contents are not in the scope of
        // the document tree. The scope can itself be a template contents node.
        if current.data().as_element().is_some_and(|element| {
            element.namespace() == Namespace::Html && element.name() == "template"
        }) {
            continue;
        }
        for child in current.children().iter().rev() {
            stack.push(*child);
        }
    }
}

/// Reports whether `node` is still a descendant of `scope`.
pub(crate) fn inside_scope(document: &Document, node: NodeId, scope: NodeId) -> bool {
    let mut current = node;
    loop {
        if current == scope {
            return true;
        }
        let Some(parent) = document.node(current).and_then(|node| node.parent()) else {
            return false;
        };
        current = parent;
    }
}

/// Returns the search scope of a template.
pub(crate) fn template_scope(
    document: &Document,
    template: NodeId,
    redirect_body: bool,
) -> Option<NodeId> {
    let parent = parent_of(document, template)?;
    if redirect_body
        && let Some(element) = document
            .node(parent)
            .and_then(|node| node.data().as_element())
        && element.namespace() == Namespace::Html
        && element.name() == "body"
        && let Some(grandparent) = parent_of(document, parent)
        && document
            .node(grandparent)
            .and_then(|node| node.data().as_element())
            .is_some_and(|element| {
                element.namespace() == Namespace::Html && element.name() == "html"
            })
    {
        return Some(grandparent);
    }
    Some(parent)
}

/// Finds the first marker in `scope` with the given name.
pub(crate) fn find_marker(
    document: &Document,
    index: &mut PatchIndex,
    scope: NodeId,
    name: &str,
) -> Option<(MarkerKind, NodeId, NodeId)> {
    index.scopes.entry(scope).or_insert_with(|| {
        let mut table = HashMap::new();
        collect_markers(document, scope, &mut table);
        table
    });
    let candidates = index.scopes.get(&scope)?.get(name)?.clone();
    for node in candidates {
        if !inside_scope(document, node, scope) {
            continue;
        }
        let Some(parent) = parent_of(document, node) else {
            continue;
        };
        let Some(NodeData::ProcessingInstruction(instruction)) =
            document.node(node).map(|node| node.data())
        else {
            continue;
        };
        match instruction.target() {
            "marker" => return Some((MarkerKind::Point, node, parent)),
            "start" => return Some((MarkerKind::Start, node, parent)),
            _ => {}
        }
    }
    None
}

/// Finds the end marker that matches a start marker among its siblings.
pub(crate) fn matching_end(document: &Document, start: NodeId, parent: NodeId) -> Option<NodeId> {
    let siblings = children_of(document, parent);
    let position = siblings.iter().position(|item| *item == start)?;
    let mut level = 0usize;
    for sibling in siblings.into_iter().skip(position + 1) {
        let Some(NodeData::ProcessingInstruction(instruction)) =
            document.node(sibling).map(|node| node.data())
        else {
            continue;
        };
        match instruction.target() {
            "start" => level += 1,
            "end" => {
                if level == 0 {
                    return Some(sibling);
                }
                level -= 1;
            }
            _ => {}
        }
    }
    None
}

/// Reports whether a node is an HTML template element.
pub(crate) fn is_template(document: &Document, node: NodeId) -> bool {
    document
        .node(node)
        .and_then(|node| node.data().as_element())
        .is_some_and(|element| {
            element.namespace() == Namespace::Html && element.name() == "template"
        })
}

/// Collects the script elements under `nodes`, skipping template contents.
pub(crate) fn collect_scripts(document: &Document, nodes: &[NodeId]) -> Vec<NodeId> {
    let mut scripts = Vec::new();
    let mut stack: Vec<NodeId> = nodes.iter().rev().copied().collect();
    while let Some(node) = stack.pop() {
        let Some(current) = document.node(node) else {
            continue;
        };
        if current.data().as_element().is_some_and(|element| {
            element.name() == "script"
                && matches!(element.namespace(), Namespace::Html | Namespace::Svg)
        }) {
            scripts.push(node);
        }
        if matches!(current.data(), NodeData::TemplateContents) {
            continue;
        }
        if is_template(document, node) {
            continue;
        }
        for child in current.children().iter().rev() {
            stack.push(*child);
        }
    }
    scripts
}

/// Reports whether a subtree contains a processing instruction marker.
pub(crate) fn contains_marker(document: &Document, nodes: &[NodeId]) -> bool {
    let mut stack: Vec<NodeId> = nodes.iter().rev().copied().collect();
    while let Some(node) = stack.pop() {
        let Some(current) = document.node(node) else {
            continue;
        };
        if let NodeData::ProcessingInstruction(instruction) = current.data() {
            if matches!(instruction.target(), "marker" | "start" | "end") {
                return true;
            }
            continue;
        }
        if matches!(current.data(), NodeData::TemplateContents) {
            continue;
        }
        for child in current.children().iter().rev() {
            stack.push(*child);
        }
    }
    false
}

/// Removes a node from its parent without recording an event.
pub(crate) fn detach(document: &mut Document, node: NodeId) {
    if let Some(parent) = parent_of(document, node) {
        let _ = document.remove_child(parent, node);
    }
}
