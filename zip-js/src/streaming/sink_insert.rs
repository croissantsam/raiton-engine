use super::*;
use crate::with_session_mut;
use html5lib_parser::Namespace as ParserNamespace;
use zip_dom::{NodeData, NodeId};

impl HtmlStreamSink {
    pub(super) fn insert_live_node(
        &mut self,
        child: NodeId,
        live_parent: NodeId,
        live_ref: Option<NodeId>,
    ) -> bool {
        let mut event_info = None;
        let mut inserted = false;
        with_session_mut(|session| {
            let document = &mut session.document;
            if let Some(reference) = live_ref {
                let valid = document
                    .node(reference)
                    .and_then(|node| node.parent())
                    .is_some_and(|parent| parent == live_parent);
                if !valid {
                    return;
                }
            }
            let children = document
                .node(live_parent)
                .map(|node| node.children().to_vec())
                .unwrap_or_default();
            let previous = match live_ref {
                Some(reference) => children
                    .iter()
                    .position(|&item| item == reference)
                    .and_then(|index| index.checked_sub(1))
                    .and_then(|index| children.get(index).copied()),
                None => children.last().copied(),
            };
            let next = live_ref;
            let parent_is_document = document
                .node(live_parent)
                .is_some_and(|node| matches!(node.data(), NodeData::Document));
            if parent_is_document
                && document
                    .node(child)
                    .is_some_and(|node| node.data().as_element().is_some())
                && document.node(live_parent).is_some_and(|node| {
                    node.children().iter().any(|&item| {
                        document
                            .node(item)
                            .is_some_and(|child| child.data().as_element().is_some())
                    })
                })
            {
                return;
            }
            let result = match live_ref {
                Some(reference) => document.insert_before(live_parent, child, Some(reference)),
                None => document.append_child(live_parent, child),
            };
            if result.is_ok() {
                inserted = true;
                event_info = Some((previous, next));
            }
        });
        if inserted {
            self.live.insert(child);
            self.ever_live.insert(child);
            self.last_parent.remove(&child);
            if let Some((previous, next)) = event_info {
                self.events.push(SinkEvent::ChildList {
                    parent: live_parent,
                    added: vec![child],
                    removed: Vec::new(),
                    previous,
                    next,
                });
                if !self.is_inert_parent(live_parent) {
                    let connected = self.connected_location(live_parent);
                    self.events.push(SinkEvent::Inserted {
                        node: child,
                        connected,
                    });
                }
            }
        }
        inserted
    }

    pub(super) fn handle_element_insert(
        &mut self,
        parent: NodeId,
        child: NodeId,
        explicit: Option<NodeId>,
    ) -> bool {
        if self.halted {
            with_session_mut(|session| {
                let _ = session
                    .document
                    .append_child(self.ensure_scratch_inner(), child);
            });
            return true;
        }
        let (namespace, name) = {
            let ns = self.meta_namespace(child).unwrap_or(ParserNamespace::Html);
            let name = self.element_name_for(child);
            (ns, name)
        };
        let ns_uri = element_ns_uri(namespace).to_owned();
        let parent_hoisted = self.hoisted.contains_key(&parent);
        let parent_live = self.live_location_with_session(parent, explicit);
        let location = match parent_live {
            Some(location) => location,
            None => {
                // Parent is dropped or transparent: attach the node to the
                // dropped subtree or to scratch so the parser keeps its links.
                if self.blocked.contains(&parent) {
                    with_session_mut(|session| {
                        let _ = session.document.append_child(parent, child);
                    });
                } else {
                    let scratch = self.ensure_scratch();
                    with_session_mut(|session| {
                        let _ = session.document.append_child(scratch, child);
                    });
                }
                self.blocked.insert(child);
                return true;
            }
        };
        let action = self.sanitizer.element_action(&ns_uri, &name);
        // Validate the stream insertion point before the sanitizer drops a
        // node: a displaced reference still errors the stream.
        if self.location_checks_stream_reference(parent_hoisted, location.0, location.1) {
            let valid =
                with_session_mut(|session| self.reference_valid(&session.document)).unwrap_or(true);
            if !valid {
                self.halted = true;
                if self.ever_live.contains(&child)
                    && let Some(previous) = self.last_parent.remove(&child)
                {
                    with_session_mut(|session| {
                        let _ = session.document.append_child(previous, child);
                    });
                    // Undo the queued removal of the existing node, because the
                    // failed move leaves it where it was.
                    let mut index = self.events.len();
                    while index > 0 {
                        index -= 1;
                        let keep = match &self.events[index] {
                            SinkEvent::Removed { node, .. } => *node != child,
                            SinkEvent::ChildList {
                                parent,
                                removed,
                                added,
                                ..
                            } => {
                                !(*parent == previous
                                    && removed.contains(&child)
                                    && added.is_empty())
                            }
                            _ => true,
                        };
                        if !keep {
                            self.events.remove(index);
                        }
                    }
                    self.live.insert(child);
                    return false;
                }
                return true;
            }
        }
        match action {
            ElementAction::Remove => {
                // Attach to scratch or to a dropped parent; never to the live
                // tree, so no custom element or resource starts.
                if self.blocked.contains(&parent) {
                    with_session_mut(|session| {
                        let _ = session.document.append_child(parent, child);
                    });
                } else {
                    let scratch = self.ensure_scratch();
                    with_session_mut(|session| {
                        let _ = session.document.append_child(scratch, child);
                    });
                }
                self.blocked.insert(child);
                true
            }
            ElementAction::Replace => {
                let is_template = namespace == ParserNamespace::Html && name == "template";
                let loc = if is_template { None } else { Some(location) };
                self.hoisted.insert(child, loc);
                if loc.is_none() {
                    self.blocked.insert(child);
                }
                let scratch = self.ensure_scratch();
                with_session_mut(|session| {
                    let _ = session.document.append_child(scratch, child);
                });
                // Declarative shadow roots are not attached inside a replaced
                // ancestor; the template stays a plain template.
                true
            }
            ElementAction::Allow => {
                let mut is_dsd_candidate = false;
                let (live_parent, live_ref) = location;
                if namespace == ParserNamespace::Html
                    && name == "template"
                    && !parent_hoisted
                    && self.try_prepare_template_patch(child, live_parent)
                {
                    let scratch = self.ensure_scratch();
                    with_session_mut(|session| {
                        let _ = session.document.append_child(scratch, child);
                    });
                    self.blocked.insert(child);
                    return true;
                }
                // A template element keeps its contents node attached even when
                // the template itself is hoisted or dropped.
                let inserted = self.insert_live_node(child, live_parent, live_ref);
                if !inserted {
                    if self.insertion_failure_halts(parent_hoisted, live_parent, live_ref) {
                        self.halted = true;
                        return true;
                    }
                    let scratch = self.ensure_scratch();
                    with_session_mut(|session| {
                        let _ = session.document.append_child(scratch, child);
                    });
                    self.blocked.insert(child);
                    return true;
                }
                if namespace == ParserNamespace::Html
                    && name == "template"
                    && !parent_hoisted
                    && parent != self.target
                    && !self.inert_target
                {
                    is_dsd_candidate = true;
                }
                if is_dsd_candidate {
                    self.dsd_templates.push(child);
                    self.deferred_upgrades.push(child);
                }
                true
            }
        }
    }

