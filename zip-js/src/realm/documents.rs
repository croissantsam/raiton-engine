use super::*;

/// Returns the template-contents owner document of `document`, and makes one
/// when the document has none yet. The document itself is the owner when it
/// already is a template-contents owner document.
pub(crate) fn template_contents_owner(document: NodeId) -> Option<NodeId> {
    if let Some(found) = TEMPLATE_OWNERS.with(|cell| cell.borrow().get(&document.get()).copied()) {
        return NodeId::from_raw(found);
    }
    // The template contents owner document is an HTML document, so its
    // `createElement` lowercases a name.
    let inert = crate::with_session_mut(|session| Some(session.document.create_document(true)))
        .flatten()?;
    TEMPLATE_OWNERS.with(|cell| {
        let mut map = cell.borrow_mut();
        map.insert(document.get(), inert.get());
        map.insert(inert.get(), inert.get());
    });
    Some(inert)
}

/// Notes the node document of a detached root a creator made.
pub(crate) fn remember_owner_document(node: NodeId, document: NodeId) {
    OWNER_DOCUMENTS.with(|cell| {
        cell.borrow_mut().insert(node.get(), document.get());
    });
}

/// Returns the node document of a node, also when its tree is detached.
pub(crate) fn node_document_of(node: NodeId) -> Option<NodeId> {
    node_document(node)
}

/// Returns the node document of a node, also when its tree is detached.
pub(crate) fn node_document(node: NodeId) -> Option<NodeId> {
    let root = crate::with_session(|session| {
        let mut current = node;
        loop {
            let parent = session.document.node(current)?.parent();
            match parent {
                Some(parent) => current = parent,
                None => return Some(current),
            }
        }
    })
    .flatten()?;
    let is_document =
        crate::with_session(|session| session.document.is_document_root(root)).unwrap_or(false);
    if is_document {
        return Some(root);
    }
    OWNER_DOCUMENTS
        .with(|cell| cell.borrow().get(&root.get()).copied())
        .and_then(NodeId::from_raw)
        .or_else(|| {
            OWNER_DOCUMENTS
                .with(|cell| cell.borrow().get(&node.get()).copied())
                .and_then(NodeId::from_raw)
        })
}

/// Records the creation realm of the unwrapped nodes of a subtree that a write
/// adopts into another document.
///
/// `parent` is the node the write lands in and `child` the node it moves. A
/// node that already has a wrapper keeps the realm of that wrapper.
pub(crate) fn note_adoption(
    scope: &PinScope<'_, '_>,
    parent: NodeId,
    child: NodeId,
) -> Option<(NodeId, NodeId)> {
    let target = node_document(parent)?;
    let current = node_document(child)?;
    if current == target {
        return None;
    }
    remember_adopted(scope, child, current);
    Some((current, target))
}

/// Records the creation realm of a subtree that leaves the document `old`.
pub(crate) fn remember_adopted(scope: &PinScope<'_, '_>, child: NodeId, old: NodeId) {
    let Some(realm_root) = realm_root_of_document(old) else {
        return;
    };
    let nodes = crate::with_session(|session| {
        let mut nodes = Vec::new();
        let mut stack = vec![child];
        while let Some(current) = stack.pop() {
            if session.document.node(current).is_none() {
                continue;
            }
            nodes.push(current);
            if let Some(node) = session.document.node(current) {
                for grandchild in node.children().iter().rev() {
                    stack.push(*grandchild);
                }
            }
        }
        nodes
    })
    .unwrap_or_default();
    CREATION_REALMS.with(|cell| {
        let mut realms = cell.borrow_mut();
        for node in nodes {
            if node_wrapper(scope, node).is_none() && !realms.contains_key(&node.get()) {
                realms.insert(node.get(), realm_root.get());
            }
        }
    });
}

/// Drops the cached wrappers and node maps of a document before a live parse
/// replaces it.
///
/// The new document starts its node ids at the same numbers as the old one, so
/// a cached wrapper of an old node would otherwise answer for a new node of
/// another kind. The wrapper of the document root stays, because the page
/// keeps its one `document` object.
pub(crate) fn reset_document_wrappers(_scope: &mut PinScope<'_, '_>) {
    let Some(root) = crate::with_session(|session| Some(session.document.root())).flatten() else {
        return;
    };
    NODE_WRAPPERS.with(|cell| {
        let mut wrappers = cell.borrow_mut();
        let slot = wrappers
            .get_mut(root.get() as usize)
            .and_then(|slot| slot.take());
        wrappers.clear();
        if let Some(slot) = slot {
            wrappers.resize_with(root.get() as usize + 1, || None);
            wrappers[root.get() as usize] = Some(slot);
        }
    });
    DOCUMENT_REALMS.with(|cell| cell.borrow_mut().clear());
    CREATION_REALMS.with(|cell| cell.borrow_mut().clear());
    OWNER_DOCUMENTS.with(|cell| cell.borrow_mut().clear());
    TEMPLATE_OWNERS.with(|cell| cell.borrow_mut().clear());
}
