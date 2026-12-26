use super::super::helpers::in_template_contents_in;
use super::super::writes::{PendingMutation, TemplatePatch};
use super::{LiveHtmlSink, contains_frame, dom_namespace, parser_namespace};
use html5lib_parser::{Namespace as SinkNamespace, TreeSink};
use zip_dom::{Namespace, NodeData, NodeId};

mod insert;

impl TreeSink for LiveHtmlSink {
    type Node = NodeId;

    fn root(&self) -> Self::Node {
        self.document.root()
    }

    fn create_element(&mut self, namespace: SinkNamespace, name: &str) -> Self::Node {
        let namespace = dom_namespace(namespace);
        let node = self.document.create_element_in(namespace, name);
        self.pending_elements.push(node);
        if namespace == Namespace::Html && name.eq_ignore_ascii_case("select") {
            super::super::select_parser_opened(node);
        }
        if matches!(namespace, Namespace::Html | Namespace::Svg)
            && name.eq_ignore_ascii_case("script")
        {
            self.last_script = Some(node);
        }
        node
    }

    fn select_closed(&mut self, select: Self::Node) {
        super::super::select_parser_closed(select);
    }

    fn associate_form_control(&mut self, control: Self::Node, form: Self::Node) {
        self.parser_forms.push((control, form));
    }

    fn create_text(&mut self, text: &str) -> Self::Node {
        self.document.create_text(text)
    }

    fn create_comment(&mut self, text: &str) -> Self::Node {
        self.document.create_comment(text)
    }

    fn create_doctype(
        &mut self,
        name: &str,
        public_id: Option<&str>,
        system_id: Option<&str>,
    ) -> Self::Node {
        let doctype =
            zip_dom::Doctype::with_ids(name, public_id.map(Into::into), system_id.map(Into::into));
        self.document.create_doctype(doctype)
    }

    fn set_quirks(&mut self, quirks: bool) {
        self.document.set_quirks_mode(quirks);
    }

    fn create_processing_instruction(&mut self, target: &str, data: &str) -> Self::Node {
        self.document.create_processing_instruction(target, data)
    }

    fn create_contents(&mut self) -> Self::Node {
        let contents = self.document.create_template_contents();
        if let Some(template) = self.pending_template.take()
            && let Some(patch) = self.pending_patches.remove(&template)
        {
            self.redirects
                .insert(contents, (patch.target, patch.reference));
            self.template_patches.insert(
                template,
                TemplatePatch {
                    contents: Some(contents),
                    ..patch
                },
            );
        }
        contents
    }

