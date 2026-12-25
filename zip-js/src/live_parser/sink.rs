use super::helpers::in_template_contents_in;
use super::writes::{PendingMutation, TemplatePatch};
use html5lib_parser::Namespace as SinkNamespace;
use zip_dom::{Document, Namespace, NodeId};

mod tree;

/// The HTML tree sink that records parser writes and notes script elements.
pub(super) struct LiveHtmlSink {
    pub(super) document: Document,
    pub(super) pending: Vec<PendingMutation>,
    pub(super) record: bool,
    pub(super) last_script: Option<NodeId>,
    pub(super) has_declarative_shadow: bool,
    pub(super) patch_index: crate::template_for::PatchIndex,
    pub(super) template_namespaces: std::collections::HashMap<NodeId, Namespace>,
    pub(super) patched_scripts: std::collections::VecDeque<NodeId>,
    pub(super) patched_elements: Vec<NodeId>,
    /// Elements the parser created, to upgrade and connect before the next
    /// script runs.
    pub(super) pending_elements: Vec<NodeId>,
    pub(super) dsd_winners: std::collections::HashSet<NodeId>,
    pub(super) dsd_hosts: std::collections::HashSet<NodeId>,
    pub(super) redirects: std::collections::HashMap<NodeId, (NodeId, Option<NodeId>)>,
    pub(super) pending_patches: std::collections::HashMap<NodeId, TemplatePatch>,
    pub(super) template_patches: std::collections::HashMap<NodeId, TemplatePatch>,
    pub(super) pending_template: Option<NodeId>,
    pub(super) pending_removals: Vec<NodeId>,
    pub(super) pending_metas: Vec<NodeId>,
    pub(super) pending_nonces: Vec<NodeId>,
    pub(super) parser_forms: Vec<(NodeId, NodeId)>,
    pub(super) synced_forms: usize,
}

impl LiveHtmlSink {
    pub(super) fn new() -> Self {
        Self {
            document: Document::new(),
            pending: Vec::new(),
            record: false,
            last_script: None,
            has_declarative_shadow: false,
            patch_index: crate::template_for::PatchIndex::new(),
            template_namespaces: std::collections::HashMap::new(),
            patched_scripts: std::collections::VecDeque::new(),
            patched_elements: Vec::new(),
            pending_elements: Vec::new(),
            dsd_winners: std::collections::HashSet::new(),
            dsd_hosts: std::collections::HashSet::new(),
            redirects: std::collections::HashMap::new(),
            pending_patches: std::collections::HashMap::new(),
            template_patches: std::collections::HashMap::new(),
            pending_template: None,
            pending_removals: Vec::new(),
            pending_metas: Vec::new(),
            pending_nonces: Vec::new(),
            parser_forms: Vec::new(),
            synced_forms: 0,
        }
    }

    /// Maps an insertion into a redirected template contents node to its target.
    fn redirect_location(
        &self,
        parent: NodeId,
        reference: Option<NodeId>,
    ) -> (NodeId, Option<NodeId>, bool) {
        let Some(&(target, redirect_reference)) = self.redirects.get(&parent) else {
            return (parent, reference, false);
        };
        let valid = |node: NodeId| {
            self.document
                .node(node)
                .and_then(|node| node.parent())
                .is_some_and(|parent| parent == target)
        };
        let reference = reference
            .filter(|reference| valid(*reference))
            .or_else(|| redirect_reference.filter(|reference| valid(*reference)));
        (target, reference, true)
    }

    /// Notes an element inserted by a template patch for custom element upgrade.
    fn note_patched(&mut self, node: NodeId) {
        if self
            .document
            .node(node)
            .is_some_and(|node| node.data().as_element().is_some())
            && !in_template_contents_in(&self.document, node)
        {
            self.patched_elements.push(node);
        }
    }

