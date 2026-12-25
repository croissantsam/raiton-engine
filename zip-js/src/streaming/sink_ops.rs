//! Operations the sink delegates to the methods of [`super::sink::HtmlStreamSink`].

use super::*;
use crate::with_session_mut;
use html5lib_parser::Namespace as ParserNamespace;
use zip_dom::{NodeData, NodeId};

pub(super) fn append_child(sink: &mut HtmlStreamSink, parent: NodeId, child: NodeId) -> bool {
    // Template contents belong to their template element in the store,
    // whatever happens to the element.
    if sink.meta.get(&child).is_some_and(|meta| meta.is_contents) {
        if let Some(patch) = sink.pending_patches.remove(&parent) {
            sink.redirects.insert(child, (patch.target, patch.end));
            sink.template_patches.insert(
                parent,
                TemplatePatch {
                    contents: Some(child),
                    ..patch
                },
            );
        }
        return sink.append_physically(parent, child);
    }
    sink.flush_pending_text();
    let is_text = sink
        .meta
        .get(&child)
        .is_some_and(|meta| meta.namespace.is_none() && meta.text != String::new())
        || with_session_mut(|session| {
            session
                .document
                .node(child)
                .is_some_and(|node| matches!(node.data(), NodeData::Text(_)))
        })
        .unwrap_or(false);
    if is_text {
        sink.flush_pending_text();
        if sink.halted {
            return true;
        }
        let parent_hoisted = sink.hoisted.contains_key(&parent);
        let Some((live_parent, live_ref)) = sink.live_location_with_session(parent, None) else {
            return true;
        };
        if sink.location_checks_stream_reference(parent_hoisted, live_parent, live_ref) {
            let valid =
                with_session_mut(|session| sink.reference_valid(&session.document)).unwrap_or(true);
            if !valid {
                sink.halted = true;
                return true;
            }
        }
        if sink.insert_live_node(child, live_parent, live_ref) {
            return true;
        }
        if sink.insertion_failure_halts(parent_hoisted, live_parent, live_ref) {
            sink.halted = true;
        }
        return true;
    }
    if sink.halted {
        if sink.blocked.contains(&parent) {
            return sink.append_physically(parent, child);
        }
        let scratch = sink.ensure_scratch();
        let _ = sink.append_physically(scratch, child);
        return true;
    }
    // Comments and doctypes have their own rules.
    let is_comment = with_session_mut(|session| {
        session
            .document
            .node(child)
            .is_some_and(|node| matches!(node.data(), NodeData::Comment(_)))
    })
    .unwrap_or(false);
    if is_comment {
        let allow = !sink.sanitizer.enabled || sink.sanitizer.allow_comments;
        if !allow {
            return true;
        }
        let parent_hoisted = sink.hoisted.contains_key(&parent);
        if let Some((live_parent, live_ref)) = sink.live_location_with_session(parent, None) {
            if sink.location_checks_stream_reference(parent_hoisted, live_parent, live_ref) {
                let valid = with_session_mut(|session| sink.reference_valid(&session.document))
                    .unwrap_or(true);
                if !valid {
                    sink.halted = true;
                    return true;
                }
            }
            if sink.insert_live_node(child, live_parent, live_ref) {
                return true;
            }
            if sink.insertion_failure_halts(parent_hoisted, live_parent, live_ref) {
                sink.halted = true;
            }
            return true;
        }
        return true;
    }
    sink.handle_element_insert(parent, child, None)
}

