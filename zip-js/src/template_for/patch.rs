use zip_dom::{Document, NodeId};

use super::markers::*;
use super::stream::fragment_shadow_winners;
use super::types::*;

/// Applies one template, when it has a matching marker.
pub(crate) fn patch_template(
    document: &mut Document,
    template: NodeId,
    index: &mut PatchIndex,
    options: PatchOptions,
) -> Option<PatchOutcome> {
    if !is_template(document, template)
        || parent_of(document, template).is_none()
        || customized_builtin_defined(document, template)
    {
        return None;
    }
    let for_value = template_for_value(document, template)?;
    if options.shadowrootmode_wins && shadowroot_mode(document, template).is_some() {
        return None;
    }
    let scope = template_scope(document, template, options.redirect_body)?;
    let (kind, marker, marker_parent) = find_marker(document, index, scope, &for_value)?;
    if target_refuses_patch(document, marker_parent) {
        return None;
    }
    if options.fragment_target_refuses
        && marker_parent == parent_of(document, template).unwrap_or(template)
        && document
            .node(marker_parent)
            .is_some_and(|node| node.data().as_element().is_none())
    {
        return None;
    }

    let contents = template_contents(document, template);
    let content_children: Vec<NodeId> = contents
        .map(|contents| children_of(document, contents))
        .unwrap_or_default();

    let mut events = Vec::new();
    match kind {
        MarkerKind::Point => {
            for child in &content_children {
                if let Some(contents) = contents {
                    let _ = document.remove_child(contents, *child);
                }
                let reference = Some(marker);
                let prev = {
                    let children = children_of(document, marker_parent);
                    children
                        .iter()
                        .position(|item| *item == marker)
                        .and_then(|index| index.checked_sub(1))
                        .and_then(|index| children.get(index).copied())
                };
                if document
                    .insert_before(marker_parent, *child, reference)
                    .is_ok()
                {
                    events.push(PatchEvent {
                        parent: marker_parent,
                        added: Some(*child),
                        removed: None,
                        previous: prev,
                        next: reference,
                    });
                }
            }
            let (previous, next) = siblings_of(document, marker_parent, marker);
            if document.remove_child(marker_parent, marker).is_ok() {
                events.push(PatchEvent {
                    parent: marker_parent,
                    added: None,
                    removed: Some(marker),
                    previous,
                    next,
                });
            }
        }
        MarkerKind::Start => {
            let end = matching_end(document, marker, marker_parent);
            let siblings = children_of(document, marker_parent);
            let start_position = siblings
                .iter()
                .position(|item| *item == marker)
                .unwrap_or(siblings.len());
            let end_position = end
                .and_then(|end| siblings.iter().position(|item| *item == end))
                .unwrap_or(siblings.len());
            let interior: Vec<NodeId> = siblings
                .into_iter()
                .skip(start_position + 1)
                .take(end_position.saturating_sub(start_position + 1))
                .collect();
            for child in interior {
                let (previous, next) = siblings_of(document, marker_parent, child);
                if document.remove_child(marker_parent, child).is_ok() {
                    events.push(PatchEvent {
                        parent: marker_parent,
                        added: None,
                        removed: Some(child),
                        previous,
                        next,
                    });
                }
            }
            let reference = end;
            for child in &content_children {
                if let Some(contents) = contents {
                    let _ = document.remove_child(contents, *child);
                }
                let prev = match reference {
                    Some(reference) => {
                        let children = children_of(document, marker_parent);
                        children
                            .iter()
                            .position(|item| *item == reference)
                            .and_then(|index| index.checked_sub(1))
                            .and_then(|index| children.get(index).copied())
                    }
                    None => children_of(document, marker_parent).last().copied(),
                };
                if document
                    .insert_before(marker_parent, *child, reference)
                    .is_ok()
                {
                    events.push(PatchEvent {
                        parent: marker_parent,
                        added: Some(*child),
                        removed: None,
                        previous: prev,
                        next: reference,
                    });
                }
            }
            let (previous, next) = siblings_of(document, marker_parent, marker);
            if document.remove_child(marker_parent, marker).is_ok() {
                events.push(PatchEvent {
                    parent: marker_parent,
                    added: None,
                    removed: Some(marker),
                    previous,
                    next,
                });
            }
            if let Some(end) = end {
                let (previous, next) = siblings_of(document, marker_parent, end);
                if document.remove_child(marker_parent, end).is_ok() {
                    events.push(PatchEvent {
                        parent: marker_parent,
                        added: None,
                        removed: Some(end),
                        previous,
                        next,
                    });
                }
            }
        }
    }
    detach(document, template);
    let scripts = collect_scripts(document, &content_children);
    if contains_marker(document, &content_children) {
        index.clear();
    }
    Some(PatchOutcome { scripts, events })
}

/// Applies every template in a finished fragment, in tree order.
pub(crate) fn apply_to_fragment(
    document: &mut Document,
    root: NodeId,
    options: PatchOptions,
) -> Vec<NodeId> {
    let mut templates = Vec::new();
    let mut stack = children_of(document, root);
    stack.reverse();
    while let Some(node) = stack.pop() {
        let Some(current) = document.node(node) else {
            continue;
        };
        if is_template(document, node) {
            templates.push(node);
        }
        for child in current.children().iter().rev() {
            stack.push(*child);
        }
    }
    let mut index = PatchIndex::new();
    let mut scripts = Vec::new();
    let winners = if options.shadowrootmode_wins {
        fragment_shadow_winners(document, root)
    } else {
        Vec::new()
    };
    let options = PatchOptions {
        shadowrootmode_wins: false,
        ..options
    };
    for template in templates {
        if parent_of(document, template).is_none() || winners.contains(&template) {
            continue;
        }
        if let Some(outcome) = patch_template(document, template, &mut index, options) {
            scripts.extend(outcome.scripts);
        }
    }
    scripts
}

/// Applies templates in a freshly parsed document that is copied into a store.
///
/// The copy has a document root, so the body-to-parent redirection applies
/// exactly as it does for a page document.
pub(crate) fn apply_to_document(document: &mut Document, root: NodeId) -> Vec<NodeId> {
    let mut templates = Vec::new();
    let mut stack = children_of(document, root);
    stack.reverse();
    while let Some(node) = stack.pop() {
        let Some(current) = document.node(node) else {
            continue;
        };
        if is_template(document, node) {
            templates.push(node);
        }
        for child in current.children().iter().rev() {
            stack.push(*child);
        }
    }
    let mut index = PatchIndex::new();
    let mut scripts = Vec::new();
    for template in templates {
        if parent_of(document, template).is_none() {
            continue;
        }
        if let Some(outcome) = patch_template(
            document,
            template,
            &mut index,
            PatchOptions {
                redirect_body: true,
                shadowrootmode_wins: false,
                fragment_target_refuses: false,
            },
        ) {
            scripts.extend(outcome.scripts);
        }
    }
    scripts
}
