//! Element facts for a `zip-dom` document.

use zip_css::ElementFacts;
use zip_dom::{Document, NodeData, NodeId};

/// The namespace URI of an element in an HTML document.
const XHTML_NAMESPACE: &str = "http://www.w3.org/1999/xhtml";

/// Reads the facts that selector matching needs from a document.
pub(crate) struct DomFacts<'a> {
    document: &'a Document,
    /// The element the URL fragment of the document names, for `:target`.
    target: Option<NodeId>,
    /// Whether the tree rooted at the anchor is an HTML document.
    html: bool,
    /// The shadow root and its host when a query starts in a shadow tree.
    shadow: Option<(NodeId, NodeId)>,
}

impl<'a> DomFacts<'a> {
    /// Creates a view of one document.
    pub(crate) fn new(document: &'a Document) -> Self {
        Self {
            document,
            target: None,
            html: is_html_tree(document, document.root()),
            shadow: None,
        }
    }

    /// Creates a view of one document, with the owner document of a detached
    /// node when the caller knows it.
    pub(crate) fn with_target_and_shadow_owner(
        document: &'a Document,
        target: Option<NodeId>,
        anchor: NodeId,
        shadow: Option<(NodeId, NodeId)>,
        owner: Option<NodeId>,
    ) -> Self {
        Self {
            document,
            target,
            html: is_html_tree(document, owner.unwrap_or(anchor)),
            shadow,
        }
    }

    /// Returns the value of one attribute of `node`, in no namespace.
    ///
    /// The text borrows the document, so it lives as long as the computed
    /// style that may hold it. This is what an `attr()` declaration reads.
    pub(crate) fn attribute_value(&self, node: NodeId, local_name: &str) -> Option<&'a str> {
        let ignore_case = self.ignores_case(node);
        self.document
            .node(node)?
            .data()
            .as_element()?
            .attributes()
            .iter()
            .find(|attribute| {
                attribute.namespace().is_none()
                    && name_matches(attribute.name(), local_name, ignore_case)
            })
            .map(|attribute| attribute.value())
    }

    /// Returns true when the names of `node` compare ignoring ASCII case.
    ///
    /// Only an element in the HTML namespace does, as Selectors Level 4 says.
    /// An `svg` element in an HTML document keeps `viewBox` and `viewbox`
    /// apart. An empty URI is the HTML namespace too: `createElement` gives one
    /// to the elements it makes.
    fn ignores_case(&self, node: NodeId) -> bool {
        match self.namespace_uri(node) {
            Some(uri) if uri == XHTML_NAMESPACE => true,
            Some(uri) if !uri.is_empty() => false,
            _ => self.html,
        }
    }

    /// Finds an attribute of `node` by namespace and local name.
    fn find_attribute(
        &self,
        node: NodeId,
        namespace: Option<&str>,
        local_name: &str,
    ) -> Option<&str> {
        let ignore_case = self.ignores_case(node);
        self.document
            .node(node)?
            .data()
            .as_element()?
            .attributes()
            .iter()
            .find(|attribute| {
                let same_namespace = match namespace {
                    Some(uri) => attribute.namespace() == Some(uri),
                    None => attribute.namespace().is_none(),
                };
                same_namespace && name_matches(attribute.name(), local_name, ignore_case)
            })
            .map(|attribute| attribute.value())
    }
}

/// Returns true when the first strong character in the descendants of `node`
/// is right-to-left, for `dir=auto`.
fn auto_rtl(document: &Document, node: NodeId) -> bool {
    let Some(current) = document.node(node) else {
        return false;
    };
    for child in current.children() {
        let Some(child_node) = document.node(*child) else {
            continue;
        };
        if let Some(text) = child_node
            .data()
            .as_text()
            .or_else(|| child_node.data().as_cdata())
        {
            for character in text.chars() {
                if character == '\u{200F}' || is_rtl_rune(character) {
                    return true;
                }
                if character == '\u{200E}' || (character.is_alphabetic() && !is_rtl_rune(character))
                {
                    return false;
                }
            }
            continue;
        }
        let Some(element) = child_node.as_element() else {
            continue;
        };
        let name = element.name();
        if name.eq_ignore_ascii_case("script")
            || name.eq_ignore_ascii_case("style")
            || name.eq_ignore_ascii_case("template")
        {
            continue;
        }
        if element.attribute("dir").is_some() {
            continue;
        }
        if auto_rtl(document, *child) {
            return true;
        }
    }
    false
}

fn is_rtl_rune(character: char) -> bool {
    matches!(
        character as u32,
        0x0590..=0x08FF
            | 0xFB1D..=0xFDFF
            | 0xFE70..=0xFEFF
            | 0x10800..=0x10FFF
            | 0x1E800..=0x1EFFF
    )
}

/// Returns true when the tree that holds `node` is an HTML document.
///
/// A detached node keeps the document kind of the document that made it, so
/// the fallback reads the document root when no document root owns `node`.
fn is_html_tree(document: &Document, node: NodeId) -> bool {
    let root = document
        .root_of(node)
        .filter(|root| document.is_document_root(*root))
        .unwrap_or_else(|| document.root());
    document.is_html_document(root)
}

/// Compares two names, ignoring ASCII case when the element asks for it.
fn name_matches(actual: &str, expected: &str, ignore_case: bool) -> bool {
    if ignore_case {
        actual.eq_ignore_ascii_case(expected)
    } else {
        actual == expected
    }
}

