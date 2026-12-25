//! Line-clamp scoping of a block layout pass.

use super::body::layout_block_body;
use super::snapshot::FlowSnapshot;
use super::types::{BlockPlace, BlockSize};
use crate::*;
use zip_dom::{Document, NodeId};
use zip_style::ComputedStyles;

/// Lays out one block box inside or outside a `line-clamp` scope.
///
/// A block with its own `line-clamp` counts the lines of its subtree first.
/// When the count stays within the clamp, that pass is the result. When it
/// overflows, the pass is dropped and the subtree is laid out again with a
/// line budget shared by its block children and inline content.
#[allow(clippy::too_many_arguments)]
pub(super) fn layout_block_inner(
    document: &Document,
    node: NodeId,
    styles: &ComputedStyles<'_>,
    place: BlockPlace,
    size: BlockSize,
    outside: &float::Floats,
    flow: &mut Flow<'_>,
    independent: bool,
) -> f32 {
    if flow.clamp.exhausted() {
        return 0.0;
    }
    if !matches!(flow.clamp.mode, ClampMode::None) {
        let style = styles.get(node);
        let boundary = float::establishes(style)
            || flex::is_flex(style)
            || grid::is_grid(style)
            || table::is_table(style)
            || multicol::is_multicol(style)
            || super::children::is_fieldset(document, node);
        if boundary {
            let saved = std::mem::replace(&mut flow.clamp.mode, ClampMode::Suspended);
            let height = layout_block_body(
                document,
                node,
                styles,
                place,
                size,
                outside,
                flow,
                independent,
            );
            flow.clamp.mode = saved;
            return height;
        }
        return layout_block_body(
            document,
            node,
            styles,
            place,
            size,
            outside,
            flow,
            independent,
        );
    }
    let clamp = if text::clamp_requested(styles.get(node)) {
        text::clamp_for_block(document, styles, node, flow.fonts, place.parent.width)
    } else {
        None
    };
    let Some((lines, ellipsis)) = clamp else {
        return layout_block_body(
            document,
            node,
            styles,
            place,
            size,
            outside,
            flow,
            independent,
        );
    };
    let snapshot = FlowSnapshot::capture(flow);
    flow.clamp.mode = ClampMode::Count;
    flow.clamp.counted = 0;
    let height = layout_block_body(
        document,
        node,
        styles,
        place,
        size,
        outside,
        flow,
        independent,
    );
    let total = flow.clamp.counted;
    flow.clamp.mode = ClampMode::None;
    if total > lines {
        snapshot.restore(flow);
        flow.clamp.mode = ClampMode::Apply {
            remaining: lines,
            ellipsis,
        };
        let height = layout_block_body(
            document,
            node,
            styles,
            place,
            size,
            outside,
            flow,
            independent,
        );
        flow.clamp.mode = ClampMode::None;
        return height;
    }
    height
}
