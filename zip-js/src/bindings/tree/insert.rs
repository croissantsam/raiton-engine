use super::super::support::*;
use super::super::wrapper::*;
use crate::dom;
use crate::with_session;
use v8::{PinScope, Value};
use zip_dom::{Document, NodeId};

mod node;

pub(crate) use node::{node_append_child, node_insert_before};

/// Why an insertion is rejected before the tree changes.
///
/// The DOM standard names two failures here, and the order of the checks is
/// observable: a suite case calls a method with a bad parent, a bad reference
/// child and a bad node at once, and it expects the first check to win.
pub(crate) enum InsertionError {
    /// The parent, the node or the document rule forbids the insertion.
    Hierarchy,
    /// The reference child is not a child of the parent.
    NotFound,
}

/// Reports whether an argument is an `Attr`, a node outside the tree.
///
/// An attribute is a node, so a tree write that receives one refuses it with
/// `HierarchyRequestError`, not with a `TypeError` of an argument that is no
/// node.
pub(crate) fn is_attribute(scope: &mut PinScope<'_, '_>, value: v8::Local<'_, Value>) -> bool {
    let Some(hook) = crate::js_modules::lookup(scope, "__zipIsAttribute")
        .and_then(|result| v8::Local::<v8::Function>::try_from(result).ok())
    else {
        return false;
    };
    let undefined = v8::undefined(scope);
    hook.call(scope, undefined.into(), &[value])
        .is_some_and(|result| result.is_true())
}

/// Throws the `DOMException` of a rejected insertion.
pub(crate) fn throw_insertion(scope: &PinScope<'_, '_>, error: InsertionError) {
    match error {
        InsertionError::Hierarchy => throw_dom_exception(
            scope,
            "HierarchyRequestError",
            "the node cannot be inserted there",
        ),
        InsertionError::NotFound => throw_dom_exception(
            scope,
            "NotFoundError",
            "the reference node is not a child of the parent",
        ),
    }
}

/// Runs the DOM pre-insertion validity checks in their standard order.
///
/// `reference` is the node to insert before, or `None` to append. `replace` is
/// the child a `replaceChild` call replaces, which the document rules treat as
/// absent from its parent.
pub(crate) fn check_insertion(
    document: &Document,
    parent: NodeId,
    node: NodeId,
    reference: Option<NodeId>,
    replace: Option<NodeId>,
) -> Result<(), InsertionError> {
    // Step 1: the parent must be able to hold children.
    let Some(parent_kind) = dom::kind(document, parent) else {
        return Err(InsertionError::NotFound);
    };
    if !matches!(
        parent_kind,
        dom::NodeKind::Document | dom::NodeKind::Element | dom::NodeKind::TemplateContents
    ) {
        return Err(InsertionError::Hierarchy);
    }
    // Step 2: a node cannot go inside itself.
    if is_inclusive_ancestor(document, node, parent) {
        return Err(InsertionError::Hierarchy);
    }
    // Step 3: the reference child must belong to the parent.
    if let Some(reference) = reference
        && document.node(reference).and_then(|node| node.parent()) != Some(parent)
    {
        return Err(InsertionError::NotFound);
    }
    let Some(node_kind) = dom::kind(document, node) else {
        return Err(InsertionError::NotFound);
    };
    // Step 4: a document is not a child.
    if node_kind == dom::NodeKind::Document {
        return Err(InsertionError::Hierarchy);
    }
    // Step 5: a document holds no text.
    if node_kind == dom::NodeKind::Text && parent_kind == dom::NodeKind::Document {
        return Err(InsertionError::Hierarchy);
    }
    // Step 6: a doctype belongs to a document only.
    if node_kind == dom::NodeKind::Doctype && parent_kind != dom::NodeKind::Document {
        return Err(InsertionError::Hierarchy);
    }
    if parent_kind != dom::NodeKind::Document {
        return Ok(());
    }
    // Step 7: a document holds at most one element and one doctype, in that
    // order, and a fragment must not bring a second one with it.
    let children = children_of(document, parent);
    let position = reference
        .and_then(|reference| children.iter().position(|child| *child == reference))
        .unwrap_or(children.len());
    let is_element = |child: NodeId| dom::kind(document, child) == Some(dom::NodeKind::Element);
    let is_doctype = |child: NodeId| dom::kind(document, child) == Some(dom::NodeKind::Doctype);
    let has_element = children
        .iter()
        .any(|child| is_element(*child) && Some(*child) != replace);
    let has_doctype = children
        .iter()
        .any(|child| is_doctype(*child) && Some(*child) != replace);
    let after = if reference.is_some() {
        position + 1
    } else {
        children.len()
    };
    let doctype_after = children.iter().skip(after).any(|child| is_doctype(*child));
    let element_before = children
        .iter()
        .take(position)
        .any(|child| is_element(*child));
    let reference_is_doctype = reference.is_some_and(is_doctype);
    match node_kind {
        dom::NodeKind::TemplateContents => {
            let node_children = children_of(document, node);
            let elements = node_children
                .iter()
                .filter(|child| is_element(**child))
                .count();
            let has_text = node_children
                .iter()
                .any(|child| dom::kind(document, *child) == Some(dom::NodeKind::Text));
            if elements > 1 || has_text {
                return Err(InsertionError::Hierarchy);
            }
            if elements == 1 && (has_element || reference_is_doctype || doctype_after) {
                return Err(InsertionError::Hierarchy);
            }
        }
        dom::NodeKind::Element if has_element || reference_is_doctype || doctype_after => {
            return Err(InsertionError::Hierarchy);
        }
        // A doctype goes before the root element, so an element at the
        // reference position is what a standard document has; only an element
        // that truly precedes the reference child forbids the insert.
        dom::NodeKind::Doctype if has_doctype || element_before => {
            return Err(InsertionError::Hierarchy);
        }
        _ => {}
    }
    Ok(())
}

