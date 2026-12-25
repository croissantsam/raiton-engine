use super::super::support::*;
use super::super::wrapper::*;
use crate::dom;
use crate::{with_session, with_session_mut};
use v8::{FunctionCallbackArguments, PinScope, ReturnValue, Value};

use super::insert::{
    InsertionError, check_insertion, children_of, ensure_smil_lazy, is_attribute, throw_insertion,
};

/// Runs `__zipReplaceAll`: "replace all with node within this".
///
/// One mutation record carries both the removed children and the added nodes,
/// as the DOM standard orders it. A document fragment contributes its children
/// to the record, because the record names the nodes that land.
pub(crate) fn node_replace_all(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    _return_value: ReturnValue<'_, Value>,
) {
    let Some(parent) = arguments
        .get(0)
        .to_object(scope)
        .and_then(|object| node_from_object(scope, object))
    else {
        throw_type_error(scope, "not a DOM node");
        return;
    };
    let value = arguments.get(1);
    let node = if value.is_null_or_undefined() {
        None
    } else {
        match node_argument(scope, value) {
            Some(node) => Some(node),
            None => {
                throw_type_error(scope, "not a DOM node");
                return;
            }
        }
    };
    if let Some(node) = node {
        // `replaceChildren` removes every child before it inserts, so a
        // document parent has no element or doctype left when the pre-insert
        // validity check runs. Only the rules that do not read the existing
        // children apply.
        let replacing_document = with_session(|session| {
            dom::kind(&session.document, parent) == Some(dom::NodeKind::Document)
        })
        .unwrap_or(false);
        if replacing_document {
            let kind = with_session(|session| dom::kind(&session.document, node)).flatten();
            let valid = matches!(
                kind,
                Some(
                    dom::NodeKind::Doctype
                        | dom::NodeKind::Element
                        | dom::NodeKind::TemplateContents
                )
            );
            if !valid {
                throw_insertion(scope, InsertionError::Hierarchy);
                return;
            }
            if kind == Some(dom::NodeKind::TemplateContents) {
                let children = with_session(|session| children_of(&session.document, node))
                    .unwrap_or_default();
                let elements = children
                    .iter()
                    .filter(|child| {
                        with_session(|session| dom::kind(&session.document, **child)).flatten()
                            == Some(dom::NodeKind::Element)
                    })
                    .count();
                let has_text = children.iter().any(|child| {
                    with_session(|session| dom::kind(&session.document, *child)).flatten()
                        == Some(dom::NodeKind::Text)
                });
                if elements > 1 || has_text {
                    throw_insertion(scope, InsertionError::Hierarchy);
                    return;
                }
            }
        } else {
            match with_session(|session| {
                check_insertion(&session.document, parent, node, None, None)
            }) {
                Some(Ok(())) => {}
                Some(Err(error)) => {
                    throw_insertion(scope, error);
                    return;
                }
                None => return,
            }
        }
    }
    let observing = crate::mutation::observing(scope);
    let adoption = node
        .and_then(|node| crate::realm::note_adoption(scope, parent, node).map(|pair| (node, pair)));
    let landed = node.map(inserted_nodes).unwrap_or_default();
    let existing =
        with_session(|session| children_of(&session.document, parent)).unwrap_or_default();
    let removed = if observing {
        existing.clone()
    } else {
        Vec::new()
    };
    let node_old_parent = node.and_then(|node| {
        with_session(|session| session.document.node(node).and_then(|node| node.parent())).flatten()
    });
    let added = if observing {
        landed.clone()
    } else {
        Vec::new()
    };
    // A node that comes from another parent leaves it before it lands here, so
    // the observers of that parent see its removal first, one record each.
    let mut moves = Vec::new();
    if observing {
        for &node in &landed {
            let old_parent =
                with_session(|session| session.document.node(node).and_then(|node| node.parent()))
                    .flatten();
            if let Some(old_parent) = old_parent
                && old_parent != parent
            {
                let (previous, next) = session_siblings(node);
                moves.push((old_parent, node, previous, next));
            }
        }
    }
    crate::custom_elements::disconnect_before(scope, &existing);
    crate::frame::disconnect_before(scope, &existing);
    let result = with_session_mut(|session| {
        let document = &mut session.document;
        for child in children_of(document, parent) {
            document.remove_child(parent, child)?;
        }
        match node {
            Some(node) => dom::insert_before(document, parent, node, None),
            None => Ok(()),
        }
    });
    match result {
        Some(Ok(())) => {
            crate::frame::disconnect_after(scope);
            crate::shadow::notify(scope, parent);
            if observing {
                for (old_parent, node, previous, next) in moves {
                    crate::mutation::announce_child_list(
                        scope,
                        old_parent,
                        &[],
                        &[node],
                        previous,
                        next,
                    );
                }
            }
            if observing && (!removed.is_empty() || !added.is_empty()) {
                crate::mutation::announce_child_list(scope, parent, &added, &removed, None, None);
            }
            if let Some((child, (old, new))) = adoption {
                crate::custom_elements::adopted(scope, child, old, new);
            }
            crate::connection::post_connection(scope, parent, &landed);
            let mut gone = existing.clone();
            if let Some(node) = node
                && node_old_parent.is_some_and(|old_parent| old_parent != parent)
            {
                gone.push(node);
            }
            if !gone.is_empty() {
                crate::interfaces::focus_tree_removed(scope, &gone);
            }
            crate::interfaces::form_inserted_nodes(scope, &landed);
            for &node in &landed {
                ensure_smil_lazy(scope, node);
            }
        }
        Some(Err(error)) => throw_dom_error(scope, error),
        None => {}
    }
}

