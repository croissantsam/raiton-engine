use html5lib_parser::{Namespace as ParserNamespace, TreeSink};
use std::collections::HashMap;
use zip_dom::{Document, Namespace, NodeData, NodeId};

/// The element and attribute rules that filter one parsed fragment.
pub(crate) struct FragmentSanitizer {
    pub(crate) safe: bool,
    pub(crate) allowed: Option<Vec<String>>,
    pub(crate) removed: Vec<String>,
    pub(crate) replaced: Vec<String>,
    pub(crate) allowed_attributes: Option<Vec<String>>,
    pub(crate) removed_attributes: Vec<String>,
    pub(crate) allowed_processing_instructions: Option<Vec<String>>,
    pub(crate) removed_processing_instructions: Vec<String>,
    pub(crate) allow_comments: bool,
    pub(crate) allow_declarative_shadow: bool,
}

impl FragmentSanitizer {
    pub(crate) fn none() -> Self {
        Self {
            safe: false,
            allowed: None,
            removed: Vec::new(),
            replaced: Vec::new(),
            allowed_attributes: None,
            removed_attributes: Vec::new(),
            allowed_processing_instructions: None,
            removed_processing_instructions: Vec::new(),
            allow_comments: true,
            allow_declarative_shadow: false,
        }
    }

    pub(crate) fn active(&self) -> bool {
        self.safe
            || self.allowed.is_some()
            || !self.removed.is_empty()
            || !self.replaced.is_empty()
            || self.allowed_attributes.is_some()
            || !self.removed_attributes.is_empty()
            || self.allowed_processing_instructions.is_some()
            || !self.removed_processing_instructions.is_empty()
            || !self.allow_comments
    }
}

/// A fragment document that records the scripts the input left open.
pub(crate) struct FragmentSink {
    pub(crate) document: Document,
    pub(crate) unclosed: Vec<NodeId>,
    pub(crate) patch_index: crate::template_for::PatchIndex,
    pub(crate) template_namespaces: HashMap<NodeId, ParserNamespace>,
}

pub(crate) fn parser_namespace(namespace: ParserNamespace) -> Namespace {
    match namespace {
        ParserNamespace::Html => Namespace::Html,
        ParserNamespace::Svg => Namespace::Svg,
        ParserNamespace::MathMl => Namespace::MathMl,
    }
}

pub(crate) fn sink_namespace(namespace: Namespace) -> ParserNamespace {
    match namespace {
        Namespace::Html => ParserNamespace::Html,
        Namespace::Svg => ParserNamespace::Svg,
        Namespace::MathMl => ParserNamespace::MathMl,
    }
}

impl TreeSink for FragmentSink {
    type Node = NodeId;

    fn root(&self) -> Self::Node {
        self.document.root()
    }

    fn create_element(&mut self, namespace: ParserNamespace, name: &str) -> Self::Node {
        self.document
            .create_element_in(parser_namespace(namespace), name)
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

    fn create_processing_instruction(&mut self, target: &str, data: &str) -> Self::Node {
        self.document.create_processing_instruction(target, data)
    }

    fn create_contents(&mut self) -> Self::Node {
        self.document.create_template_contents()
    }

    fn append_child(&mut self, parent: Self::Node, child: Self::Node) -> bool {
        if self
            .document
            .node(child)
            .is_some_and(|node| matches!(node.data(), NodeData::ProcessingInstruction(_)))
        {
            self.patch_index.clear();
        }
        self.document.append_child(parent, child).is_ok()
    }

    fn append_text(&mut self, parent: Self::Node, text: &str) -> Option<Self::Node> {
        self.document.append_text(parent, text).ok()
    }

    fn insert_before(
        &mut self,
        parent: Self::Node,
        child: Self::Node,
        reference: Option<Self::Node>,
    ) -> bool {
        if self
            .document
            .node(child)
            .is_some_and(|node| matches!(node.data(), NodeData::ProcessingInstruction(_)))
        {
            self.patch_index.clear();
        }
        self.document
            .insert_before(parent, child, reference)
            .is_ok()
    }

    fn remove_child(&mut self, parent: Self::Node, child: Self::Node) -> bool {
        self.document.remove_child(parent, child).is_ok()
    }

    fn template_content_namespace(&mut self, template: Self::Node) -> ParserNamespace {
        let namespace = crate::template_for::template_content_namespace(
            &self.document,
            template,
            &mut self.patch_index,
            false,
        );
        sink_namespace(namespace)
    }

    fn set_template_namespace(&mut self, contents: Self::Node, namespace: ParserNamespace) {
        self.template_namespaces.insert(contents, namespace);
    }

    fn template_namespace(&self, contents: Self::Node) -> Option<ParserNamespace> {
        self.template_namespaces.get(&contents).copied()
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

    fn element_namespace(&self, node: Self::Node) -> Option<ParserNamespace> {
        self.document.element_namespace(node).map(sink_namespace)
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

    fn script_unclosed(&mut self, script: Self::Node) {
        self.unclosed.push(script);
    }
}