    pub(super) fn live_location_with_session(
        &self,
        parent: NodeId,
        explicit: Option<NodeId>,
    ) -> Option<(NodeId, Option<NodeId>)> {
        with_session_mut(|session| self.live_location(&session.document, parent, explicit))
            .flatten()
    }

    pub(super) fn ensure_scratch_inner(&mut self) -> NodeId {
        self.ensure_scratch()
    }

    pub(super) fn flush_pending_text(&mut self) {
        if self.pending_text.is_empty() {
            self.pending_parent = None;
            return;
        }
        let text = std::mem::take(&mut self.pending_text);
        let Some(parent) = self.pending_parent.take() else {
            return;
        };
        if self.halted {
            return;
        }
        let parent_hoisted = self.hoisted.contains_key(&parent);
        let location = self.live_location_with_session(parent, None);
        let Some((live_parent, live_ref)) = location else {
            if self.blocked.contains(&parent) {
                return;
            }
            return;
        };
        if self.location_checks_stream_reference(parent_hoisted, live_parent, live_ref) {
            let valid =
                with_session_mut(|session| self.reference_valid(&session.document)).unwrap_or(true);
            if !valid {
                self.halted = true;
                return;
            }
        }
        if self.blocked.contains(&live_parent) {
            return;
        }
        let mut merged = None;
        let mut inserted = None;
        let mut failed = false;
        with_session_mut(|session| {
            let document = &mut session.document;
            if let Some(reference) = live_ref {
                let valid = document
                    .node(reference)
                    .and_then(|node| node.parent())
                    .is_some_and(|value| value == live_parent);
                if !valid {
                    failed = true;
                    return;
                }
            }
            if self.blocked.contains(&live_parent) {
                return;
            }
            let children = document
                .node(live_parent)
                .map(|node| node.children().to_vec())
                .unwrap_or_default();
            let previous = match live_ref {
                Some(reference) => {
                    let Some(index) = children.iter().position(|&item| item == reference) else {
                        failed = true;
                        return;
                    };
                    index
                        .checked_sub(1)
                        .and_then(|index| children.get(index).copied())
                }
                None => children.last().copied(),
            };
            let previous_text = previous.and_then(|id| {
                document
                    .node(id)
                    .and_then(|node| node.data().as_text().map(|old| (id, old.to_owned())))
            });
            if let Some((node, old)) = previous_text {
                let combined = format!("{old}{text}");
                if document.set_character_data(node, &combined).is_ok() {
                    merged = Some((node, old));
                    return;
                }
            }
            let node = document.create_text(&text);
            let result = match live_ref {
                Some(reference) => document.insert_before(live_parent, node, Some(reference)),
                None => document.append_child(live_parent, node),
            };
            if result.is_ok() {
                inserted = Some((node, previous, live_ref));
            } else {
                failed = true;
            }
        });
        if failed {
            if self.insertion_failure_halts(parent_hoisted, live_parent, live_ref) {
                self.halted = true;
            }
            return;
        }
        if let Some((node, old)) = merged {
            self.events.push(SinkEvent::CharData { node, old });
            return;
        }
        if let Some((node, previous, next)) = inserted {
            self.live.insert(node);
            self.ever_live.insert(node);
            self.events.push(SinkEvent::ChildList {
                parent: live_parent,
                added: vec![node],
                removed: Vec::new(),
                previous,
                next,
            });
        }
    }
}
