use super::*;
use crate::with_session_mut;
use html5lib_parser::{Namespace as ParserNamespace, TreeSink};
use zip_dom::NodeId;

impl TreeSink for HtmlStreamSink {
    type Node = NodeId;

    fn root(&self) -> Self::Node {
        with_session_mut(|session| session.document.root()).unwrap_or(self.target)
    }

    fn create_element(&mut self, namespace: ParserNamespace, name: &str) -> Self::Node {
        let node = with_session_mut(|session| {
            session
                .document
                .create_element_in(dom_namespace(namespace), name)
        })
        .unwrap_or(self.target);
        let stored_name = if namespace == ParserNamespace::Html {
            name.to_ascii_lowercase()
        } else {
            name.to_owned()
        };
        if namespace == ParserNamespace::Html && stored_name == "style" {
            self.styles.push(node);
        }
        self.meta.insert(
            node,
            NodeMeta {
                name: stored_name,
                namespace: Some(namespace),
                ..Default::default()
            },
        );
        node
    }

    fn create_text(&mut self, text: &str) -> Self::Node {
        let node =
            with_session_mut(|session| session.document.create_text(text)).unwrap_or(self.target);
        self.meta.insert(
            node,
            NodeMeta {
                text: text.to_owned(),
                ..Default::default()
            },
        );
        node
    }

    fn create_comment(&mut self, text: &str) -> Self::Node {
        with_session_mut(|session| session.document.create_comment(text)).unwrap_or(self.target)
    }

    fn create_doctype(
        &mut self,
        name: &str,
        public_id: Option<&str>,
        system_id: Option<&str>,
    ) -> Self::Node {
        let doctype =
            zip_dom::Doctype::with_ids(name, public_id.map(Into::into), system_id.map(Into::into));
        let node = with_session_mut(|session| session.document.create_doctype(doctype))
            .unwrap_or(self.target);
        self.meta.insert(
            node,
            NodeMeta {
                is_doctype: true,
                ..Default::default()
            },
        );
        node
    }

    fn create_processing_instruction(&mut self, target: &str, data: &str) -> Self::Node {
        with_session_mut(|session| session.document.create_processing_instruction(target, data))
            .unwrap_or(self.target)
    }

    fn create_contents(&mut self) -> Self::Node {
        let node = with_session_mut(|session| session.document.create_template_contents())
            .unwrap_or(self.target);
        self.meta.insert(
            node,
            NodeMeta {
                is_contents: true,
                ..Default::default()
            },
        );
        node
    }

    fn append_child(&mut self, parent: Self::Node, child: Self::Node) -> bool {
        append_child(self, parent, child)
    }

    fn append_text(&mut self, parent: Self::Node, text: &str) -> Option<Self::Node> {
        if self.halted {
            return Some(parent);
        }
        // Text of a blocked/dropped subtree is dropped, but the parser gets a
        // valid handle. Text of a hoisted element goes to its hoisted location.
        self.append_live_text(parent, text);
        Some(parent)
    }

    fn insert_before(
        &mut self,
        parent: Self::Node,
        child: Self::Node,
        reference: Option<Self::Node>,
    ) -> bool {
        insert_before(self, parent, child, reference)
    }

    fn remove_child(&mut self, parent: Self::Node, child: Self::Node) -> bool {
        remove_child(self, parent, child)
    }

    fn set_attribute(
        &mut self,
        node: Self::Node,
        prefix: Option<&str>,
        name: &str,
        value: &str,
    ) -> bool {
        set_attribute(self, node, prefix, name, value)
    }

    fn parent(&self, node: Self::Node) -> Option<Self::Node> {
        with_session_mut(|session| session.document.node(node).and_then(|node| node.parent()))
            .flatten()
    }

    fn children(&self, node: Self::Node) -> Vec<Self::Node> {
        with_session_mut(|session| {
            session
                .document
                .node(node)
                .map(|node| node.children().to_vec())
                .unwrap_or_default()
        })
        .unwrap_or_default()
    }

    fn element_name(&self, node: Self::Node) -> Option<&str> {
        if let Some(meta) = self.meta.get(&node)
            && !meta.name.is_empty()
        {
            return Some(meta.name.as_str());
        }
        None
    }

    fn element_namespace(&self, node: Self::Node) -> Option<ParserNamespace> {
        self.meta_namespace(node)
    }

    fn attribute(&self, node: Self::Node, name: &str) -> Option<&str> {
        let meta = self.meta.get(&node)?;
        meta.attrs
            .iter()
            .find(|(_, attr_name, _)| attr_name.eq_ignore_ascii_case(name))
            .map(|(_, _, value)| value.as_str())
    }

    fn attributes(&self, node: Self::Node) -> Vec<(Option<&str>, &str, &str)> {
        let Some(meta) = self.meta.get(&node) else {
            return Vec::new();
        };
        meta.attrs
            .iter()
            .map(|(prefix, name, value)| (prefix.as_deref(), name.as_str(), value.as_str()))
            .collect()
    }

    fn text(&self, node: Self::Node) -> Option<&str> {
        self.meta.get(&node).map(|meta| meta.text.as_str())
    }

    fn is_doctype(&self, node: Self::Node) -> bool {
        self.meta.get(&node).is_some_and(|meta| meta.is_doctype)
            || with_session_mut(|session| {
                session
                    .document
                    .node(node)
                    .is_some_and(|node| node.data().as_doctype().is_some())
            })
            .unwrap_or(false)
    }

    fn is_contents(&self, node: Self::Node) -> bool {
        self.meta.get(&node).is_some_and(|meta| meta.is_contents)
            || with_session_mut(|session| {
                session
                    .document
                    .node(node)
                    .is_some_and(|node| node.data().is_template_contents())
            })
            .unwrap_or(false)
    }

    fn stream_halted(&self) -> bool {
        if self.halted {
            return true;
        }
        ASYNC_RUN_HANDLE.with(|cell| {
            cell.borrow().is_some_and(|handle| {
                handle == self.handle && ABORT_FLAGS.with(|flags| flags.borrow().contains(&handle))
            })
        })
    }

    fn stream_checkpoint(&self) -> bool {
        ASYNC_RUN_HANDLE.with(|cell| *cell.borrow() == Some(self.handle))
    }

    fn stream_finish_template(&mut self, template: Self::Node) {
        self.finish_template(template);
    }
}
