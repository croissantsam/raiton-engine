//! Anchor lookup: finding and naming the anchor element of a box.

use super::measure::measure;
use crate::*;
use zip_dom::{Document, NodeId};
use zip_style::{ComputedStyle, ComputedStyles, PropertyId};

#[derive(Clone, Copy, Debug)]
pub(in crate::absolute) struct AnchorRect {
    pub(in crate::absolute) x: f32,
    pub(in crate::absolute) y: f32,
    pub(in crate::absolute) width: f32,
    pub(in crate::absolute) height: f32,
    pub(in crate::absolute) rtl: bool,
}

/// Reads the custom ident of `position-anchor`, when it names one.
pub(super) fn position_anchor(style: &ComputedStyle<'_>) -> Option<String> {
    let text = style.get(PropertyId::PositionAnchor).trim();
    text.split(|c: char| c == ',' || c.is_whitespace())
        .find(|word| word.starts_with("--"))
        .map(ToOwned::to_owned)
}

/// Reads the anchor name from an `anchor(…)` or `anchor-size(…)` call.
fn call_name(text: &str) -> Option<String> {
    for marker in ["anchor-size(", "anchor("] {
        let Some(start) = text.find(marker) else {
            continue;
        };
        let inner = &text[start + marker.len()..];
        let inner = inner.split(')').next().unwrap_or(inner);
        if let Some(name) = inner
            .split(|c: char| c.is_whitespace() || c == ',')
            .find(|word| word.starts_with("--"))
        {
            return Some(name.to_owned());
        }
    }
    None
}

/// Returns the anchor element for one property of the positioned box.
#[allow(clippy::too_many_arguments)]
pub(in crate::absolute) fn anchor_for_property(
    document: &Document,
    styles: &ComputedStyles<'_>,
    flow: &Flow<'_>,
    target: NodeId,
    parent_node: NodeId,
    parent: ContentRect,
    containing: Containing,
    property: PropertyId,
) -> Option<AnchorRect> {
    let style = styles.get(target);
    let text = style.map(|s| s.get(property)).unwrap_or("");
    let name = call_name(text).or_else(|| style.and_then(position_anchor));
    let node = match name.as_deref() {
        Some(name) => find_node(document, styles, name, target, parent_node),
        None => first_anchor(document, styles, target, parent_node),
    }?;
    if node == target {
        return None;
    }
    measure(
        document,
        styles,
        flow,
        node,
        parent_node,
        parent,
        containing,
    )
}

/// Returns the anchor box named by `position-anchor`, or the first anchor.
pub(in crate::absolute) fn anchor_rect(
    document: &Document,
    styles: &ComputedStyles<'_>,
    flow: &Flow<'_>,
    target: NodeId,
    parent_node: NodeId,
    parent: ContentRect,
    containing: Containing,
) -> Option<AnchorRect> {
    let style = styles.get(target)?;
    let node = match position_anchor(style).as_deref() {
        Some(name) => find_node(document, styles, name, target, parent_node),
        None => first_anchor(document, styles, target, parent_node),
    }?;
    if node == target {
        return None;
    }
    measure(
        document,
        styles,
        flow,
        node,
        parent_node,
        parent,
        containing,
    )
}

/// Finds an element by one of its `anchor-name` values.
pub(super) fn find_node(
    document: &Document,
    styles: &ComputedStyles<'_>,
    name: &str,
    skip: NodeId,
    scope: NodeId,
) -> Option<NodeId> {
    let matching = |node: NodeId| {
        styles.get(node).is_some_and(|style| {
            style
                .get(PropertyId::AnchorName)
                .split(',')
                .any(|part| part.trim().eq_ignore_ascii_case(name))
        })
    };
    nearest_named(document, styles, skip, scope, matching)
}

/// Returns the first element of the document that has an anchor name.
pub(super) fn first_anchor(
    document: &Document,
    styles: &ComputedStyles<'_>,
    skip: NodeId,
    scope: NodeId,
) -> Option<NodeId> {
    let matching = |node: NodeId| {
        styles.get(node).is_some_and(|style| {
            style
                .get(PropertyId::AnchorName)
                .split(',')
                .any(|part| part.trim().starts_with("--"))
        })
    };
    nearest_named(document, styles, skip, scope, matching)
}

/// Picks the named element closest to the target in document order.
///
/// Repeated anchor names in separate subtrees are common, so the last match
/// before the target wins, and the nearest match after it is the fallback.
pub(super) fn nearest_named(
    document: &Document,
    _styles: &ComputedStyles<'_>,
    target: NodeId,
    scope: NodeId,
    matching: impl Fn(NodeId) -> bool,
) -> Option<NodeId> {
    let mut order: Vec<NodeId> = Vec::new();
    let mut stack = vec![scope];
    while let Some(node) = stack.pop() {
        order.push(node);
        if let Some(current) = document.node(node) {
            stack.extend(current.children().iter().rev().copied());
        }
    }
    let target_index = order.iter().position(|node| *node == target)?;
    let mut before = None;
    let mut after = None;
    for (index, node) in order.iter().enumerate() {
        if *node == target || !matching(*node) {
            continue;
        }
        if index < target_index {
            before = Some(*node);
        } else if after.is_none() {
            after = Some(*node);
        }
    }
    before.or(after)
}
