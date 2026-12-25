//! Builds the probe tree through the parser sink and from XML.

use html5lib_parser::{Namespace, TreeSink};
use zip_dom::{Document, NodeData, NodeId};

use super::{Node, Probe};

impl Probe {
    /// Builds a probe tree from a well-formed XML document, such as an SVG.
    ///
    /// Returns `None` when the source is not well-formed XML. The root
    /// element is marked, so the runner does not mistake the SVG document
    /// element for an inline `<svg>` that needs painting inside an HTML page.
    pub(crate) fn from_xml(source: &str) -> Option<Self> {
        let document = zip_dom::xml::parse_xml(source)?;
        let mut probe = Self::new();
        add_xml_children(&mut probe, &document, document.root(), 0);
        Some(probe)
    }
}

/// Returns the local part of a qualified name, without its prefix.
pub(super) fn local_name(name: &str) -> &str {
    name.rsplit_once(':').map_or(name, |(_, local)| local)
}

/// Copies the children of one XML node into the probe tree.
fn add_xml_children(probe: &mut Probe, document: &Document, node: NodeId, parent: usize) {
    let Some(current) = document.node(node) else {
        return;
    };
    for child in current.children() {
        let Some(child_node) = document.node(*child) else {
            continue;
        };
        let index = match child_node.data() {
            NodeData::Element(element) => probe.push(Node {
                name: Some(element.name().to_owned()),
                attributes: element
                    .attributes()
                    .iter()
                    .map(|attribute| (attribute.name().to_owned(), attribute.value().to_owned()))
                    .collect(),
                parent: Some(parent),
                root_element: node == document.root(),
                ..Node::default()
            }),
            NodeData::Text(text) | NodeData::Cdata(text) => probe.push(Node {
                text: Some(text.clone()),
                parent: Some(parent),
                ..Node::default()
            }),
            _ => probe.push(Node {
                parent: Some(parent),
                ..Node::default()
            }),
        };
        probe.nodes[parent].children.push(index);
        add_xml_children(probe, document, *child, index);
    }
}

impl TreeSink for Probe {
    type Node = usize;

    fn root(&self) -> Self::Node {
        0
    }

    fn create_element(&mut self, _namespace: Namespace, name: &str) -> Self::Node {
        self.push(Node {
            name: Some(name.to_owned()),
            ..Node::default()
        })
    }

    fn create_text(&mut self, text: &str) -> Self::Node {
        self.push(Node {
            text: Some(text.to_owned()),
            ..Node::default()
        })
    }

    fn create_comment(&mut self, _text: &str) -> Self::Node {
        self.push(Node::default())
    }

    fn create_doctype(
        &mut self,
        _name: &str,
        _public_id: Option<&str>,
        _system_id: Option<&str>,
    ) -> Self::Node {
        self.push(Node::default())
    }

    fn create_processing_instruction(&mut self, _target: &str, _data: &str) -> Self::Node {
        self.push(Node::default())
    }

    fn create_contents(&mut self) -> Self::Node {
        self.push(Node::default())
    }

    fn append_child(&mut self, parent: Self::Node, child: Self::Node) -> bool {
        if self.nodes[child].parent.is_some() {
            return false;
        }
        self.nodes[child].parent = Some(parent);
        self.nodes[parent].children.push(child);
        true
    }

    fn append_text(&mut self, parent: Self::Node, text: &str) -> Option<Self::Node> {
        let last = self.nodes[parent].children.last().copied();
        if let Some(last) = last {
            if let Some(existing) = self.nodes[last].text.as_mut() {
                existing.push_str(text);
                return Some(last);
            }
        }
        let child = self.push(Node {
            text: Some(text.to_owned()),
            ..Node::default()
        });
        self.append_child(parent, child).then_some(child)
    }

    fn insert_before(
        &mut self,
        parent: Self::Node,
        child: Self::Node,
        reference: Option<Self::Node>,
    ) -> bool {
        let Some(reference) = reference else {
            return self.append_child(parent, child);
        };
        let Some(position) = self.nodes[parent]
            .children
            .iter()
            .position(|candidate| *candidate == reference)
        else {
            return false;
        };
        self.nodes[child].parent = Some(parent);
        self.nodes[parent].children.insert(position, child);
        true
    }

    fn remove_child(&mut self, parent: Self::Node, child: Self::Node) -> bool {
        let Some(position) = self.nodes[parent]
            .children
            .iter()
            .position(|candidate| *candidate == child)
        else {
            return false;
        };
        self.nodes[parent].children.remove(position);
        self.nodes[child].parent = None;
        true
    }

    fn set_attribute(
        &mut self,
        node: Self::Node,
        _prefix: Option<&str>,
        name: &str,
        value: &str,
    ) -> bool {
        let attributes = &mut self.nodes[node].attributes;
        match attributes.iter_mut().find(|attribute| attribute.0 == name) {
            Some(attribute) => attribute.1 = value.to_owned(),
            None => attributes.push((name.to_owned(), value.to_owned())),
        }
        true
    }

    fn parent(&self, node: Self::Node) -> Option<Self::Node> {
        self.nodes[node].parent
    }

    fn children(&self, node: Self::Node) -> Vec<Self::Node> {
        self.nodes[node].children.clone()
    }

    fn element_name(&self, node: Self::Node) -> Option<&str> {
        self.nodes[node].name.as_deref()
    }

    fn element_namespace(&self, _node: Self::Node) -> Option<Namespace> {
        None
    }

    fn attribute(&self, node: Self::Node, name: &str) -> Option<&str> {
        self.nodes[node]
            .attributes
            .iter()
            .find(|attribute| attribute.0.eq_ignore_ascii_case(name))
            .map(|attribute| attribute.1.as_str())
    }

    fn attributes(&self, node: Self::Node) -> Vec<(Option<&str>, &str, &str)> {
        self.nodes[node]
            .attributes
            .iter()
            .map(|attribute| (None, attribute.0.as_str(), attribute.1.as_str()))
            .collect()
    }

    fn text(&self, node: Self::Node) -> Option<&str> {
        self.nodes[node].text.as_deref()
    }

    fn is_doctype(&self, _node: Self::Node) -> bool {
        false
    }

    fn is_contents(&self, _node: Self::Node) -> bool {
        false
    }
}
