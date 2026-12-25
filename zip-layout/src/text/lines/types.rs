//! The boxes and glyphs of one line.

use super::super::control::Control;
use super::super::inline_box::InlineBox;
use super::super::style::TextStyle;

/// A floating box that line boxes of a block keep clear of, in viewport
/// pixels.
#[derive(Clone, Copy, Debug)]
pub(crate) struct Obstacle {
    /// True when the float sits at the inline start, false at the end.
    pub(crate) from_left: bool,
    /// Left edge of the margin box of the float.
    pub(crate) left: f32,
    /// Right edge of the margin box of the float.
    pub(crate) right: f32,
    /// Top edge of the margin box of the float.
    pub(crate) top: f32,
    /// Bottom edge of the margin box of the float.
    pub(crate) bottom: f32,
}

/// One glyph placed on a line, in line coordinates.
#[derive(Clone, Debug)]
pub(crate) struct Placed {
    /// Left edge of the glyph, from the left edge of the line box.
    pub(crate) x: f32,
    /// Advance of the glyph, letter spacing included.
    pub(crate) width: f32,
    /// Style of the glyph.
    pub(crate) style: TextStyle,
    /// The character of a glyph, when it is one.
    pub(crate) character: Option<char>,
    /// False for a space, which advances but paints nothing.
    pub(crate) glyph: bool,
    /// True for a space, false for a tab: `justify` stretches a space and
    /// leaves a tab at its stop.
    pub(crate) space: bool,
    /// True when the space survives the end of a line: a preserved space or a
    /// Unicode space separator, which `finish` never drops.
    pub(crate) keep: bool,
    /// True for a glue space (U+2007, U+202F), which forbids a break on both
    /// sides.
    pub(crate) glue: bool,
    /// True when the space hangs at the end of its line: it paints but takes
    /// no room in the line width, so alignment and justification ignore it.
    pub(crate) hang: bool,
    /// The control box this piece stands for, when it is a `textarea`.
    pub(crate) control: Option<Box<Control>>,
    /// The box this piece stands for, when it is an inline-block element.
    pub(crate) inline: Option<Box<InlineBox>>,
    /// Offset of the top of an inline-block box from the top of its line box,
    /// from `vertical-align`. Zero for everything else.
    pub(crate) dy: f32,
}

/// One line box.
#[derive(Clone, Debug, Default)]
pub(crate) struct Line {
    /// Glyphs and spaces of the line, in writing order.
    pub(crate) placed: Vec<Placed>,
    /// True when a `<br>` or a preserved line feed ends the line, so
    /// `text-align: justify` leaves it at the start edge.
    pub(crate) forced: bool,
    /// Width of the line content, in CSS pixels.
    pub(crate) width: f32,
    /// Height of the line box, in CSS pixels.
    pub(crate) height: f32,
    /// Room the line box grew above its baseline height, in CSS pixels.
    pub(crate) up: f32,
    /// Room the line box grew below its baseline height, in CSS pixels.
    pub(crate) down: f32,
    /// True when the line may wrap: a line of `white-space: pre` keeps its
    /// words together and may overflow beside a float instead of moving down.
    pub(crate) wraps: bool,
    /// Inline-level absolutely positioned boxes of the line, with the inline
    /// position where each stands.
    pub(crate) absolutes: Vec<(f32, zip_dom::NodeId)>,
}
