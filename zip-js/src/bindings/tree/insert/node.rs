//! `appendChild` and `insertBefore` of `Node.prototype`.

use super::super::super::support::*;
use super::super::super::wrapper::*;
use super::{
    InsertionError, check_insertion, clear_nonce, ensure_smil_lazy, is_attribute, throw_insertion,
};
use crate::dom;
use crate::{with_session, with_session_mut};
use v8::{FunctionCallbackArguments, PinScope, ReturnValue, Value};

pub(crate) fn node_append_child(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let Some(parent) = node_from_object(scope, arguments.this()) else {
        throw_type_error(scope, "not a DOM node");
        return;
    };
    let Some(child) = node_argument(scope, arguments.get(0)) else {
        if is_attribute(scope, arguments.get(0)) {
            throw_insertion(scope, InsertionError::Hierarchy);
            return;
        }
        throw_type_error(scope, "not a DOM node");
        return;
    };
    match with_session(|session| check_insertion(&session.document, parent, child, None, None)) {
        Some(Ok(())) => {}
        Some(Err(error)) => {
            throw_insertion(scope, error);
            return;
        }
        None => return,
    }
    let observing = crate::mutation::observing(scope);
    let adoption = crate::realm::note_adoption(scope, parent, child);
    let landed = inserted_nodes(child);
    let added = if observing {
        landed.clone()
    } else {
        Vec::new()
    };
    // A child that leaves another parent leaves it before it lands here. A
    // child that already belongs to this parent leaves it too, and its removal
    // is a record of its own, before the addition.
    let old_parent_all =
        with_session(|session| session.document.node(child).and_then(|node| node.parent()))
            .flatten();
    let old_parent = old_parent_all.filter(|old_parent| *old_parent != parent);
    let same_parent = old_parent_all == Some(parent);
    let (old_previous, old_next) = if observing && old_parent_all.is_some() {
        session_siblings(child)
    } else {
        (None, None)
    };
    crate::custom_elements::disconnect_before(scope, &[child]);
    match with_session_mut(|session| dom::insert_before(&mut session.document, parent, child, None))
    {
        Some(Ok(())) => {
            clear_nonce(scope, child);
            crate::shadow::notify(scope, parent);
            if observing {
                if let Some(old_parent) = old_parent {
                    crate::mutation::announce_child_list(
                        scope,
                        old_parent,
                        &[],
                        &[child],
                        old_previous,
                        old_next,
                    );
                }
                if same_parent {
                    crate::mutation::announce_child_list(
                        scope,
                        parent,
                        &[],
                        &[child],
                        old_previous,
                        old_next,
                    );
                }
                let from_fragment = with_session(|session| {
                    dom::kind(&session.document, child) == Some(dom::NodeKind::TemplateContents)
                })
                .unwrap_or(false);
                if from_fragment && !landed.is_empty() {
                    crate::mutation::announce_child_list(scope, child, &[], &landed, None, None);
                }
                let previous = landed
                    .first()
                    .map(|first| session_siblings(*first).0)
                    .unwrap_or(None);
                crate::mutation::announce_child_list(scope, parent, &added, &[], previous, None);
            }
            if let Some((old, new)) = adoption {
                crate::custom_elements::adopted(scope, child, old, new);
            }
            crate::connection::post_connection(scope, parent, &landed);
            if old_parent_all.is_some() {
                crate::interfaces::focus_tree_removed(scope, &[child]);
            }
            crate::interfaces::form_inserted(scope, child);
            for inserted in &landed {
                crate::interfaces::details_inserted(scope, *inserted);
            }
            ensure_smil_lazy(scope, child);
            return_value.set(node_object(scope, child).into());
        }
        Some(Err(error)) => throw_dom_error(scope, error),
        None => {}
    }
}
/// Runs `insertBefore`.
pub(crate) fn node_insert_before(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let Some(parent) = node_from_object(scope, arguments.this()) else {
        throw_type_error(scope, "not a DOM node");
        return;
    };
    let Some(child) = node_argument(scope, arguments.get(0)) else {
        if is_attribute(scope, arguments.get(0)) {
            throw_insertion(scope, InsertionError::Hierarchy);
            return;
        }
        throw_type_error(scope, "not a DOM node");
        return;
    };
    // The second argument is required: a call with one argument is a WebIDL
    // `TypeError`, while an explicit `null` or `undefined` appends.
    if arguments.length() < 2 {
        throw_type_error(scope, "2 arguments required, but only 1 present.");
        return;
    }
    let reference_value = arguments.get(1);
    let reference = if reference_value.is_null_or_undefined() {
        None
    } else {
        match node_argument(scope, reference_value) {
            Some(node) => Some(node),
            None => {
                throw_type_error(scope, "not a DOM node");
                return;
            }
        }
    };
    match with_session(|session| check_insertion(&session.document, parent, child, reference, None))
    {
        Some(Ok(())) => {}
        Some(Err(error)) => {
            throw_insertion(scope, error);
            return;
        }
        None => return,
    }
    let observing = crate::mutation::observing(scope);
    let adoption = crate::realm::note_adoption(scope, parent, child);
    let landed = inserted_nodes(child);
    let added = if observing {
        landed.clone()
    } else {
        Vec::new()
    };
    let old_parent_all =
        with_session(|session| session.document.node(child).and_then(|node| node.parent()))
            .flatten();
    let old_parent = old_parent_all.filter(|old_parent| *old_parent != parent);
    let same_parent = old_parent_all == Some(parent);
    let (old_previous, old_next) = if observing && old_parent_all.is_some() {
        session_siblings(child)
    } else {
        (None, None)
    };
    crate::custom_elements::disconnect_before(scope, &[child]);
    match with_session_mut(|session| {
        dom::insert_before(&mut session.document, parent, child, reference)
    }) {
        Some(Ok(())) => {
            clear_nonce(scope, child);
            crate::shadow::notify(scope, parent);
            if observing {
                if let Some(old_parent) = old_parent {
                    crate::mutation::announce_child_list(
                        scope,
                        old_parent,
                        &[],
                        &[child],
                        old_previous,
                        old_next,
                    );
                }
                if same_parent {
                    crate::mutation::announce_child_list(
                        scope,
                        parent,
                        &[],
                        &[child],
                        old_previous,
                        old_next,
                    );
                }
                let from_fragment = with_session(|session| {
                    dom::kind(&session.document, child) == Some(dom::NodeKind::TemplateContents)
                })
                .unwrap_or(false);
                if from_fragment && !landed.is_empty() {
                    crate::mutation::announce_child_list(scope, child, &[], &landed, None, None);
                }
                let previous = landed
                    .first()
                    .map(|first| session_siblings(*first).0)
                    .unwrap_or(None);
                crate::mutation::announce_child_list(
                    scope,
                    parent,
                    &added,
                    &[],
                    previous,
                    reference,
                );
            }
            if let Some((old, new)) = adoption {
                crate::custom_elements::adopted(scope, child, old, new);
            }
            crate::connection::post_connection(scope, parent, &landed);
            if old_parent_all.is_some() {
                crate::interfaces::focus_tree_removed(scope, &[child]);
            }
            crate::interfaces::form_inserted(scope, child);
            for inserted in &landed {
                crate::interfaces::details_inserted(scope, *inserted);
            }
            ensure_smil_lazy(scope, child);
            return_value.set(node_object(scope, child).into());
        }
        Some(Err(error)) => throw_dom_error(scope, error),
        None => {}
    }
}
