//! Tree helpers over the document of a running script.

use v8::PinScope;
use zip_dom::{Document, NodeId};

/// Throws a JavaScript `TypeError` with `message`.
pub(super) fn throw(scope: &mut PinScope<'_, '_>, message: &str) {
    if let Some(message) = v8::String::new(scope, message) {
        let exception = v8::Exception::type_error(scope, message);
        scope.throw_exception(exception);
    }
}

/// Unlinks `node` from its parent, when it has one.
pub(super) fn detach(document: &mut Document, node: NodeId) {
    if let Some(parent) = document.node(node).and_then(|node| node.parent()) {
        let _ = document.remove_child(parent, node);
    }
}

/// Moves `child` into `parent`, as the DOM `appendChild` does.
pub(super) fn move_into(document: &mut Document, parent: NodeId, child: NodeId) -> bool {
    if parent == child || child == document.root() {
        return false;
    }
    if document.node(parent).is_none() || document.node(child).is_none() {
        return false;
    }
    detach(document, child);
    document.append_child(parent, child).is_ok()
}

/// Returns the first element in tree order that `matches` accepts.
pub(super) fn find(
    document: &Document,
    matches: impl Fn(&Document, NodeId) -> bool,
) -> Option<NodeId> {
    collect(document, matches).into_iter().next()
}

/// Returns every element in tree order that `matches` accepts.
pub(super) fn collect(
    document: &Document,
    matches: impl Fn(&Document, NodeId) -> bool,
) -> Vec<NodeId> {
    let mut found = Vec::new();
    let mut stack = vec![document.root()];
    while let Some(current) = stack.pop() {
        if matches(document, current) {
            found.push(current);
        }
        if let Some(node) = document.node(current) {
            for child in node.children().iter().rev() {
                stack.push(*child);
            }
        }
    }
    found
}