    fn template_content_namespace(&mut self, template: Self::Node) -> SinkNamespace {
        let namespace = crate::template_for::template_content_namespace(
            &self.document,
            template,
            &mut self.patch_index,
            true,
        );
        if let Some(patch) = crate::template_for::prepare_stream_patch(
            &self.document,
            template,
            &mut self.patch_index,
            true,
        ) {
            let deferred = patch
                .interior
                .iter()
                .any(|&node| contains_frame(&self.document, node));
            if deferred {
                self.pending_removals.extend(patch.interior);
            } else {
                for child in patch.interior {
                    let parent = patch.target;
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
            }
            self.pending_patches.insert(
                template,
                TemplatePatch {
                    target: patch.target,
                    start: patch.start,
                    end: patch.end,
                    reference: patch.reference,
                    contents: None,
                },
            );
            self.pending_template = Some(template);
        }
        parser_namespace(namespace)
    }

    fn set_template_namespace(&mut self, contents: Self::Node, namespace: SinkNamespace) {
        self.template_namespaces
            .insert(contents, dom_namespace(namespace));
    }

    fn template_namespace(&self, contents: Self::Node) -> Option<SinkNamespace> {
        self.template_namespaces
            .get(&contents)
            .copied()
            .map(parser_namespace)
    }

    fn append_child(&mut self, parent: Self::Node, child: Self::Node) -> bool {
        insert::append_child(self, parent, child)
    }

    fn append_text(&mut self, parent: Self::Node, text: &str) -> Option<Self::Node> {
        insert::append_text(self, parent, text)
    }

    fn insert_before(
        &mut self,
        parent: Self::Node,
        child: Self::Node,
        reference: Option<Self::Node>,
    ) -> bool {
        insert::insert_before(self, parent, child, reference)
    }

    fn remove_child(&mut self, parent: Self::Node, child: Self::Node) -> bool {
        let siblings = self.document.node(parent).and_then(|node| {
            let children = node.children();
            let index = children.iter().position(|item| *item == child)?;
            Some((
                index
                    .checked_sub(1)
                    .and_then(|index| children.get(index).copied()),
                children.get(index + 1).copied(),
            ))
        });
        if self.document.remove_child(parent, child).is_err() {
            return false;
        }
        if self.record {
            let (previous, next) = siblings.unwrap_or((None, None));
            self.pending.push(PendingMutation {
                parent,
                added: None,
                removed: Some(child),
                previous,
                next,
            });
        }
        true
    }

    fn set_attribute(
        &mut self,
        node: Self::Node,
        prefix: Option<&str>,
        name: &str,
        value: &str,
    ) -> bool {
        let result = match prefix {
            Some(prefix) => self
                .document
                .set_attribute_with_prefix(node, prefix, name, value),
            None => self
                .document
                .set_attribute_preserving_case(node, name, value),
        };
        if result.is_ok()
            && name.eq_ignore_ascii_case("style")
            && self
                .document
                .node(node)
                .is_some_and(|node| node.as_element().is_some())
            && !self.pending_metas.contains(&node)
        {
            self.pending_metas.push(node);
        }
        if result.is_ok()
            && name.eq_ignore_ascii_case("nonce")
            && self
                .document
                .node(node)
                .is_some_and(|node| node.as_element().is_some())
            && !self.pending_nonces.contains(&node)
        {
            self.pending_nonces.push(node);
        }
        result.is_ok()
    }

    fn parent(&self, node: Self::Node) -> Option<Self::Node> {
        self.document.node(node).and_then(|node| node.parent())
    }

    fn children(&self, node: Self::Node) -> Vec<Self::Node> {
        self.document
            .node(node)
            .map(|node| node.children().to_vec())
            .unwrap_or_default()
    }

    fn element_name(&self, node: Self::Node) -> Option<&str> {
        self.document.element_name(node)
    }

    fn element_namespace(&self, node: Self::Node) -> Option<SinkNamespace> {
        self.document.element_namespace(node).map(parser_namespace)
    }

    fn attribute(&self, node: Self::Node, name: &str) -> Option<&str> {
        self.document.attribute(node, name)
    }

    fn attributes(&self, node: Self::Node) -> Vec<(Option<&str>, &str, &str)> {
        let Some(element) = self.document.node(node).and_then(|node| node.as_element()) else {
            return Vec::new();
        };
        element
            .attributes()
            .iter()
            .map(|attribute| (attribute.prefix(), attribute.name(), attribute.value()))
            .collect()
    }

    fn text(&self, node: Self::Node) -> Option<&str> {
        match self.document.node(node)?.data() {
            NodeData::Text(text) => Some(text),
            _ => None,
        }
    }

    fn is_doctype(&self, node: Self::Node) -> bool {
        self.document
            .node(node)
            .is_some_and(|node| node.data().as_doctype().is_some())
    }

    fn is_contents(&self, node: Self::Node) -> bool {
        self.document
            .node(node)
            .is_some_and(|node| node.data().is_template_contents())
    }

    fn stream_finish_template(&mut self, template: Self::Node) {
        if let Some(patch) = self
            .template_patches
            .remove(&template)
            .or_else(|| self.pending_patches.remove(&template))
        {
            if let Some(contents) = patch.contents {
                self.redirects.remove(&contents);
            }
            if let Some(parent) = self
                .document
                .node(patch.start)
                .and_then(|node| node.parent())
            {
                self.remove_recorded(parent, patch.start);
            }
            if let Some(end) = patch.end
                && end != patch.start
                && let Some(parent) = self.document.node(end).and_then(|node| node.parent())
            {
                self.remove_recorded(parent, end);
            }
            if let Some(parent) = self.document.node(template).and_then(|node| node.parent()) {
                self.remove_recorded(parent, template);
            }
            return;
        }
        self.patched_elements.push(template);
        if self.dsd_winners.contains(&template) {
            return;
        }
        let outcome = crate::template_for::patch_template(
            &mut self.document,
            template,
            &mut self.patch_index,
            crate::template_for::PatchOptions {
                redirect_body: true,
                shadowrootmode_wins: false,
                fragment_target_refuses: false,
            },
        );
        let Some(outcome) = outcome else {
            return;
        };
        for event in outcome.events {
            if let Some(added) = event.added
                && !in_template_contents_in(&self.document, added)
            {
                self.patched_elements.push(added);
            }
            if self.record {
                self.pending.push(PendingMutation {
                    parent: event.parent,
                    added: event.added,
                    removed: event.removed,
                    previous: event.previous,
                    next: event.next,
                });
            }
        }
        for node in outcome.scripts {
            let inside = in_template_contents_in(&self.document, node);
            if !inside {
                self.patched_scripts.push_back(node);
            }
        }
    }
}
