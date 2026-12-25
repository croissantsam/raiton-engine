use super::*;
use crate::with_session_mut;
use html5lib_parser::TreeSink;
use zip_dom::NodeId;

impl HtmlStreamSink {
    pub(super) fn take_events(&mut self) -> Vec<SinkEvent> {
        std::mem::take(&mut self.events)
    }

    pub(super) fn abort_requested(&self) -> bool {
        self.stream_halted() || ABORT_FLAGS.with(|cell| cell.borrow().contains(&self.handle))
    }

    pub(super) fn try_prepare_template_patch(
        &mut self,
        template: NodeId,
        live_parent: NodeId,
    ) -> bool {
        if !self.sanitizer.attribute_allowed(HTML_NS, "template", "for") {
            return false;
        }
        let marker_name = self.meta.get(&template).and_then(|meta| {
            meta.attrs
                .iter()
                .find(|(_, name, _)| name.eq_ignore_ascii_case("for"))
                .map(|(_, _, value)| value.clone())
        });
        let Some(marker_name) = marker_name.filter(|name| !name.is_empty()) else {
            return false;
        };
        let scope = live_parent;
        let Some((start, target, end)) = with_session_mut(|session| {
            find_template_markers(&session.document, scope, &marker_name)
        })
        .flatten() else {
            return false;
        };
        if end != Some(start) {
            let children = self.children(target);
            let mut after_start = false;
            for child in children {
                if child == start {
                    after_start = true;
                    continue;
                }
                if !after_start {
                    continue;
                }
                if Some(child) == end {
                    break;
                }
                self.remove_live_node(target, child);
            }
        }
        self.pending_patches.insert(
            template,
            TemplatePatch {
                target,
                start,
                end,
                contents: None,
            },
        );
        self.deferred_upgrades.push(template);
        true
    }

    pub(super) fn finish_open_templates(&mut self) {
        let mut templates: Vec<NodeId> = self.template_patches.keys().copied().collect();
        templates.extend(self.pending_patches.keys().copied());
        for template in templates {
            self.finish_template(template);
        }
    }

    pub(super) fn finish_template(&mut self, template: NodeId) {
        self.flush_pending_text();
        let patch = self
            .template_patches
            .remove(&template)
            .or_else(|| self.pending_patches.remove(&template));
        let Some(patch) = patch else {
            return;
        };
        if let Some(contents) = patch.contents {
            self.redirects.remove(&contents);
        }
        if self.abort_requested() {
            return;
        }
        let parent_of = |node: NodeId| -> Option<NodeId> {
            with_session_mut(|session| session.document.node(node).and_then(|node| node.parent()))
                .flatten()
        };
        if let Some(parent) = parent_of(patch.start) {
            self.remove_live_node(parent, patch.start);
        }
        if let Some(end) = patch.end
            && end != patch.start
            && let Some(parent) = parent_of(end)
        {
            self.remove_live_node(parent, end);
        }
    }

    pub(super) fn remove_live_node(&mut self, parent: NodeId, child: NodeId) -> bool {
        let was_live = self.live.contains(&child);
        let was_connected = was_live && self.connected_location(parent);
        let mut removed = false;
        let mut previous = None;
        let mut next = None;
        with_session_mut(|session| {
            let document = &mut session.document;
            if document.node(child).and_then(|node| node.parent()) != Some(parent) {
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
        if !removed {
            return false;
        }
        if was_live {
            self.last_parent.insert(child, parent);
        }
        self.live.remove(&child);
        self.events.push(SinkEvent::ChildList {
            parent,
            added: Vec::new(),
            removed: vec![child],
            previous,
            next,
        });
        if was_live && !self.is_inert_parent(parent) {
            self.events.push(SinkEvent::Removed {
                node: child,
                was_connected,
            });
        }
        true
    }

    pub(super) fn append_live_text(&mut self, parent: NodeId, text: &str) {
        if text.is_empty() {
            return;
        }
        if self.pending_parent != Some(parent) {
            self.flush_pending_text();
        }
        if self.pending_parent.is_none() {
            self.pending_parent = Some(parent);
        }
        self.pending_text.push_str(text);
    }

    pub(super) fn append_physically(&mut self, parent: NodeId, child: NodeId) -> bool {
        with_session_mut(|session| session.document.append_child(parent, child).is_ok())
            .unwrap_or(false)
    }
}
