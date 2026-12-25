use super::*;
use std::collections::HashMap;
use zip_dom::{Document, DomError, Namespace, NodeData, NodeId};

/// Marks the scripts of a parsed fragment with the force async flag.
pub(crate) fn mark_parsed_scripts(document: &Document, root: NodeId) {
    let mut stack = vec![root];
    while let Some(current) = stack.pop() {
        let Some(node) = document.node(current) else {
            continue;
        };
        if is_script_element(document, current) {
            crate::connection::mark_script_force_async(current);
        }
        for child in node.children().iter().rev() {
            stack.push(*child);
        }
    }
}

/// Marks every script element under `nodes` as already started.
pub(crate) fn mark_scripts_started(document: &Document, nodes: &[NodeId]) {
    let mut stack: Vec<NodeId> = nodes.iter().rev().copied().collect();
    while let Some(current) = stack.pop() {
        let Some(node) = document.node(current) else {
            continue;
        };
        if is_script_element(document, current) {
            crate::connection::mark_script_started(current);
        }
        for child in node.children().iter().rev() {
            stack.push(*child);
        }
    }
}

/// Parses `html` with `context` and copies the result into a new holder.
///
/// The result also reports how many source nodes were copied. Every script
/// carries the force async flag of the fragment parser, and an unclosed script
/// is marked as already started.
pub(crate) fn parse_into_fragment_count(
    document: &mut Document,
    context: &str,
    html: &str,
    filter: &FragmentSanitizer,
) -> Result<(NodeId, usize), DomError> {
    let sink = html5lib_parser::parse_fragment_into(
        FragmentSink {
            document: Document::new(),
            unclosed: Vec::new(),
            patch_index: crate::template_for::PatchIndex::new(),
            template_namespaces: HashMap::new(),
        },
        html,
        context,
        html5lib_parser::ParseOptions {
            scripting: true,
            ..Default::default()
        },
    );
    let fragment = sink.document;
    let unclosed = sink.unclosed;
    let holder = create_fragment(document);
    let source_root = fragment.root();
    let children: Vec<NodeId> = fragment
        .node(source_root)
        .map(|node| node.children().to_vec())
        .unwrap_or_default();
    let mut copied = 0;
    let mut map = HashMap::new();
    for child in children {
        import_node_mapped(&fragment, child, document, holder, &mut copied, &mut map)?;
    }
    mark_parsed_scripts(document, holder);
    for source_id in unclosed {
        if let Some(target_id) = map.get(&source_id) {
            crate::connection::mark_script_started(*target_id);
        }
    }
    filter_fragment(document, holder, filter);
    let context_refuses = {
        let mut parts = context.split_whitespace();
        let namespace = parts.next();
        let name = parts.next().unwrap_or_default();
        namespace == Some("math")
            && matches!(name, "mi" | "mo" | "mn" | "ms" | "mtext" | "annotation-xml")
    };
    crate::template_for::apply_to_fragment(
        document,
        holder,
        crate::template_for::PatchOptions {
            redirect_body: false,
            shadowrootmode_wins: filter.allow_declarative_shadow,
            fragment_target_refuses: context_refuses,
        },
    );
    Ok((holder, copied))
}

/// Parses `html` with `context` and returns a fragment of `document` that holds
/// the copied nodes.
pub(crate) fn parse_into_fragment(
    document: &mut Document,
    context: &str,
    html: &str,
    filter: &FragmentSanitizer,
) -> Result<NodeId, DomError> {
    parse_into_fragment_count(document, context, html, filter).map(|(holder, _)| holder)
}

/// Drops the elements that a safe call and a sanitizer refuse.
pub(crate) fn filter_fragment(document: &mut Document, holder: NodeId, filter: &FragmentSanitizer) {
    if !filter.active() {
        return;
    }
    filter_children(document, holder, filter);
}

pub(crate) fn filter_children(document: &mut Document, parent: NodeId, filter: &FragmentSanitizer) {
    let children = document
        .node(parent)
        .map(|node| node.children().to_vec())
        .unwrap_or_default();
    for child in children {
        let Some(node) = document.node(child) else {
            continue;
        };
        let element = node.data().as_element().map(|element| {
            (
                element.namespace() == Namespace::Html,
                element.name().to_owned(),
            )
        });
        let is_comment = matches!(node.data(), NodeData::Comment(_));
        if is_comment {
            if !filter.allow_comments {
                let _ = remove(document, child);
            }
            continue;
        }
        if let NodeData::ProcessingInstruction(instruction) = node.data() {
            let target = instruction.target();
            let drop = filter
                .removed_processing_instructions
                .iter()
                .any(|item| item.eq_ignore_ascii_case(target))
                || filter
                    .allowed_processing_instructions
                    .as_ref()
                    .is_some_and(|list| !list.iter().any(|item| item.eq_ignore_ascii_case(target)));
            if drop {
                let _ = remove(document, child);
            }
            continue;
        }
        let Some((html, name)) = element else {
            filter_children(document, child, filter);
            continue;
        };
        if !html {
            filter_children(document, child, filter);
            continue;
        }
        let lower = name.to_ascii_lowercase();
        let drop = (filter.safe && lower == "script")
            || filter
                .removed
                .iter()
                .any(|item| item.eq_ignore_ascii_case(&lower))
            || filter
                .allowed
                .as_ref()
                .is_some_and(|list| !list.iter().any(|item| item.eq_ignore_ascii_case(&lower)));
        if drop {
            let _ = remove(document, child);
            continue;
        }
        // Filter the attributes of a kept element.
        if filter.allowed_attributes.is_some() || !filter.removed_attributes.is_empty() {
            let removed_names: Vec<String> = document
                .node(child)
                .and_then(|node| node.data().as_element())
                .map(|element| {
                    element
                        .attributes()
                        .iter()
                        .map(|attribute| attribute.name().to_owned())
                        .filter(|attribute| {
                            filter
                                .removed_attributes
                                .iter()
                                .any(|item| item.eq_ignore_ascii_case(attribute))
                                || filter.allowed_attributes.as_ref().is_some_and(|list| {
                                    !list.iter().any(|item| item.eq_ignore_ascii_case(attribute))
                                })
                        })
                        .collect()
                })
                .unwrap_or_default();
            for attribute in removed_names {
                let _ = document.remove_attribute(child, &attribute);
            }
        }
        let replace = filter
            .replaced
            .iter()
            .any(|item| item.eq_ignore_ascii_case(&lower));
        filter_children(document, child, filter);
        if replace {
            let inner = document
                .node(child)
                .map(|node| node.children().to_vec())
                .unwrap_or_default();
            for item in inner {
                let _ = insert_before(document, parent, item, Some(child));
            }
            let _ = remove(document, child);
        }
    }
    merge_adjacent_text(document, parent);
}
