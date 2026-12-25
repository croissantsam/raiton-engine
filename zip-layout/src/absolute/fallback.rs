//! Layout of an absolutely positioned box and its `@position-try` fallbacks.

use super::containing::used_containing;
use super::place::layout_absolute_styled;
use crate::*;
use zip_dom::{Document, NodeId};
use zip_style::{ComputedStyles, PropertyId};

/// Lays out one absolutely positioned box and its descendants.
///
/// The box is laid out first at its static position, where the flow would put
/// it, and it is placed against its containing block after that. The whole
/// subtree then moves by the same shift, so a descendant keeps its place inside
/// the box. The box takes no place in the flow: the caller does not advance.
#[allow(clippy::too_many_arguments)]
pub(crate) fn layout_absolute(
    document: &Document,
    node: NodeId,
    parent_node: NodeId,
    styles: &ComputedStyles<'_>,
    static_top: f32,
    parent: ContentRect,
    containing: Containing,
    flow: &mut Flow<'_>,
) {
    let static_position = flow
        .static_positions
        .iter()
        .rev()
        .find(|entry| entry.0 == node)
        .map(|entry| (entry.1, entry.2));
    let saved = (
        flow.boxes.len(),
        flow.runs.len(),
        flow.rules.len(),
        flow.image_urls.len(),
        flow.svg.len(),
    );
    layout_absolute_styled(
        document,
        node,
        parent_node,
        styles,
        static_top,
        parent,
        containing,
        static_position,
        None,
        flow,
    );
    let Some(base_style) = styles.get(node) else {
        return;
    };
    let fallbacks = base_style.get(PropertyId::PositionTryFallbacks).to_owned();
    if fallbacks.trim().is_empty() || fallbacks.trim().eq_ignore_ascii_case("none") {
        return;
    }
    let used = used_containing(document, node, styles, containing, flow);
    let fits = |flow: &Flow<'_>| -> bool {
        let Some(block) = flow.boxes.get(saved.0) else {
            return true;
        };
        let Some(height) = used.height else {
            return true;
        };
        let epsilon = 0.5;
        block.x >= used.x - epsilon
            && block.y >= used.y - epsilon
            && block.x + block.width <= used.x + used.width + epsilon
            && block.y + block.height <= used.y + height + epsilon
    };
    if fits(flow) {
        return;
    }
    // Try each named `@position-try` option in order and keep the first that
    // does not overflow the containing block; keep the last trial otherwise.
    for option in fallbacks.split(',') {
        let Some(name) = option
            .split_whitespace()
            .find(|word| word.starts_with("--"))
        else {
            continue;
        };
        let Some(trial) = styles.position_try_style(node, name) else {
            continue;
        };
        flow.boxes.truncate(saved.0);
        flow.runs.truncate(saved.1);
        flow.rules.truncate(saved.2);
        flow.image_urls.truncate(saved.3);
        flow.svg.truncate(saved.4);
        layout_absolute_styled(
            document,
            node,
            parent_node,
            styles,
            static_top,
            parent,
            containing,
            static_position,
            Some(&trial),
            flow,
        );
        if fits(flow) {
            return;
        }
    }
}