impl ElementFacts for DomFacts<'_> {
    type Node = NodeId;

    fn is_target(&self, node: Self::Node) -> bool {
        self.target == Some(node)
    }

    fn local_name(&self, node: Self::Node) -> Option<&str> {
        self.document.element_name(node)
    }

    fn namespace_uri(&self, node: Self::Node) -> Option<&str> {
        self.document
            .node(node)?
            .data()
            .as_element()
            .map(|element| element.namespace_uri())
    }

    fn is_html_element(&self, node: Self::Node) -> bool {
        self.ignores_case(node)
    }

    fn html_attribute_values_ignore_case(&self, node: Self::Node) -> bool {
        self.html && self.namespace_uri(node) == Some(XHTML_NAMESPACE)
    }

    fn attribute_in(
        &self,
        node: Self::Node,
        namespace: Option<&str>,
        local_name: &str,
    ) -> Option<&str> {
        self.find_attribute(node, namespace, local_name)
    }

    fn attribute_any_namespace(&self, node: Self::Node, local_name: &str) -> Option<&str> {
        let ignore_case = self.ignores_case(node);
        self.document
            .node(node)?
            .data()
            .as_element()?
            .attributes()
            .iter()
            .find(|attribute| name_matches(attribute.name(), local_name, ignore_case))
            .map(|attribute| attribute.value())
    }

    fn first_child(&self, node: Self::Node) -> Option<Self::Node> {
        self.document
            .node(node)?
            .children()
            .iter()
            .copied()
            .find(|child| self.document.element_name(*child).is_some())
    }

    fn is_document_element(&self, node: Self::Node) -> bool {
        let Some(parent) = self.document.node(node).and_then(|node| node.parent()) else {
            return false;
        };
        self.document.is_document_root(parent)
    }

    fn id(&self, node: Self::Node) -> Option<&str> {
        self.find_attribute(node, None, "id")
    }

    fn attribute(&self, node: Self::Node, name: &str) -> Option<&str> {
        self.find_attribute(node, None, name)
    }

    fn parent(&self, node: Self::Node) -> Option<Self::Node> {
        let parent = self.document.node(node)?.parent()?;
        if let Some((root, host)) = self.shadow
            && parent == root
            && self.document.element_name(host).is_some()
        {
            return Some(host);
        }
        self.document.element_name(parent).map(|_| parent)
    }

    fn is_shadow_host(&self, node: Self::Node) -> bool {
        self.shadow.is_some_and(|(_, host)| host == node)
    }

    fn previous_sibling(&self, node: Self::Node) -> Option<Self::Node> {
        let parent = self.document.node(node)?.parent()?;
        let children = self.document.node(parent)?.children();
        let position = children.iter().position(|child| *child == node)?;
        children[..position]
            .iter()
            .rev()
            .copied()
            .find(|sibling| self.document.element_name(*sibling).is_some())
    }

    fn next_sibling(&self, node: Self::Node) -> Option<Self::Node> {
        let parent = self.document.node(node)?.parent()?;
        let children = self.document.node(parent)?.children();
        let position = children.iter().position(|child| *child == node)?;
        children[position + 1..]
            .iter()
            .copied()
            .find(|sibling| self.document.element_name(*sibling).is_some())
    }

    fn element_index(&self, node: Self::Node) -> Option<u32> {
        self.document.element_name(node)?;
        let Some(parent) = self.document.node(node)?.parent() else {
            return Some(1);
        };
        let mut index = 0;
        for child in self.document.node(parent)?.children() {
            if self.document.element_name(*child).is_some() {
                index += 1;
                if *child == node {
                    return Some(index);
                }
            }
        }
        None
    }

    fn same_type_index(&self, node: Self::Node) -> Option<u32> {
        let name = self.document.element_name(node)?;
        let Some(parent) = self.document.node(node)?.parent() else {
            return Some(1);
        };
        let mut index = 0;
        for child in self.document.node(parent)?.children() {
            if self
                .document
                .element_name(*child)
                .is_some_and(|found| found.eq_ignore_ascii_case(name))
            {
                index += 1;
                if *child == node {
                    return Some(index);
                }
            }
        }
        None
    }

    fn is_rtl(&self, node: Self::Node) -> bool {
        let mut current = Some(node);
        while let Some(element) = current {
            if let Some(value) = self.attribute(element, "dir") {
                let value = value.trim();
                if value.eq_ignore_ascii_case("rtl") {
                    return true;
                }
                if value.eq_ignore_ascii_case("ltr") {
                    return false;
                }
                if value.eq_ignore_ascii_case("auto") {
                    return auto_rtl(self.document, element);
                }
            }
            current = self.parent(element);
        }
        false
    }

    fn is_empty(&self, node: Self::Node) -> bool {
        if self.document.element_name(node).is_none() {
            return false;
        }
        let Some(current) = self.document.node(node) else {
            return false;
        };
        current.children().iter().all(|child| {
            match self.document.node(*child).map(|child| child.data()) {
                Some(NodeData::Comment(_)) | Some(NodeData::ProcessingInstruction(_)) => true,
                Some(NodeData::Text(text)) => text.is_empty(),
                _ => false,
            }
        })
    }
}
