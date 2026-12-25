use super::*;

/// Reads the wrapper of one node from the page cache.
///
/// The cache belongs to the page, not to a realm, so the page and all its
/// frames get the same object for one node.
pub(crate) fn node_wrapper<'s>(
    scope: &PinScope<'s, '_>,
    node: NodeId,
) -> Option<Local<'s, Object>> {
    NODE_WRAPPERS.with(|cell| {
        let wrappers = cell.borrow();
        let wrapper = wrappers.get(node.get() as usize)?.as_ref()?;
        wrapper.to_local(scope)
    })
}

/// Stores the wrapper of one node for every realm of the page.
pub(crate) fn remember_wrapper(
    scope: &mut PinScope<'_, '_>,
    node: NodeId,
    object: Local<'_, Object>,
) {
    let index = node.get() as usize;
    NODE_WRAPPERS.with(|cell| {
        let mut wrappers = cell.borrow_mut();
        if wrappers.len() <= index {
            wrappers.resize_with(index + 1, || None);
        }
        wrappers[index] = Some(Weak::new(scope, object));
    });
}

/// Returns the document root of `node`, or `None` when the node is unknown.
///
/// A node of a frame document walks up to the root of that document, and a node
/// of the page to the root of the page. A detached node is its own root.
pub(crate) fn document_root(node: NodeId) -> Option<NodeId> {
    crate::with_session(|session| {
        let mut current = node;
        loop {
            match session.document.node(current)?.parent() {
                Some(parent) => current = parent,
                None => return Some(current),
            }
        }
    })
    .flatten()
}

/// Forgets the cached wrappers of the nodes under `root`, except `root`.
///
/// A frame document is parsed in the page realm before its frame realm opens,
/// and the guard of its document wrapper reads named properties there, which
/// wraps the first text nodes in the page realm. Those wrappers would keep the
/// prototypes and the guards of the page, so the frame drops them when its own
/// realm is ready and builds them again in the frame realm.
pub(crate) fn forget_subtree_wrappers(root: NodeId) {
    let nodes = crate::with_session(|session| {
        let document = &session.document;
        let mut nodes = Vec::new();
        let mut stack = vec![root];
        while let Some(current) = stack.pop() {
            if document.node(current).is_none() {
                continue;
            }
            if current != root {
                nodes.push(current);
            }
            if let Some(node) = document.node(current) {
                for child in node.children().iter().rev() {
                    stack.push(*child);
                }
            }
        }
        nodes
    })
    .unwrap_or_default();
    NODE_WRAPPERS.with(|cell| {
        let mut wrappers = cell.borrow_mut();
        for node in nodes {
            if let Some(slot) = wrappers.get_mut(node.get() as usize) {
                *slot = None;
            }
        }
    });
}

/// Returns the context of the realm that owns `node`.
///
/// A node of a frame document belongs to the realm of its frame and a node of
/// the page belongs to the page realm, whichever realm reads it. A node that
/// was adopted keeps the realm of the document that created it. A detached node
/// has no realm of its own and takes the one that reads it.
pub(crate) fn context_of_node<'s>(
    scope: &PinScope<'s, '_>,
    node: NodeId,
) -> Option<Local<'s, Context>> {
    let creation = CREATION_REALMS.with(|cell| cell.borrow().get(&node.get()).copied());
    if let Some(key) = creation
        && let Some(root) = NodeId::from_raw(key)
        && let Some(context) = context_of_realm_root(scope, root)
    {
        return Some(context);
    }
    let root = document_root(node)?;
    if let Some(context) = context_of_root(scope, root) {
        return Some(context);
    }
    // A detached tree takes the realm of the document that created its root,
    // so a child of a detached node made by a frame document belongs to the
    // frame.
    let owner = OWNER_DOCUMENTS
        .with(|cell| cell.borrow().get(&root.get()).copied())
        .or_else(|| OWNER_DOCUMENTS.with(|cell| cell.borrow().get(&node.get()).copied()))
        .and_then(NodeId::from_raw)?;
    context_of_root(scope, owner)
}

/// Returns the realm root the current context belongs to.
///
/// The realm root of the page realm is the page document root, and the realm
/// root of a frame realm is the root of the frame document.
pub(crate) fn current_realm_root(scope: &PinScope<'_, '_>) -> Option<NodeId> {
    let current = scope.get_current_context();
    let frame = FRAME_REALMS.with(|cell| {
        cell.borrow()
            .iter()
            .find(|(_, context)| Local::new(scope, context) == current)
            .map(|(id, _)| *id)
    });
    if let Some(id) = frame {
        return NodeId::from_raw(id);
    }
    let page = PAGE_REALM.with(|cell| {
        cell.borrow()
            .as_ref()
            .is_some_and(|context| Local::new(scope, context) == current)
    });
    if page {
        return crate::with_session(|session| Some(session.page)).unwrap_or(None);
    }
    None
}

/// Notes the realm of a document root a script just made.
///
/// The page root and the frame roots name their own realm; every other document
/// root takes the realm that created it.
pub(crate) fn note_document_root(scope: &PinScope<'_, '_>, root: NodeId) {
    let Some(key) = current_realm_root(scope) else {
        return;
    };
    DOCUMENT_REALMS.with(|cell| {
        cell.borrow_mut().insert(root.get(), key.get());
    });
}
/// Returns the realm root of a document root, or `None` when it has none.
pub(crate) fn realm_root_of_document(root: NodeId) -> Option<NodeId> {
    let frame = FRAME_REALMS.with(|cell| cell.borrow().iter().any(|(id, _)| *id == root.get()));
    if frame {
        return Some(root);
    }
    let page = crate::with_session(|session| Some(session.page)).unwrap_or(None);
    if page == Some(root) {
        return Some(root);
    }
    DOCUMENT_REALMS
        .with(|cell| cell.borrow().get(&root.get()).copied())
        .and_then(NodeId::from_raw)
}

/// Returns the context of a realm named by its realm root.
pub(crate) fn context_of_realm_root<'s>(
    scope: &PinScope<'s, '_>,
    root: NodeId,
) -> Option<Local<'s, Context>> {
    let frame = FRAME_REALMS.with(|cell| {
        cell.borrow()
            .iter()
            .find(|(id, _)| *id == root.get())
            .map(|(_, context)| Local::new(scope, context))
    });
    if frame.is_some() {
        return frame;
    }
    let page = crate::with_session(|session| Some(session.page)).unwrap_or(None);
    if page != Some(root) {
        return None;
    }
    PAGE_REALM.with(|cell| {
        cell.borrow()
            .as_ref()
            .map(|context| Local::new(scope, context))
    })
}
/// Returns the context of the realm that owns `root`.
///
/// A frame document root names the realm of its frame. The page root names the
/// page realm. Any other root, a detached subtree or a shadow root, names no
/// realm of its own: its wrapper belongs to the realm that reads it.
pub(crate) fn context_of_root<'s>(
    scope: &PinScope<'s, '_>,
    root: NodeId,
) -> Option<Local<'s, Context>> {
    if let Some(context) = context_of_realm_root(scope, root) {
        return Some(context);
    }
    let key = DOCUMENT_REALMS
        .with(|cell| cell.borrow().get(&root.get()).copied())
        .and_then(NodeId::from_raw)?;
    context_of_realm_root(scope, key)
}
