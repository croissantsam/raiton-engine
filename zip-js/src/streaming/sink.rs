use super::*;
use crate::with_session_mut;
use html5lib_parser::Namespace as ParserNamespace;
use std::collections::{HashMap, HashSet};
use zip_dom::{Document, Namespace, NodeData, NodeId};

// -------------------------------------------------------------------- sink --

#[derive(Default)]
pub(super) struct NodeMeta {
    pub(super) name: String,
    pub(super) namespace: Option<ParserNamespace>,
    pub(super) attrs: Vec<(Option<String>, String, String)>,
    pub(super) text: String,
    pub(super) is_contents: bool,
    pub(super) is_doctype: bool,
}

#[derive(Clone)]
pub(super) enum SinkEvent {
    ChildList {
        parent: NodeId,
        added: Vec<NodeId>,
        removed: Vec<NodeId>,
        previous: Option<NodeId>,
        next: Option<NodeId>,
    },
    CharData {
        node: NodeId,
        old: String,
    },
    Inserted {
        node: NodeId,
        connected: bool,
    },
    Removed {
        node: NodeId,
        was_connected: bool,
    },
}

pub(super) struct TemplatePatch {
    pub(super) target: NodeId,
    pub(super) start: NodeId,
    pub(super) end: Option<NodeId>,
    pub(super) contents: Option<NodeId>,
}

pub(super) struct HtmlStreamSink {
    pub(super) handle: u32,
    pub(super) target: NodeId,
    pub(super) reference: Option<NodeId>,
    pub(super) context_alias: Option<NodeId>,
    pub(super) inert_target: bool,
    pub(super) target_connected: bool,
    pub(super) run_scripts: bool,
    pub(super) sanitizer: Sanitizer,
    pub(super) meta: HashMap<NodeId, NodeMeta>,
    pub(super) scratch: Option<NodeId>,
    pub(super) pending_text: String,
    pub(super) pending_parent: Option<NodeId>,
    pub(super) hoisted: HashMap<NodeId, Option<(NodeId, Option<NodeId>)>>,
    pub(super) blocked: HashSet<NodeId>,
    pub(super) live: HashSet<NodeId>,
    pub(super) ever_live: HashSet<NodeId>,
    pub(super) last_parent: HashMap<NodeId, NodeId>,
    pub(super) styles: Vec<NodeId>,
    pub(super) events: Vec<SinkEvent>,
    pub(super) dsd_templates: Vec<NodeId>,
    pub(super) redirects: HashMap<NodeId, (NodeId, Option<NodeId>)>,
    pub(super) template_patches: HashMap<NodeId, TemplatePatch>,
    pub(super) pending_patches: HashMap<NodeId, TemplatePatch>,
    pub(super) shadow_hosts: HashMap<NodeId, NodeId>,
    pub(super) deferred_upgrades: Vec<NodeId>,
    pub(super) halted: bool,
}

impl HtmlStreamSink {
    pub(super) fn new(
        target: NodeId,
        inert_target: bool,
        target_connected: bool,
        run_scripts: bool,
        sanitizer: Sanitizer,
    ) -> Self {
        Self {
            handle: 0,
            target,
            reference: None,
            context_alias: None,
            inert_target,
            target_connected,
            run_scripts,
            sanitizer,
            meta: HashMap::new(),
            scratch: None,
            pending_text: String::new(),
            pending_parent: None,
            hoisted: HashMap::new(),
            blocked: HashSet::new(),
            live: HashSet::new(),
            ever_live: HashSet::new(),
            last_parent: HashMap::new(),
            styles: Vec::new(),
            events: Vec::new(),
            dsd_templates: Vec::new(),
            redirects: HashMap::new(),
            template_patches: HashMap::new(),
            pending_patches: HashMap::new(),
            shadow_hosts: HashMap::new(),
            deferred_upgrades: Vec::new(),
            halted: false,
        }
    }

    pub(super) fn take_declarative_templates(&mut self) -> Vec<NodeId> {
        std::mem::take(&mut self.dsd_templates)
    }

    pub(super) fn add_declarative_redirects(&mut self, entries: Vec<(NodeId, NodeId, NodeId)>) {
        for (contents, root, host) in entries {
            self.redirects.insert(contents, (root, None));
            self.shadow_hosts.insert(root, host);
        }
    }

    pub(super) fn take_deferred_upgrades(&mut self) -> Vec<NodeId> {
        std::mem::take(&mut self.deferred_upgrades)
    }

    pub(super) fn deferred_upgrades(&self) -> Vec<NodeId> {
        self.deferred_upgrades.clone()
    }

