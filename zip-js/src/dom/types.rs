use zip_dom::{Document, DomError, Namespace, NodeData, NodeId};

/// The kind of one DOM node, as the script bindings see it.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum NodeKind {
    Document,
    Doctype,
    Element,
    Text,
    Cdata,
    Comment,
    ProcessingInstruction,
    TemplateContents,
}

impl NodeKind {
    /// Returns the DOM `nodeType` number.
    pub(crate) fn number(self) -> i32 {
        match self {
            Self::Document => 9,
            Self::Doctype => 10,
            Self::Element => 1,
            Self::Text => 3,
            Self::Cdata => 4,
            Self::Comment => 8,
            Self::ProcessingInstruction => 7,
            Self::TemplateContents => 11,
        }
    }

    /// Returns the name of this kind in the wrapper prototype table.
    pub(crate) fn prototype_name(self) -> &'static str {
        match self {
            Self::Element => "element",
            Self::Text => "text",
            Self::Cdata => "cdata",
            Self::Comment => "comment",
            Self::TemplateContents => "fragment",
            Self::ProcessingInstruction => "processingInstruction",
            _ => "node",
        }
    }
}

/// Returns the kind of `node`, or `None` when the identifier is unknown.
pub(crate) fn kind(document: &Document, node: NodeId) -> Option<NodeKind> {
    let data = document.node(node)?.data();
    Some(match data {
        NodeData::Document => NodeKind::Document,
        NodeData::Doctype(_) => NodeKind::Doctype,
        NodeData::Element(_) => NodeKind::Element,
        NodeData::Text(_) => NodeKind::Text,
        NodeData::Cdata(_) => NodeKind::Cdata,
        NodeData::Comment(_) => NodeKind::Comment,
        NodeData::ProcessingInstruction(_) => NodeKind::ProcessingInstruction,
        NodeData::TemplateContents => NodeKind::TemplateContents,
    })
}

/// Returns the `nodeName` of an element, with the case rule of its document.
///
/// An element of the HTML namespace reports its name in upper case only when
/// its document is an HTML document. A detached element made by an XML
/// document keeps the case of the source, as `createElementNS` wrote it, so
/// `owner_is_html` carries the kind of the document its wrapper recorded.
pub(crate) fn element_node_name(
    document: &Document,
    node: NodeId,
    owner_is_html: Option<bool>,
) -> String {
    let Some(element) = document
        .node(node)
        .and_then(|node| node.data().as_element())
    else {
        return String::new();
    };
    let name = element.qualified_name();
    if element.namespace_uri() != Namespace::Html.uri() {
        return name;
    }
    let html = document
        .document_of(node)
        .map(|root| document.is_html_document(root))
        .or(owner_is_html)
        .unwrap_or(true);
    if html {
        name.to_ascii_uppercase()
    } else {
        name
    }
}

/// Returns the DOM `nodeName` of `node`.
pub(crate) fn node_name(document: &Document, node: NodeId) -> String {
    let Some(data) = document.node(node).map(|node| node.data()) else {
        return String::new();
    };
    match data {
        NodeData::Document => "#document".to_owned(),
        NodeData::Doctype(doctype) => doctype.name().to_owned(),
        NodeData::Element(element) => {
            let name = element.qualified_name();
            if element.namespace_uri() == Namespace::Html.uri() {
                name.to_ascii_uppercase()
            } else {
                name.to_owned()
            }
        }
        NodeData::Text(_) => "#text".to_owned(),
        NodeData::Cdata(_) => "#cdata-section".to_owned(),
        NodeData::Comment(_) => "#comment".to_owned(),
        NodeData::ProcessingInstruction(instruction) => instruction.target().to_owned(),
        NodeData::TemplateContents => "#document-fragment".to_owned(),
    }
}

/// Returns the `data` of a text, comment or processing instruction node.
pub(crate) fn character_data(document: &Document, node: NodeId) -> Option<&str> {
    let data = document.node(node)?.data();
    data.as_text()
        .or_else(|| data.as_cdata())
        .or_else(|| data.as_comment())
        .or_else(|| {
            data.as_processing_instruction()
                .map(|instruction| instruction.data())
        })
}

/// Replaces the data of a character node.
pub(crate) fn set_character_data(
    document: &mut Document,
    node: NodeId,
    text: &str,
) -> Result<(), DomError> {
    document.set_character_data(node, text)
}

/// Returns the attribute name to store for `name` on `node`.
///
/// The DOM standard lowercases the name of an attribute set on an element in
/// the HTML namespace. A namespaced attribute keeps its case.
pub(crate) fn attribute_name(document: &Document, node: NodeId, name: &str) -> String {
    let html = document
        .node(node)
        .and_then(|node| node.data().as_element())
        .is_some_and(|element| element.namespace_uri() == Namespace::Html.uri());
    if html {
        name.to_ascii_lowercase()
    } else {
        name.to_owned()
    }
}

/// Returns the parent of `node`, when it is an element.
pub(crate) fn parent_element(document: &Document, node: NodeId) -> Option<NodeId> {
    let parent = document.node(node)?.parent()?;
    match kind(document, parent) {
        Some(NodeKind::Element) => Some(parent),
        _ => None,
    }
}

/// Returns the previous or next sibling of `node`.
pub(crate) fn sibling(document: &Document, node: NodeId, next: bool) -> Option<NodeId> {
    if next {
        document.next_sibling(node)
    } else {
        document.previous_sibling(node)
    }
}

/// Returns the doctype child of the document, when it has one.
pub(crate) fn doctype(document: &Document) -> Option<NodeId> {
    document
        .node(document.root())?
        .children()
        .iter()
        .copied()
        .find(|child| matches!(kind(document, *child), Some(NodeKind::Doctype)))
}

/// Returns the root element of the document, when it has one.
pub(crate) fn document_element(document: &Document) -> Option<NodeId> {
    document
        .node(document.root())?
        .children()
        .iter()
        .copied()
        .find(|child| matches!(kind(document, *child), Some(NodeKind::Element)))
}

/// Creates an empty document fragment.
pub(crate) fn create_fragment(document: &mut Document) -> NodeId {
    document.create_template_contents()
}

/// Creates a processing instruction.
pub(crate) fn create_processing_instruction(
    document: &mut Document,
    target: &str,
    data: &str,
) -> NodeId {
    document.create_processing_instruction(target, data)
}