    /// Removes `child` from `parent` and records the write for observers.
    fn remove_recorded(&mut self, parent: NodeId, child: NodeId) {
        let children = self
            .document
            .node(parent)
            .map(|node| node.children().to_vec())
            .unwrap_or_default();
        let index = children.iter().position(|item| *item == child);
        let previous = index
            .and_then(|index| index.checked_sub(1))
            .and_then(|index| children.get(index).copied());
        let next = index.and_then(|index| children.get(index + 1).copied());
        if self.document.remove_child(parent, child).is_ok() && self.record {
            self.pending.push(PendingMutation {
                parent,
                added: None,
                removed: Some(child),
                previous,
                next,
            });
        }
    }

    /// Notes a `<template shadowrootmode>` that must become a shadow root
    /// before the next script runs.
    fn note_declarative_shadow(&mut self, parent: NodeId, node: NodeId) {
        let is_declarative = self
            .document
            .node(node)
            .and_then(|node| node.data().as_element())
            .is_some_and(|element| {
                element.namespace() == Namespace::Html
                    && element.name() == "template"
                    && element.attributes().iter().any(|attribute| {
                        attribute.name() == "shadowrootmode"
                            && matches!(attribute.value(), "open" | "closed")
                    })
            });
        if is_declarative {
            self.has_declarative_shadow = true;
            let host = self
                .document
                .node(parent)
                .and_then(|node| node.data().as_element())
                .is_some_and(|element| {
                    element.namespace() == Namespace::Html
                        && (matches!(
                            element.name(),
                            "article"
                                | "aside"
                                | "blockquote"
                                | "body"
                                | "div"
                                | "footer"
                                | "h1"
                                | "h2"
                                | "h3"
                                | "h4"
                                | "h5"
                                | "h6"
                                | "header"
                                | "main"
                                | "nav"
                                | "p"
                                | "section"
                                | "span"
                        ) || element.name().contains('-'))
                });
            if host && !self.dsd_hosts.contains(&parent) {
                self.dsd_hosts.insert(parent);
                self.dsd_winners.insert(node);
            }
        }
    }

    /// Records an insertion of `child` into `parent`.
    fn note_added(
        &mut self,
        parent: NodeId,
        child: NodeId,
        previous: Option<NodeId>,
        next: Option<NodeId>,
    ) {
        if !self.record {
            return;
        }
        self.pending.push(PendingMutation {
            parent,
            added: Some(child),
            removed: None,
            previous,
            next,
        });
    }

    /// Queues a `meta` element the parser connected, so the referrer policy
    /// of the document is set before the next script runs.
    fn note_meta(&mut self, child: NodeId) {
        if self
            .document
            .node(child)
            .and_then(|node| node.data().as_element())
            .is_some_and(|element| {
                matches!(element.name(), "meta" | "style" | "link" | "img" | "use")
                    || (element.name() == "image" && element.namespace() == Namespace::Svg)
            })
        {
            self.pending_metas.push(child);
        }
    }

    /// Returns the last child of `parent`.
    fn last_child(&self, parent: NodeId) -> Option<NodeId> {
        self.document
            .node(parent)
            .and_then(|node| node.children().last().copied())
    }
}

/// Reports whether a node is or contains an HTML `iframe`.
fn contains_frame(document: &Document, node: NodeId) -> bool {
    let Some(current) = document.node(node) else {
        return false;
    };
    if current
        .data()
        .as_element()
        .is_some_and(|element| element.namespace() == Namespace::Html && element.name() == "iframe")
    {
        return true;
    }
    current
        .children()
        .iter()
        .any(|&child| contains_frame(document, child))
}

/// Converts a parser namespace to the namespace of the DOM.
fn dom_namespace(namespace: SinkNamespace) -> Namespace {
    match namespace {
        SinkNamespace::Html => Namespace::Html,
        SinkNamespace::Svg => Namespace::Svg,
        SinkNamespace::MathMl => Namespace::MathMl,
    }
}

/// Converts a DOM namespace to the namespace of the parser.
fn parser_namespace(namespace: Namespace) -> SinkNamespace {
    match namespace {
        Namespace::Html => SinkNamespace::Html,
        Namespace::Svg => SinkNamespace::Svg,
        Namespace::MathMl => SinkNamespace::MathMl,
    }
}