/// Wakes SMIL when a newly inserted subtree contains an animation element.
pub(crate) fn ensure_smil_lazy(scope: &mut PinScope<'_, '_>, root: NodeId) {
    let has_animation = with_session(|session| {
        let document = &session.document;
        let mut stack = vec![root];
        while let Some(node) = stack.pop() {
            if document.element_name(node).is_some_and(|name| {
                matches!(
                    name,
                    "animate" | "set" | "animateMotion" | "animateTransform" | "animateColor"
                )
            }) {
                return true;
            }
            if let Some(entry) = document.node(node) {
                stack.extend(entry.children().iter().copied());
            }
        }
        false
    })
    .unwrap_or(false);
    if has_animation {
        crate::smil::ensure_lazy(scope);
    }
}

/// Returns the children of `node` in order.
pub(crate) fn children_of(document: &Document, node: NodeId) -> Vec<NodeId> {
    document
        .node(node)
        .map(|node| node.children().to_vec())
        .unwrap_or_default()
}

/// Reports whether `node` is `of` or one of its ancestors.
pub(crate) fn is_inclusive_ancestor(document: &Document, node: NodeId, of: NodeId) -> bool {
    let mut current = Some(of);
    while let Some(cursor) = current {
        if cursor == node {
            return true;
        }
        current = document.node(cursor).and_then(|node| node.parent());
    }
    false
}
/// Runs `appendChild`.
/// Clears the `nonce` attribute of a node that joins a tree.
///
/// Inserting a node hides its nonce, so the attribute reads empty afterwards. A
/// move keeps it, because the node never left the tree. Only an element that
/// carries the attribute changes.
pub(crate) fn clear_nonce(scope: &mut PinScope<'_, '_>, node: NodeId) {
    let global = scope.get_current_context().global(scope);
    let Some(value) = crate::js_modules::lookup(scope, "__zipHideNonceElement") else {
        return;
    };
    let Ok(function) = v8::Local::<v8::Function>::try_from(value) else {
        return;
    };
    let wrapper = node_object(scope, node);
    let try_catch = std::pin::pin!(v8::TryCatch::new(scope));
    let try_catch = try_catch.init();
    let _ = function.call(&try_catch, global.into(), &[wrapper.into()]);
}