    pub(super) fn meta_namespace(&self, node: NodeId) -> Option<ParserNamespace> {
        if let Some(meta) = self.meta.get(&node) {
            return meta.namespace;
        }
        with_session_mut(|session| {
            session.document.node(node).and_then(|node| {
                node.data()
                    .as_element()
                    .map(|el| parser_namespace(el.namespace()))
            })
        })
        .flatten()
    }

    pub(super) fn meta_name(&self, node: NodeId) -> Option<String> {
        if let Some(meta) = self.meta.get(&node) {
            if !meta.name.is_empty() {
                return Some(meta.name.clone());
            }
        }
        None
    }

    pub(super) fn element_name_for(&self, node: NodeId) -> String {
        if let Some(name) = self.meta_name(node) {
            return name;
        }
        with_session_mut(|session| {
            session
                .document
                .node(node)
                .and_then(|node| node.data().as_element().map(|el| el.name().to_owned()))
        })
        .flatten()
        .unwrap_or_default()
    }

    pub(super) fn reference_valid(&self, document: &Document) -> bool {
        let Some(reference) = self.reference else {
            return true;
        };
        document
            .node(reference)
            .and_then(|node| node.parent())
            .is_some_and(|parent| parent == self.target)
    }

    pub(super) fn location_checks_stream_reference(
        &self,
        parent_hoisted: bool,
        live_parent: NodeId,
        live_ref: Option<NodeId>,
    ) -> bool {
        live_parent == self.target
            && self.reference.is_some()
            && (!parent_hoisted || live_ref == self.reference)
    }

    pub(super) fn insertion_failure_halts(
        &self,
        parent_hoisted: bool,
        live_parent: NodeId,
        live_ref: Option<NodeId>,
    ) -> bool {
        if live_parent != self.target {
            return false;
        }
        !parent_hoisted || (self.reference.is_some() && live_ref == self.reference)
    }

    pub(super) fn ensure_scratch(&mut self) -> NodeId {
        if let Some(scratch) = self.scratch {
            return scratch;
        }
        let scratch =
            with_session_mut(|session| session.document.create_fragment()).unwrap_or(self.target);
        self.scratch = Some(scratch);
        scratch
    }

    pub(super) fn is_inert_parent(&self, parent: NodeId) -> bool {
        if self.inert_target && parent == self.target {
            return true;
        }
        with_session_mut(|session| {
            let mut current = parent;
            loop {
                let Some(node) = session.document.node(current) else {
                    return false;
                };
                if matches!(node.data(), NodeData::TemplateContents) {
                    if let Some(grand) = node.parent()
                        && let Some(grand_node) = session.document.node(grand)
                        && let Some(element) = grand_node.data().as_element()
                        && element.namespace() == Namespace::Html
                        && element.name() == "template"
                    {
                        return true;
                    }
                    return false;
                }
                match node.parent() {
                    Some(next_node) => current = next_node,
                    None => return false,
                }
            }
        })
        .unwrap_or(false)
    }

    /// Resolves where an insertion into `parent` lands in the live tree.
    /// Returns `None` when the parent is dropped or hoisted without children.
    pub(super) fn live_location(
        &self,
        document: &Document,
        parent: NodeId,
        explicit: Option<NodeId>,
    ) -> Option<(NodeId, Option<NodeId>)> {
        let parent = if self.context_alias == Some(parent) {
            self.target
        } else {
            parent
        };
        if let Some(&(target, reference)) = self.redirects.get(&parent) {
            let reference = reference.filter(|reference| {
                document
                    .node(*reference)
                    .and_then(|node| node.parent())
                    .is_some_and(|parent| parent == target)
            });
            return Some((target, reference));
        }
        if self.blocked.contains(&parent) {
            return None;
        }
        if let Some(location) = self.hoisted.get(&parent) {
            return *location;
        }
        if parent == self.target {
            if let Some(reference) = explicit {
                return Some((self.target, Some(reference)));
            }
            return Some((self.target, self.reference));
        }
        if explicit.is_some() {
            Some((parent, explicit))
        } else {
            // A nested parent may itself be detached (a template content), but
            // that is a valid live insertion location.
            let _ = document;
            Some((parent, None))
        }
    }

    pub(super) fn connected_location(&self, parent: NodeId) -> bool {
        if !self.target_connected {
            return false;
        }
        if parent == self.target {
            return true;
        }
        if self.is_inert_parent(parent) {
            return false;
        }
        with_session_mut(|session| {
            let mut current = Some(parent);
            while let Some(node) = current {
                if node == self.target {
                    return true;
                }
                if let Some(&host) = self.shadow_hosts.get(&node) {
                    current = Some(host);
                    continue;
                }
                current = session.document.node(node).and_then(|node| node.parent());
            }
            false
        })
        .unwrap_or(false)
    }
}
