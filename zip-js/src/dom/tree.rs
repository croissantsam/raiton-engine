use super::*;
use zip_dom::{Document, DomError, NodeId};

/// Inserts `child` into `parent` before `reference`.
///
/// A `reference` of `None` appends. A document fragment inserts its children
/// and is left empty, as the DOM pre-insert algorithm requires. A child that is
/// already attached is moved. A cycle is rejected before the child moves, so a
/// failed insert leaves the tree unchanged.
pub(crate) fn insert_before(
    document: &mut Document,
    parent: NodeId,
    child: NodeId,
    reference: Option<NodeId>,
) -> Result<(), DomError> {
    if kind(document, child) == Some(NodeKind::TemplateContents) {
        if reference == Some(child) {
            return Ok(());
        }
        if contains(document, child, parent) {
            return Err(DomError::Cycle);
        }
        // The fragment is emptied in one step: removing its children one at a
        // time shifts its list for each of them, which costs the square of the
        // child count on a large fragment.
        for item in document.take_children(child) {
            insert_before(document, parent, item, reference)?;
        }
        return Ok(());
    }
    if reference == Some(child) {
        return Ok(());
    }
    if contains(document, child, parent) {
        return Err(DomError::Cycle);
    }
    if let Some(existing) = document.node(child).and_then(|node| node.parent()) {
        document.remove_child(existing, child)?;
    }
    document.insert_before(parent, child, reference)
}

/// Replaces `old_child` with `new_child` inside `parent`.
///
/// An attached `new_child` is moved first. A cycle is rejected before the tree
/// changes.
pub(crate) fn replace_child(
    document: &mut Document,
    parent: NodeId,
    new_child: NodeId,
    old_child: NodeId,
) -> Result<(), DomError> {
    if new_child == old_child {
        return document.replace_child(parent, new_child, old_child);
    }
    if contains(document, new_child, parent) {
        return Err(DomError::Cycle);
    }
    if kind(document, new_child) == Some(NodeKind::TemplateContents) {
        // A fragment is never adopted itself: its children take the place of
        // the old child, in order, and the fragment stays empty.
        let reference = next_sibling(document, old_child);
        for item in document.take_children(new_child) {
            insert_before(document, parent, item, reference)?;
        }
        return document.remove_child(parent, old_child);
    }
    if let Some(existing) = document.node(new_child).and_then(|node| node.parent()) {
        document.remove_child(existing, new_child)?;
    }
    document.replace_child(parent, new_child, old_child)
}

/// Unlinks `node` from its parent. A detached node is left as it is.
pub(crate) fn remove(document: &mut Document, node: NodeId) -> Result<(), DomError> {
    match document.node(node).and_then(|node| node.parent()) {
        Some(parent) => document.remove_child(parent, node),
        None => Ok(()),
    }
}

/// Copies `node` inside the same document and returns the new node.
///
/// The copy has no parent. `deep` copies the descendants too, and attributes,
/// text, comments, doctype data and processing instructions keep their values.
pub(crate) fn clone_node(
    document: &mut Document,
    node: NodeId,
    deep: bool,
) -> Result<NodeId, DomError> {
    clone_into(document, node, None, deep)
}

/// Returns an element's text content.
pub(crate) fn text_content(document: &Document, node: NodeId) -> String {
    document.text_content(node).unwrap_or_default()
}

/// Replaces an element's children with one text node.
pub(crate) fn set_text_content(
    document: &mut Document,
    node: NodeId,
    text: &str,
) -> Result<(), DomError> {
    let children: Vec<NodeId> = document
        .node(node)
        .map(|node| node.children().to_vec())
        .unwrap_or_default();
    for child in children {
        document.remove_child(node, child)?;
    }
    // An empty string leaves no child at all: a write of `""` must not add an
    // empty text node, because the observer of such a node would see a record
    // that a browser never makes.
    if !text.is_empty() {
        document.append_text(node, text)?;
    }
    Ok(())
}
