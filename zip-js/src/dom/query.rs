use super::*;
use zip_dom::{Document, NodeId};

/// Finds the first element called `name` at or below `root`.
pub(crate) fn find_element_in(document: &Document, root: NodeId, name: &str) -> Option<NodeId> {
    let mut stack = vec![root];
    while let Some(current) = stack.pop() {
        if document
            .element_name(current)
            .is_some_and(|found| found.eq_ignore_ascii_case(name))
        {
            return Some(current);
        }
        if let Some(node) = document.node(current) {
            for child in node.children().iter().rev() {
                stack.push(*child);
            }
        }
    }
    None
}

/// Finds the first element whose `id` attribute equals `id`.
pub(crate) fn find_by_id(document: &Document, id: &str) -> Option<NodeId> {
    visit(document, |document, node| {
        document.attribute(node, "id") == Some(id)
    })
}

/// Returns `true` when `node` is `other` or one of its ancestors.
pub(crate) fn contains(document: &Document, node: NodeId, other: NodeId) -> bool {
    let mut current = Some(other);
    while let Some(id) = current {
        if id == node {
            return true;
        }
        current = document.node(id).and_then(|node| node.parent());
    }
    false
}

/// Returns `true` when the root of `node` is a document.
///
/// Every document node is connected, also a document a script made or the
/// document of a frame. A template keeps its contents in a fragment, and the
/// nodes of that fragment hang below the template only inside the store, so the
/// walk stops there: the contents of a template are not in a document.
pub(crate) fn is_connected(document: &Document, node: NodeId) -> bool {
    let mut current = node;
    loop {
        if kind(document, current) == Some(NodeKind::TemplateContents) {
            return false;
        }
        match document.node(current).and_then(|node| node.parent()) {
            Some(parent) => current = parent,
            None => return kind(document, current) == Some(NodeKind::Document),
        }
    }
}
