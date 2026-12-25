//! `Node.moveBefore`.
//!
//! The feature-module contract is in [`super`]. The DOM standard says that a
//! move keeps the state of the node (focus, animation, iframe) while
//! `insertBefore` of an attached node removes and re-inserts it. Zip has no
//! such state yet, so the method walks the same tree steps as the standard,
//! validates them, and then calls `removeChild` and `insertBefore` so that the
//! mutation observers and the live ranges see a removal and an insertion.
//!
//! The checks follow <https://dom.spec.whatwg.org/#concept-node-move>.

use super::bindings::{node_from_object, string, throw_dom_exception};
use super::dom::{self, NodeKind};
use super::with_session;
use crate::ScriptError;
use v8::{FunctionCallbackArguments, Local, PinScope, ReturnValue, Value};
use zip_dom::{Document, NodeId};

/// Why a move was refused.
enum Refusal {
    /// The tree rules forbid the move.
    Hierarchy(&'static str),
    /// The reference is not a child of the parent.
    NotFound(&'static str),
}

/// Installs `Node.prototype.moveBefore`.
///
/// Compiles the JavaScript of the module and adds the one host function that
/// validates the move. Called once per realm.
pub(crate) fn install(scope: &mut PinScope<'_, '_>) -> Result<(), ScriptError> {
    crate::js_modules::set_function(scope, "__zipEnsureMove", ensure_move);
    crate::js_modules::run(scope, "src/move_before.js")
}

/// Throws the exception of a refused move, if the tree state refuses it.
fn ensure_move(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    _return_value: ReturnValue<'_, Value>,
) {
    let Some(parent) = node_of(scope, arguments.get(0)) else {
        throw_type(scope, "The parent is not a DOM node.");
        return;
    };
    let Some(node) = node_of(scope, arguments.get(1)) else {
        throw_type(scope, "The moved node is not a DOM node.");
        return;
    };
    let reference = arguments.get(2);
    let child = if reference.is_null_or_undefined() {
        None
    } else {
        match node_of(scope, reference) {
            Some(child) => Some(child),
            None => {
                throw_type(scope, "The reference is not a DOM node.");
                return;
            }
        }
    };
    let same_root = arguments.get(3).boolean_value(scope);
    let inside = arguments.get(4).boolean_value(scope);
    match with_session(|session| check(&session.document, parent, node, child, same_root, inside)) {
        Some(Ok(())) => {}
        Some(Err(Refusal::Hierarchy(message))) => {
            throw_dom_exception(scope, "HierarchyRequestError", message);
        }
        Some(Err(Refusal::NotFound(message))) => {
            throw_dom_exception(scope, "NotFoundError", message);
        }
        None => {}
    }
}

/// Applies the checks of the standard in order.
///
/// The two shadow-aware checks arrive from the JavaScript wrapper: `same_root`
/// is the shadow-including root comparison and `inside` is the host-including
/// inclusive ancestor test, both of which need the shadow tree edges.
fn check(
    document: &Document,
    parent: NodeId,
    node: NodeId,
    child: Option<NodeId>,
    same_root: bool,
    inside: bool,
) -> Result<(), Refusal> {
    if !same_root {
        return Err(Refusal::Hierarchy("a move cannot join two trees"));
    }
    if inside {
        return Err(Refusal::Hierarchy(
            "the moved node is an ancestor of the parent",
        ));
    }
    // Only an element and character data keep a state a move can preserve, so
    // the standard refuses every other node before it looks at the parent.
    let node_kind = dom::kind(document, node);
    if !matches!(
        node_kind,
        Some(
            NodeKind::Element
                | NodeKind::Text
                | NodeKind::Comment
                | NodeKind::ProcessingInstruction
        )
    ) {
        return Err(Refusal::Hierarchy(
            "only an element or character data can move",
        ));
    }
    let parent_kind = dom::kind(document, parent);
    if !matches!(
        parent_kind,
        Some(NodeKind::Document | NodeKind::Element | NodeKind::TemplateContents)
    ) {
        return Err(Refusal::Hierarchy("the parent cannot hold children"));
    }
    if let Some(child) = child {
        if child == node {
            return Ok(());
        }
        if document.node(child).and_then(|child| child.parent()) != Some(parent) {
            return Err(Refusal::NotFound(
                "the reference is not a child of the parent",
            ));
        }
    }
    if parent_kind == Some(NodeKind::Document) {
        check_document_child(document, parent, node, child)?;
    }
    Ok(())
}

/// Applies the document rules: one element child, one doctype, and no text.
fn check_document_child(
    document: &Document,
    parent: NodeId,
    node: NodeId,
    child: Option<NodeId>,
) -> Result<(), Refusal> {
    let node_kind = dom::kind(document, node);
    if node_kind == Some(NodeKind::Text) {
        return Err(Refusal::Hierarchy("a document cannot hold a text node"));
    }
    let children: Vec<NodeId> = document
        .node(parent)
        .map(|parent| parent.children().to_vec())
        .unwrap_or_default();
    for candidate in children {
        if candidate == node {
            continue;
        }
        let candidate_kind = dom::kind(document, candidate);
        if node_kind == Some(NodeKind::Element) && candidate_kind == Some(NodeKind::Element) {
            return Err(Refusal::Hierarchy(
                "a document already has an element child",
            ));
        }
        if node_kind == Some(NodeKind::Doctype) && candidate_kind == Some(NodeKind::Doctype) {
            return Err(Refusal::Hierarchy("a document already has a doctype"));
        }
    }
    let child_kind = child.and_then(|child| dom::kind(document, child));
    if node_kind == Some(NodeKind::Element) && child_kind == Some(NodeKind::Doctype) {
        return Err(Refusal::Hierarchy("an element cannot precede the doctype"));
    }
    if node_kind == Some(NodeKind::Doctype) && child_kind == Some(NodeKind::Element) {
        return Err(Refusal::Hierarchy("a doctype cannot follow the element"));
    }
    Ok(())
}

/// Reads a node identifier from a JavaScript value.
fn node_of(scope: &mut PinScope<'_, '_>, value: Local<'_, Value>) -> Option<NodeId> {
    if value.is_null_or_undefined() {
        return None;
    }
    let object = value.to_object(scope)?;
    node_from_object(scope, object)
}

/// Throws a JavaScript `TypeError` with `message`.
fn throw_type(scope: &PinScope<'_, '_>, message: &str) {
    if let Some(message) = string(scope, message) {
        let exception = v8::Exception::type_error(scope, message);
        scope.throw_exception(exception);
    }
}
