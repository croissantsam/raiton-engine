//! Announcements of DOM writes to the mutation observers of the realm.
//!
//! The bindings call these after a successful write; the queue itself lives in
//! JavaScript under `mutation/js/`.

use super::observing;
use crate::bindings::{node_object, string};
use v8::{Local, PinScope, Value};
use zip_dom::NodeId;

/// Announces a child list change to the observers of the realm.
pub(crate) fn announce_child_list(
    scope: &mut PinScope<'_, '_>,
    target: NodeId,
    added: &[NodeId],
    removed: &[NodeId],
    previous: Option<NodeId>,
    next: Option<NodeId>,
) {
    if !observing(scope) {
        return;
    }
    // A record for an insertion names the siblings the inserted run has in its
    // new parent. The callers pass the siblings of the child before it moved,
    // which are the ones of its old parent, so the record reads them from the
    // tree. A record that also removes nodes (replace, replace all, textContent)
    // keeps the values of its caller: the standard asks for null or for the
    // siblings the removed node had before the change.
    let (previous, next) = if !added.is_empty() && removed.is_empty() {
        let first = added[0];
        let last = added[added.len() - 1];
        crate::with_session(|session| {
            (
                crate::dom::sibling(&session.document, first, false),
                crate::dom::sibling(&session.document, last, true),
            )
        })
        .unwrap_or((previous, next))
    } else {
        (previous, next)
    };
    emit_child_list(scope, target, added, removed, previous, next);
}

/// Announces a child list change with the siblings the caller captured.
///
/// The parser inserts nodes directly into its tree, so the siblings at the
/// moment of the insertion are the ones the record must name. The ordinary
/// [`announce_child_list`] reads the siblings from the tree afterwards, which
/// is too late when later siblings follow before the script runs.
pub(crate) fn announce_child_list_exact(
    scope: &mut PinScope<'_, '_>,
    target: NodeId,
    added: &[NodeId],
    removed: &[NodeId],
    previous: Option<NodeId>,
    next: Option<NodeId>,
) {
    if !observing(scope) {
        return;
    }
    emit_child_list(scope, target, added, removed, previous, next);
}

/// Builds and queues one child list mutation record.
fn emit_child_list(
    scope: &mut PinScope<'_, '_>,
    target: NodeId,
    added: &[NodeId],
    removed: &[NodeId],
    previous: Option<NodeId>,
    next: Option<NodeId>,
) {
    let target = node_object(scope, target).into();
    let added = node_array(scope, added);
    let removed = node_array(scope, removed);
    let previous = node_or_null(scope, previous);
    let next = node_or_null(scope, next);
    call(
        scope,
        Record {
            kind: "childList",
            target,
            added,
            removed,
            previous,
            next,
            name: None,
            namespace: None,
            old_value: None,
        },
    );
}

/// Announces an attribute change to the observers of the realm.
pub(crate) fn announce_attribute(
    scope: &mut PinScope<'_, '_>,
    target: NodeId,
    name: &str,
    old: Option<&str>,
) {
    if !observing(scope) {
        return;
    }
    let target = node_object(scope, target).into();
    let empty = v8::Array::new(scope, 0);
    let name = string(scope, name);
    let old = old.and_then(|value| string(scope, value));
    let name_value = name.map(|value| value.into());
    let old_value = old.map(|value| value.into());
    call(
        scope,
        Record {
            kind: "attributes",
            target,
            added: empty.into(),
            removed: empty.into(),
            previous: v8::null(scope).into(),
            next: v8::null(scope).into(),
            name: name_value,
            namespace: None,
            old_value,
        },
    );
}

