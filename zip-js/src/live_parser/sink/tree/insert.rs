//! The insertion methods of the live HTML tree sink.

use super::super::LiveHtmlSink;
use zip_dom::{NodeData, NodeId};

pub(super) fn append_child(sink: &mut LiveHtmlSink, parent: NodeId, child: NodeId) -> bool {
    let (parent, reference, redirected) = sink.redirect_location(parent, None);
    let previous = match reference {
        Some(reference) => sink.document.node(parent).and_then(|node| {
            node.children()
                .iter()
                .position(|item| *item == reference)
                .and_then(|index| index.checked_sub(1))
                .and_then(|index| node.children().get(index).copied())
        }),
        None => sink.last_child(parent),
    };
    let result = match reference {
        Some(reference) => sink.document.insert_before(parent, child, Some(reference)),
        None => sink.document.append_child(parent, child),
    };
    if result.is_err() {
        return false;
    }
    sink.note_added(parent, child, previous, reference);
    sink.note_declarative_shadow(parent, child);
    sink.note_meta(child);
    if sink
        .document
        .node(child)
        .is_some_and(|node| matches!(node.data(), NodeData::ProcessingInstruction(_)))
    {
        sink.patch_index.clear();
    }
    if redirected {
        sink.note_patched(child);
    }
    true
}

pub(super) fn append_text(sink: &mut LiveHtmlSink, parent: NodeId, text: &str) -> Option<NodeId> {
    let (parent, reference, _redirected) = sink.redirect_location(parent, None);
    let previous = match reference {
        Some(reference) => sink.document.node(parent).and_then(|node| {
            node.children()
                .iter()
                .position(|item| *item == reference)
                .and_then(|index| index.checked_sub(1))
                .and_then(|index| node.children().get(index).copied())
        }),
        None => sink.last_child(parent),
    };
    let child = match reference {
        Some(reference) => {
            let child = sink.document.create_text(text);
            if sink
                .document
                .insert_before(parent, child, Some(reference))
                .is_err()
            {
                return None;
            }
            child
        }
        None => sink.document.append_text(parent, text).ok()?,
    };
    if previous != Some(child) {
        sink.note_added(parent, child, previous, reference);
    }
    Some(child)
}

pub(super) fn insert_before(
    sink: &mut LiveHtmlSink,
    parent: NodeId,
    child: NodeId,
    reference: Option<NodeId>,
) -> bool {
    let (parent, reference, redirected) = sink.redirect_location(parent, reference);
    let previous = match reference {
        Some(reference) => sink.document.node(parent).and_then(|node| {
            node.children()
                .iter()
                .position(|item| *item == reference)
                .and_then(|index| index.checked_sub(1))
                .and_then(|index| node.children().get(index).copied())
        }),
        None => sink.last_child(parent),
    };
    if sink
        .document
        .insert_before(parent, child, reference)
        .is_err()
    {
        return false;
    }
    sink.note_added(parent, child, previous, reference);
    sink.note_declarative_shadow(parent, child);
    sink.note_meta(child);
    if sink
        .document
        .node(child)
        .is_some_and(|node| matches!(node.data(), NodeData::ProcessingInstruction(_)))
    {
        sink.patch_index.clear();
    }
    if redirected {
        sink.note_patched(child);
    }
    true
}
