//! Floated and positioned children of a table box and its parts.

use crate::*;
use zip_dom::{Document, NodeId};
use zip_style::ComputedStyles;

/// Lays out the floated and positioned children of a table part on their own.
///
/// CSS 9.7 makes such a child a block box out of the table model. A floated
/// box places itself in the content box of the table; a positioned box keeps
/// its static top at `y`.
#[allow(clippy::too_many_arguments)]
pub(super) fn out_of_flow(
    document: &Document,
    styles: &ComputedStyles<'_>,
    node: NodeId,
    y: f32,
    content: ContentRect,
    containing: Containing,
    floats: &mut float::Floats,
    flow: &mut Flow<'_>,
) {
    let children: Vec<NodeId> = document
        .node(node)
        .map(|current| current.children().to_vec())
        .unwrap_or_default();
    out_of_flow_children(
        document,
        Some(node),
        styles,
        &children,
        y,
        content,
        containing,
        floats,
        flow,
    );
}

/// Lays out the floated and positioned direct children in `children`.
#[allow(clippy::too_many_arguments)]
pub(super) fn out_of_flow_children(
    document: &Document,
    parent: Option<NodeId>,
    styles: &ComputedStyles<'_>,
    children: &[NodeId],
    y: f32,
    content: ContentRect,
    containing: Containing,
    floats: &mut float::Floats,
    flow: &mut Flow<'_>,
) {
    for child in children.iter().copied() {
        if document
            .node(child)
            .and_then(|node| node.as_element())
            .is_none()
        {
            continue;
        }
        let style = styles.get(child);
        if scheme(style) == Scheme::Absolute {
            layout_absolute(
                document,
                child,
                parent.unwrap_or(child),
                styles,
                y,
                content,
                containing,
                flow,
            );
        } else if let Some(side) = float::side(style) {
            layout_float(
                document,
                child,
                styles,
                FloatPlace {
                    side,
                    line_top: y,
                    content,
                    containing,
                },
                floats,
                flow,
            );
        }
    }
}