/// Announces a namespaced attribute change to the observers of the realm.
pub(crate) fn announce_attribute_ns(
    scope: &mut PinScope<'_, '_>,
    target: NodeId,
    name: &str,
    namespace: &str,
    old: Option<&str>,
) {
    if !observing(scope) {
        return;
    }
    let target = node_object(scope, target).into();
    let empty = v8::Array::new(scope, 0);
    let name = string(scope, name);
    let namespace = if namespace.is_empty() {
        None
    } else {
        string(scope, namespace)
    };
    let old = old.and_then(|value| string(scope, value));
    let name_value = name.map(|value| value.into());
    let namespace_value = namespace.map(|value| value.into());
    let old_value = old.map(|value| value.into());
    call(
        scope,
        Record {
            kind: "attributes",
            target,
            added: empty.into(),
            removed: empty.into(),
            previous: v8::null(scope).into(),
            next: v8::null(scope).into(),
            name: name_value,
            namespace: namespace_value,
            old_value,
        },
    );
}

/// Announces a character data change to the observers of the realm.
pub(crate) fn announce_character_data(
    scope: &mut PinScope<'_, '_>,
    target: NodeId,
    old: Option<&str>,
) {
    if !observing(scope) {
        return;
    }
    let target = node_object(scope, target).into();
    let empty = v8::Array::new(scope, 0);
    let old = old.and_then(|value| string(scope, value));
    let old_value = old.map(|value| value.into());
    call(
        scope,
        Record {
            kind: "characterData",
            target,
            added: empty.into(),
            removed: empty.into(),
            previous: v8::null(scope).into(),
            next: v8::null(scope).into(),
            name: None,
            namespace: None,
            old_value,
        },
    );
}

/// Builds a JavaScript array of node wrappers.
fn node_array<'s>(scope: &mut PinScope<'s, '_>, nodes: &[NodeId]) -> Local<'s, Value> {
    let count = i32::try_from(nodes.len()).unwrap_or(i32::MAX);
    let array = v8::Array::new(scope, count);
    for (index, node) in nodes.iter().enumerate() {
        let wrapper = node_object(scope, *node);
        array.set_index(scope, index as u32, wrapper.into());
    }
    array.into()
}

/// Builds a wrapper, or `null` when the node is absent.
fn node_or_null<'s>(scope: &mut PinScope<'s, '_>, node: Option<NodeId>) -> Local<'s, Value> {
    match node {
        Some(node) => node_object(scope, node).into(),
        None => v8::null(scope).into(),
    }
}

/// The fields of one mutation record, as JavaScript values.
struct Record<'a> {
    /// The record type: `childList`, `attributes` or `characterData`.
    kind: &'a str,
    /// The target node of the mutation.
    target: Local<'a, Value>,
    /// The nodes added by a child list mutation.
    added: Local<'a, Value>,
    /// The nodes removed by a child list mutation.
    removed: Local<'a, Value>,
    /// The previous sibling of the changed range.
    previous: Local<'a, Value>,
    /// The next sibling of the changed range.
    next: Local<'a, Value>,
    /// The name of the changed attribute, when there is one.
    name: Option<Local<'a, Value>>,
    /// The namespace of the changed attribute, when there is one.
    namespace: Option<Local<'a, Value>>,
    /// The previous value of the changed attribute, when there is one.
    old_value: Option<Local<'a, Value>>,
}

/// Calls the realm's record function with one mutation.
///
/// The call sits behind a `TryCatch`: a failure in the queue must not leave a
/// pending exception that would fail the page script.
fn call(scope: &mut PinScope<'_, '_>, record: Record<'_>) {
    let Record {
        kind,
        target,
        added,
        removed,
        previous,
        next,
        name,
        namespace,
        old_value,
    } = record;
    let Some(host) = crate::js_modules::host(scope) else {
        return;
    };
    let Some(value) = crate::js_modules::lookup(scope, "__zipMutationRecord") else {
        return;
    };
    if !value.is_function() {
        return;
    }
    let function = value.cast::<v8::Function>();
    let Some(kind) = string(scope, kind) else {
        return;
    };
    let missing = v8::undefined(scope).into();
    let try_catch = std::pin::pin!(v8::TryCatch::new(scope));
    let try_catch = try_catch.init();
    let arguments = [
        kind.into(),
        target,
        added,
        removed,
        previous,
        next,
        name.unwrap_or(missing),
        namespace.unwrap_or(missing),
        old_value.unwrap_or(missing),
    ];
    function.call(&try_catch, host.into(), &arguments);
}
