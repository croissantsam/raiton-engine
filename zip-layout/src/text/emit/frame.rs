//! The frame and sink of the line emitter.

use super::super::lines;
use super::super::style::{Alignment, BidiKind};
use crate::{Containing, Flow, TextRun};

/// The vertical layout inputs of one block.
///
/// In a vertical writing mode the inline axis runs down the page and the
/// lines stack across it, so the lines are built to the content height and
/// placed in columns.
pub(crate) struct VerticalFrame {
    /// Size of the inline axis, in CSS pixels: the content height.
    pub inline_size: f32,
    /// True when the lines stack right to left (`vertical-rl`).
    pub right_to_left: bool,
}

/// Where the lines of one block are placed.
pub(crate) struct Frame {
    /// Left edge of the content box.
    pub x: f32,
    /// Top edge of the content box.
    pub y: f32,
    /// Width of the content box.
    pub width: f32,
    /// Alignment of the lines but the last one.
    pub align: Alignment,
    /// Alignment of the last line.
    pub last_align: Alignment,
    /// True when the text runs from right to left, so a line starts at its
    /// right edge and the glyphs of the line keep their order from there.
    pub rtl: bool,
    /// True when `unicode-bidi: plaintext` lets the first strong character of
    /// each line pick the paragraph direction.
    pub plaintext: bool,
    /// The explicit bidi scope of the block, which wraps each line.
    pub base_kind: BidiKind,
    /// Direction of the block's explicit bidi scope.
    pub base_rtl: bool,
    /// Height of a line box that carries no text of its own.
    pub line_height: f32,
    /// True when `text-box-trim` drops the leading above the first line.
    pub trim_start: bool,
    /// True when `text-box-trim` drops the leading below the last line.
    pub trim_end: bool,
    /// The containing block of the box, which the positioned descendants of
    /// its inline boxes resolve against.
    pub containing: Containing,
    /// `z-index` of the block that holds the runs.
    pub z_index: i32,
    /// Clip rectangle of the runs of this frame, in viewport pixels: `left`,
    /// `top`, `right`, `bottom`. Absent when nothing clips them.
    pub clip: Option<[f32; 4]>,
    /// Floats that line boxes of the block keep clear of.
    pub obstacles: Vec<lines::Obstacle>,
    /// Vertical writing-mode inputs: the inline axis runs down the page.
    pub vertical: Option<VerticalFrame>,
}

/// Where the runs of a block go, and where the block children of an inline box
/// are laid out when the layout flow is in reach.
pub(crate) enum Sink<'a, 'f> {
    /// Text runs only: a caller that has no layout flow.
    Runs(&'a mut Vec<TextRun>),
    /// The flow of the page: its runs and its block boxes.
    Flow(&'a mut Flow<'f>),
}

impl Sink<'_, '_> {
    /// The text runs of the page being emitted.
    pub(super) fn runs(&mut self) -> &mut Vec<TextRun> {
        match self {
            Self::Runs(runs) => runs,
            Self::Flow(flow) => flow.runs,
        }
    }

    /// Records the static position of one inline-level absolute box.
    pub(super) fn record_static(&mut self, node: zip_dom::NodeId, x: f32, y: f32) {
        if let Self::Flow(flow) = self {
            flow.static_positions.push((node, x, y));
        }
    }
}
