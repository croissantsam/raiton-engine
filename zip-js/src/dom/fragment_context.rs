use super::*;
use zip_dom::{Document, DomError, Namespace, NodeData, NodeId};

/// Parses `html` in the context of `reference` and returns a new fragment of the
/// reference's document.
///
/// `Range.createContextualFragment` uses this: the fragment belongs to the
/// reference node's document, and a node with no parent and no element around it
/// parses as a `<div>`, which is what the cases expect. An XML document parses
/// the markup as XML, with the namespaces in scope at the reference.
pub(crate) fn contextual_fragment(
    document: &mut Document,
    reference: NodeId,
    html: &str,
    xml: bool,
) -> Result<NodeId, DomError> {
    if xml {
        return xml_contextual_fragment(document, reference, html);
    }
    let parent = document.node(reference).and_then(|node| node.parent());
    // A document is the `html` context, and a node with no element around it
    // parses as a `<div>`.
    let document_node = document
        .node(reference)
        .is_some_and(|node| matches!(node.data(), NodeData::Document));
    let context = if document_node {
        "body".to_owned()
    } else {
        element_context(document, reference)
            .or_else(|| parent.and_then(|parent| element_context(document, parent)))
            .unwrap_or_else(|| "div".to_owned())
    };
    parse_into_fragment(document, &context, html, &FragmentSanitizer::none())
}

/// The namespace of a namespace declaration attribute.
pub(crate) const XMLNS_NAMESPACE: &str = "http://www.w3.org/2000/xmlns/";

/// Parses `markup` as XML with the namespaces in scope at `reference`, and
/// returns a fragment of `document` that holds the copied nodes.
///
/// The XML fragment parser keeps the `html`, `head` and `body` elements of the
/// HTML namespace, unlike the HTML one, so the fragment drops them and keeps
/// their children.
pub(crate) fn xml_contextual_fragment(
    document: &mut Document,
    reference: NodeId,
    markup: &str,
) -> Result<NodeId, DomError> {
    let context = document
        .node(reference)
        .filter(|node| node.data().as_element().is_some())
        .map(|_| reference)
        .or_else(|| document.node(reference).and_then(|node| node.parent()));
    let bindings = context
        .map(|context| in_scope_namespaces(document, context))
        .unwrap_or_default();
    let holder = create_fragment(document);
    let Some(parsed) = zip_dom::xml::parse_xml_fragment(markup, &bindings) else {
        return Ok(holder);
    };
    let root = parsed.root();
    let children: Vec<NodeId> = parsed
        .node(root)
        .map(|node| node.children().to_vec())
        .unwrap_or_default();
    let mut copied = 0;
    for child in children {
        import_xml_node(&parsed, child, document, holder, &mut copied)?;
    }
    strip_html_wrappers(document, holder)?;
    Ok(holder)
}

/// Returns the namespaces in scope at `element`, nearest binding first.
///
/// The element's own namespace comes first, then its `xmlns` attributes, then
/// the same for each ancestor. A prefix keeps its nearest binding, so an
/// `xmlns=""` on the context hides the namespace of an ancestor.
pub(crate) fn in_scope_namespaces(document: &Document, element: NodeId) -> Vec<(String, String)> {
    let mut bindings: Vec<(String, String)> = Vec::new();
    let mut current = Some(element);
    while let Some(node) = current {
        let Some(element) = document
            .node(node)
            .and_then(|node| node.data().as_element())
        else {
            break;
        };
        let prefix = element.prefix().unwrap_or_default().to_owned();
        let uri = element.namespace_uri();
        if !uri.is_empty() && !bindings.iter().any(|(bound, _)| *bound == prefix) {
            bindings.push((prefix, uri.to_owned()));
        }
        for attribute in element.attributes() {
            if attribute.namespace() != Some(XMLNS_NAMESPACE) {
                continue;
            }
            let bound = match attribute.prefix() {
                Some("xmlns") => attribute.name().to_owned(),
                _ => String::new(),
            };
            if !bindings.iter().any(|(existing, _)| *existing == bound) {
                bindings.push((bound, attribute.value().to_owned()));
            }
        }
        current = document.node(node).and_then(|node| node.parent());
    }
    bindings
}

/// Copies one node and its descendants from an XML fragment into `target`.
///
/// The copy keeps the namespace URI and the prefix of every element and
/// attribute, which the HTML copy does not need.
pub(crate) fn import_xml_node(
    source: &Document,
    source_id: NodeId,
    target: &mut Document,
    parent: NodeId,
    copied: &mut usize,
) -> Result<(), DomError> {
    let Some(node) = source.node(source_id) else {
        return Ok(());
    };
    match node.data() {
        NodeData::Text(text) => {
            target.append_text(parent, text)?;
            *copied += 1;
        }
        NodeData::Cdata(text) => {
            let child = target.create_cdata(text);
            target.append_child(parent, child)?;
            *copied += 1;
        }
        NodeData::Comment(text) => {
            let child = target.create_comment(text);
            target.append_child(parent, child)?;
            *copied += 1;
        }
        NodeData::Doctype(doctype) => {
            let child = target.create_doctype(doctype.clone());
            target.append_child(parent, child)?;
            *copied += 1;
        }
        NodeData::ProcessingInstruction(instruction) => {
            let child =
                target.create_processing_instruction(instruction.target(), instruction.data());
            target.append_child(parent, child)?;
            *copied += 1;
        }
        NodeData::Element(element) => {
            let child =
                target.create_element_ns(element.namespace_uri(), element.prefix(), element.name());
            for attribute in element.attributes() {
                target.set_attribute_ns(
                    child,
                    attribute.namespace().unwrap_or_default(),
                    attribute.prefix(),
                    attribute.name(),
                    attribute.value(),
                )?;
            }
            target.append_child(parent, child)?;
            *copied += 1;
            for grandchild in node.children() {
                import_xml_node(source, *grandchild, target, child, copied)?;
            }
        }
        NodeData::TemplateContents => {
            let child = target.create_template_contents();
            target.append_child(parent, child)?;
            *copied += 1;
            for grandchild in node.children() {
                import_xml_node(source, *grandchild, target, child, copied)?;
            }
        }
        NodeData::Document => {
            for grandchild in node.children() {
                import_xml_node(source, *grandchild, target, parent, copied)?;
            }
        }
    }
    Ok(())
}

/// Removes the `html`, `head` and `body` elements of the HTML namespace from
/// `holder`, keeping their children.
///
/// The XML fragment parser returns them as they are, unlike the HTML one, and
/// `createContextualFragment` drops them, also when they nest.
pub(crate) fn strip_html_wrappers(document: &mut Document, holder: NodeId) -> Result<(), DomError> {
    let mut index = 0;
    loop {
        let Some(child) = document
            .node(holder)
            .and_then(|node| node.children().get(index).copied())
        else {
            return Ok(());
        };
        let wrapper = document
            .node(child)
            .and_then(|node| node.data().as_element())
            .is_some_and(|element| {
                element.namespace_uri() == Namespace::Html.uri()
                    && matches!(element.name(), "html" | "head" | "body")
            });
        if !wrapper {
            strip_html_wrappers(document, child)?;
            index += 1;
            continue;
        }
        let children: Vec<NodeId> = document
            .node(child)
            .map(|node| node.children().to_vec())
            .unwrap_or_default();
        for grandchild in children {
            insert_before(document, holder, grandchild, Some(child))?;
        }
        remove(document, child)?;
    }
}
