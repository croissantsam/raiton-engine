use super::*;
use zip_dom::{Document, DomError, Namespace, NodeData, NodeId};

/// Serializes `node` and its descendants as HTML markup.
///
/// Only an element has an `outerHTML`; any other node serializes to the empty
/// string, as the DOM Parsing standard says.
pub(crate) fn outer_html(document: &Document, node: NodeId) -> String {
    let mut output = String::new();
    if kind(document, node) != Some(NodeKind::Element) {
        return output;
    }
    serialize(document, node, &mut output);
    output
}

/// Serializes `node` and its descendants as XML markup.
pub(crate) fn outer_html_xml(document: &Document, node: NodeId) -> Option<String> {
    crate::serializer::serialize_xml_outer(document, node)
}

/// Replaces `node` with `html` parsed in the context of its parent.
///
/// Returns the nodes that took its place. Nothing changes when the node has no
/// parent, or when its parent is a document: the caller reports the document
/// case as `NoModificationAllowedError`.
pub(crate) fn set_outer_html(
    document: &mut Document,
    node: NodeId,
    html: &str,
) -> Result<Vec<NodeId>, DomError> {
    let Some(parent) = document.node(node).and_then(|node| node.parent()) else {
        return Ok(Vec::new());
    };
    if kind(document, parent) == Some(NodeKind::Document) {
        return Ok(Vec::new());
    }
    let context = fragment_context(document, parent);
    let next = document.node(parent).and_then(|parent| {
        let children = parent.children();
        let position = children.iter().position(|child| *child == node)?;
        children.get(position + 1).copied()
    });
    document.remove_child(parent, node)?;
    let before = document
        .node(parent)
        .map(|parent| parent.children().to_vec())
        .unwrap_or_default();
    let (holder, _copied) =
        parse_into_fragment_count(document, &context, html, &FragmentSanitizer::none())?;
    insert_before(document, parent, holder, next)?;
    let after = document
        .node(parent)
        .map(|parent| parent.children().to_vec())
        .unwrap_or_default();
    let added: Vec<NodeId> = after
        .iter()
        .copied()
        .filter(|child| !before.contains(child))
        .collect();
    Ok(added)
}

/// Serializes the children of `node` as HTML markup.
pub(crate) fn inner_html(document: &Document, node: NodeId) -> String {
    let mut output = String::new();
    // The children of a template live in its contents fragment.
    let node = template_contents(document, node).unwrap_or(node);
    let Some(current) = document.node(node) else {
        return output;
    };
    for child in current.children() {
        serialize(document, *child, &mut output);
    }
    output
}

/// Serializes one node and its descendants.
pub(crate) fn serialize(document: &Document, node: NodeId, output: &mut String) {
    let Some(current) = document.node(node) else {
        return;
    };
    match current.data() {
        NodeData::Text(text) => escape_text(text, output),
        NodeData::Cdata(text) => {
            output.push_str("<![CDATA[");
            output.push_str(text);
            output.push_str("]]>");
        }
        NodeData::Comment(text) => {
            output.push_str("<!--");
            output.push_str(text);
            output.push_str("-->");
        }
        NodeData::Doctype(doctype) => {
            output.push_str("<!DOCTYPE ");
            output.push_str(doctype.name());
            output.push('>');
        }
        NodeData::ProcessingInstruction(instruction) => {
            output.push('<');
            output.push('?');
            output.push_str(instruction.target());
            output.push(' ');
            output.push_str(instruction.data());
            output.push('?');
            output.push('>');
        }
        NodeData::Element(element) => {
            output.push('<');
            output.push_str(element.name());
            for attribute in element.attributes() {
                output.push(' ');
                if let Some(prefix) = attribute.prefix() {
                    output.push_str(prefix);
                    output.push(':');
                }
                output.push_str(attribute.name());
                output.push_str("=\"");
                escape_attribute(attribute.value(), output);
                output.push('"');
            }
            output.push('>');
            if is_void(element.name(), element.namespace()) {
                return;
            }
            for child in current.children() {
                serialize(document, *child, output);
            }
            output.push_str("</");
            output.push_str(element.name());
            output.push('>');
        }
        NodeData::TemplateContents | NodeData::Document => {
            for child in current.children() {
                serialize(document, *child, output);
            }
        }
    }
}

/// Returns `true` for an HTML element that has no end tag.
pub(crate) fn is_void(name: &str, namespace: Namespace) -> bool {
    namespace == Namespace::Html
        && matches!(
            name,
            "area"
                | "base"
                | "br"
                | "col"
                | "embed"
                | "hr"
                | "img"
                | "input"
                | "link"
                | "meta"
                | "param"
                | "source"
                | "track"
                | "wbr"
        )
}

/// Escapes text content for HTML markup.
pub(crate) fn escape_text(text: &str, output: &mut String) {
    for character in text.chars() {
        match character {
            '&' => output.push_str("&amp;"),
            '<' => output.push_str("&lt;"),
            '>' => output.push_str("&gt;"),
            '\u{a0}' => output.push_str("&nbsp;"),
            character => output.push(character),
        }
    }
}

/// Escapes an attribute value for HTML markup.
pub(crate) fn escape_attribute(value: &str, output: &mut String) {
    for character in value.chars() {
        match character {
            '&' => output.push_str("&amp;"),
            '"' => output.push_str("&quot;"),
            '\u{a0}' => output.push_str("&nbsp;"),
            character => output.push(character),
        }
    }
}