pub(super) fn insert_before(
    sink: &mut HtmlStreamSink,
    parent: NodeId,
    child: NodeId,
    reference: Option<NodeId>,
) -> bool {
    if sink.meta.get(&child).is_some_and(|meta| meta.is_contents) {
        return sink.append_physically(parent, child);
    }
    sink.flush_pending_text();
    if sink.halted {
        return true;
    }
    let is_text = with_session_mut(|session| {
        session
            .document
            .node(child)
            .is_some_and(|node| matches!(node.data(), NodeData::Text(_)))
    })
    .unwrap_or(false);
    if is_text {
        // A text node created by `create_text` for a fostered run.
        let parent_hoisted = sink.hoisted.contains_key(&parent);
        if let Some((live_parent, live_ref)) = sink.live_location_with_session(parent, reference) {
            if sink.location_checks_stream_reference(parent_hoisted, live_parent, live_ref) {
                let valid = with_session_mut(|session| sink.reference_valid(&session.document))
                    .unwrap_or(true);
                if !valid {
                    sink.halted = true;
                    return true;
                }
            }
            // Foster text: remove any existing text at that spot merged by
            // the parser's own rules; insert the node as-is.
            let inserted = sink.insert_live_node(child, live_parent, live_ref);
            if inserted {
                return true;
            }
            if sink.insertion_failure_halts(parent_hoisted, live_parent, live_ref) {
                sink.halted = true;
            }
            return true;
        }
        return true;
    }
    sink.handle_element_insert(parent, child, reference)
}

pub(super) fn remove_child(sink: &mut HtmlStreamSink, parent: NodeId, child: NodeId) -> bool {
    sink.flush_pending_text();
    let was_live = sink.live.contains(&child);
    let was_connected = was_live && sink.connected_location(parent);
    let mut removed = false;
    let mut previous = None;
    let mut next = None;
    with_session_mut(|session| {
        let document = &mut session.document;
        let current_parent = document.node(child).and_then(|node| node.parent());
        if current_parent != Some(parent) {
            return;
        }
        let children = document
            .node(parent)
            .map(|node| node.children().to_vec())
            .unwrap_or_default();
        if let Some(index) = children.iter().position(|&item| item == child) {
            previous = index
                .checked_sub(1)
                .and_then(|value| children.get(value).copied());
            next = children.get(index + 1).copied();
        }
        if document.remove_child(parent, child).is_ok() {
            removed = true;
        }
    });
    if removed {
        if was_live {
            sink.last_parent.insert(child, parent);
        }
        sink.live.remove(&child);
        sink.events.push(SinkEvent::ChildList {
            parent,
            added: Vec::new(),
            removed: vec![child],
            previous,
            next,
        });
        if was_live && !sink.is_inert_parent(parent) {
            sink.events.push(SinkEvent::Removed {
                node: child,
                was_connected,
            });
        }
        true
    } else {
        // A node that was never attached to its parser parent (dropped or
        // hoisted) is unlinked from scratch instead.
        with_session_mut(|session| {
            if session.document.remove_child(parent, child).is_ok() {
                return true;
            }
            if let Some(scratch) = sink.scratch
                && session.document.remove_child(scratch, child).is_ok()
            {
                return true;
            }
            false
        })
        .unwrap_or(false)
    }
}

pub(super) fn set_attribute(
    sink: &mut HtmlStreamSink,
    node: NodeId,
    prefix: Option<&str>,
    name: &str,
    value: &str,
) -> bool {
    let meta = sink.meta.entry(node).or_default();
    let mut replaced = false;
    for (existing_prefix, existing_name, existing_value) in &mut meta.attrs {
        if existing_name.eq_ignore_ascii_case(name) && existing_prefix.as_deref() == prefix {
            *existing_value = value.to_owned();
            replaced = true;
            break;
        }
    }
    if !replaced {
        meta.attrs
            .push((prefix.map(str::to_owned), name.to_owned(), value.to_owned()));
    }
    let namespace = sink.meta_namespace(node).unwrap_or(ParserNamespace::Html);
    let element_name = sink.element_name_for(node);
    let ns_uri = element_ns_uri(namespace);
    if !sink
        .sanitizer
        .attribute_allowed(ns_uri, &element_name, name)
    {
        return true;
    }
    with_session_mut(|session| match prefix {
        Some(prefix) => session
            .document
            .set_attribute_with_prefix(node, prefix, name, value)
            .is_ok(),
        None => session
            .document
            .set_attribute_preserving_case(node, name, value)
            .is_ok(),
    })
    .unwrap_or(false)
}
