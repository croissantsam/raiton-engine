//! The flow of block boxes: the body, its children and the positioned boxes.
//!
//! `layout_children` stacks the block children of one node, `layout_block` lays
//! out one of them with its descendants, and the modules `absolute` and `float`
//! place a box out of the flow.
//!
//! A floating child is laid out at the band the flow stands on, then placed at
//! the inline start or end of the room the floats of that band leave. It gives
//! the parent no height and the boxes after it no place. A block that
//! establishes its own formatting context starts below the floats it would
//! overlap, and the text of a block starts beside them, on its first band.

mod backgrounds;
mod block;
mod block_sizing;
mod body;
mod body_finish;
mod children;
mod clamp;
mod floats;
pub(crate) mod inline_blocks;
mod inline_content;
mod relative;
mod size;
mod snapshot;
mod stacking;
mod types;

use crate::*;
use children::layout_children_floating;
use clamp::layout_block_inner;
use zip_dom::{Document, NodeId};
use zip_style::ComputedStyles;

pub(crate) use block::relative_shift;
pub(crate) use block::{
    layout_block, layout_block_bounded, layout_block_item, layout_block_item_bounded,
    layout_block_sized, layout_part,
};
pub(crate) use children::layout_children;
pub(crate) use floats::{FloatPlace, layout_float};
pub(crate) use size::{clamp_height, clamp_width};
pub(crate) use stacking::{creates_stacking_context, stacking_info};
pub(crate) use types::{BlockPlace, BlockSize, ClampFlow, ClampMode, Containing, Flow};

/// Lays out the block children of a box that establishes a formatting context.
///
/// Floats belong to the box itself here, so its automatic height reaches the
/// bottom of the lowest float margin box.
pub(crate) fn layout_children_contained(
    document: &Document,
    parent: NodeId,
    styles: &ComputedStyles<'_>,
    content: ContentRect,
    collapse_first: bool,
    containing: Containing,
    flow: &mut Flow<'_>,
) -> f32 {
    let (height, floats) = layout_children_floating(
        document,
        parent,
        styles,
        content,
        collapse_first,
        containing,
        flow,
        true,
        &float::Floats::new(),
    );
    height.max(
        floats
            .extent()
            .map_or(0.0, |bottom| (bottom - content.y).max(0.0)),
    )
}
