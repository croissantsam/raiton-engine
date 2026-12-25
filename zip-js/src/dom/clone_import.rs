use std::collections::HashMap;
use zip_dom::{Document, DomError, NodeData, NodeId};

/// Copies one node into `document`, attaching it to `parent` when given.
pub(crate) fn clone_into(
    document: &mut Document,
    source: NodeId,
    parent: Option<NodeId>,
    deep: bool,
) -> Result<NodeId, DomError> {
    let Some(node) = document.node(source) else {
        return Err(DomError::UnknownNode(source));
    };
    let data = node.data().clone();
    let children: Vec<NodeId> = if deep {
        node.children().to_vec()
    } else {
        Vec::new()
    };

    let cloned = match data {
        NodeData::Document => return Err(DomError::CannotAttachRoot),
        NodeData::Doctype(doctype) => document.create_doctype(doctype),
        NodeData::Element(element) => {
            let cloned = document.create_element_ns(
                element.namespace_uri(),
                element.prefix(),
                element.name(),
            );
            for attribute in element.attributes() {
                match attribute.namespace() {
                    Some(namespace) => document.set_attribute_ns(
                        cloned,
                        namespace,
                        attribute.prefix(),
                        attribute.name(),
                        attribute.value(),
                    )?,
                    None => match attribute.prefix() {
                        Some(prefix) => document.set_attribute_with_prefix(
                            cloned,
                            prefix,
                            attribute.name(),
                            attribute.value(),
                        )?,
                        None => document.set_attribute_preserving_case(
                            cloned,
                            attribute.name(),
                            attribute.value(),
                        )?,
                    },
                }
            }
            cloned
        }
        NodeData::Text(text) => document.create_text(&text),
        NodeData::Cdata(text) => document.create_cdata(&text),
        NodeData::Comment(text) => document.create_comment(&text),
        NodeData::ProcessingInstruction(instruction) => {
            document.create_processing_instruction(instruction.target(), instruction.data())
        }
        NodeData::TemplateContents => document.create_template_contents(),
    };

    if crate::connection::script_started(source) {
        crate::connection::mark_script_started(cloned);
    }
    if crate::connection::script_has_force_async(source) {
        crate::connection::mark_script_force_async(cloned);
    }
    if let Some(parent) = parent {
        document.append_child(parent, cloned)?;
    }
    for child in children {
        clone_into(document, child, Some(cloned), true)?;
    }
    Ok(cloned)
}

/// Walks the tree in document order and returns the first matching element.
pub(crate) fn visit(
    document: &Document,
    matches: impl Fn(&Document, NodeId) -> bool,
) -> Option<NodeId> {
    let mut stack = vec![document.root()];
    while let Some(current) = stack.pop() {
        if matches(document, current) {
            return Some(current);
        }
        if let Some(node) = document.node(current) {
            if matches!(node.data(), NodeData::TemplateContents) {
                continue;
            }
            for child in node.children().iter().rev() {
                stack.push(*child);
            }
        }
    }
    None
}

/// Copies one node and its descendants from `source` into `target`.
pub(crate) fn import_node(
    source: &Document,
    source_id: NodeId,
    target: &mut Document,
    parent: NodeId,
    copied: &mut usize,
) -> Result<(), DomError> {
    let mut map = HashMap::new();
    import_node_mapped(source, source_id, target, parent, copied, &mut map).map(|_| ())
}

/// Copies one node and its descendants, recording each copied pair of ids.
pub(crate) fn import_node_mapped(
    source: &Document,
    source_id: NodeId,
    target: &mut Document,
    parent: NodeId,
    copied: &mut usize,
    map: &mut HashMap<NodeId, NodeId>,
) -> Result<NodeId, DomError> {
    let Some(node) = source.node(source_id) else {
        return Err(DomError::UnknownNode(source_id));
    };

    let copied_id = match node.data() {
        NodeData::Text(text) => {
            let child = target.append_text(parent, text)?;
            *copied += 1;
            child
        }
        NodeData::Cdata(text) => {
            let child = target.create_cdata(text);
            target.append_child(parent, child)?;
            *copied += 1;
            child
        }
        NodeData::Comment(text) => {
            let child = target.create_comment(text);
            target.append_child(parent, child)?;
            *copied += 1;
            child
        }
        NodeData::Doctype(doctype) => {
            let child = target.create_doctype(doctype.clone());
            target.append_child(parent, child)?;
            *copied += 1;
            child
        }
        NodeData::ProcessingInstruction(instruction) => {
            let child =
                target.create_processing_instruction(instruction.target(), instruction.data());
            target.append_child(parent, child)?;
            *copied += 1;
            child
        }
        NodeData::Element(element) => {
            let child = target.create_element_in(element.namespace(), element.name());
            for attribute in element.attributes() {
                match attribute.prefix() {
                    Some(prefix) => target.set_attribute_with_prefix(
                        child,
                        prefix,
                        attribute.name(),
                        attribute.value(),
                    )?,
                    None => target.set_attribute_preserving_case(
                        child,
                        attribute.name(),
                        attribute.value(),
                    )?,
                }
            }
            target.append_child(parent, child)?;
            *copied += 1;
            for grandchild in node.children() {
                import_node_mapped(source, *grandchild, target, child, copied, map)?;
            }
            child
        }
        NodeData::TemplateContents => {
            let child = target.create_template_contents();
            target.append_child(parent, child)?;
            *copied += 1;
            for grandchild in node.children() {
                import_node_mapped(source, *grandchild, target, child, copied, map)?;
            }
            child
        }
        NodeData::Document => {
            for grandchild in node.children() {
                import_node_mapped(source, *grandchild, target, parent, copied, map)?;
            }
            parent
        }
    };
    map.insert(source_id, copied_id);
    Ok(copied_id)
}