/// Runs `replaceChild`.
pub(crate) fn node_replace_child(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let Some(parent) = node_from_object(scope, arguments.this()) else {
        throw_type_error(scope, "not a DOM node");
        return;
    };
    let Some(new_child) = node_argument(scope, arguments.get(0)) else {
        if is_attribute(scope, arguments.get(0)) {
            throw_insertion(scope, InsertionError::Hierarchy);
            return;
        }
        throw_type_error(scope, "not a DOM node");
        return;
    };
    let Some(old_child) = node_argument(scope, arguments.get(1)) else {
        throw_type_error(scope, "not a DOM node");
        return;
    };
    match with_session(|session| {
        check_insertion(
            &session.document,
            parent,
            new_child,
            Some(old_child),
            Some(old_child),
        )
    }) {
        Some(Ok(())) => {}
        Some(Err(error)) => {
            throw_insertion(scope, error);
            return;
        }
        None => return,
    }
    let observing = crate::mutation::observing(scope);
    let adoption = crate::realm::note_adoption(scope, parent, new_child);
    let landed = inserted_nodes(new_child);
    let added = if observing {
        landed.clone()
    } else {
        Vec::new()
    };
    let old_parent_all = with_session(|session| {
        session
            .document
            .node(new_child)
            .and_then(|node| node.parent())
    })
    .flatten();
    let old_parent = old_parent_all.filter(|old_parent| *old_parent != parent);
    let self_replace = new_child == old_child;
    let same_parent = old_parent_all == Some(parent) && !self_replace;
    let (old_previous, old_next) = if old_parent_all.is_some() {
        session_siblings(new_child)
    } else {
        (None, None)
    };
    crate::custom_elements::disconnect_before(scope, &[old_child]);
    crate::frame::disconnect_before(scope, &[old_child]);
    match with_session_mut(|session| {
        dom::replace_child(&mut session.document, parent, new_child, old_child)
    }) {
        Some(Ok(())) => {
            crate::frame::disconnect_after(scope);
            crate::shadow::notify(scope, parent);
            if observing {
                if let Some(old_parent) = old_parent {
                    crate::mutation::announce_child_list(
                        scope,
                        old_parent,
                        &[],
                        &[new_child],
                        old_previous,
                        old_next,
                    );
                }
                if same_parent {
                    crate::mutation::announce_child_list(
                        scope,
                        parent,
                        &[],
                        &[new_child],
                        old_previous,
                        old_next,
                    );
                }
                if self_replace {
                    crate::mutation::announce_child_list(
                        scope,
                        parent,
                        &[],
                        &[new_child],
                        None,
                        None,
                    );
                    crate::mutation::announce_child_list(scope, parent, &added, &[], None, None);
                } else {
                    crate::mutation::announce_child_list(
                        scope,
                        parent,
                        &added,
                        &[old_child],
                        None,
                        None,
                    );
                }
            }
            if let Some((old, new)) = adoption {
                crate::custom_elements::adopted(scope, new_child, old, new);
            }
            crate::connection::post_connection(scope, parent, &landed);
            crate::interfaces::focus_tree_removed(scope, &[old_child]);
            if new_child != old_child && old_parent_all.is_some() {
                crate::interfaces::focus_tree_removed(scope, &[new_child]);
            }
            crate::interfaces::form_inserted_nodes(scope, &landed);
            ensure_smil_lazy(scope, new_child);
            return_value.set(node_object(scope, old_child).into());
        }
        Some(Err(error)) => throw_dom_error(scope, error),
        None => {}
    }
}
