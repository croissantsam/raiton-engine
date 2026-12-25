//! The boxes a page hands to the painter.
//!
//! A box is a border box with its background, its border, its corner radius,
//! its gradient, its shadow and its outline. A run is one stretch of Ahem text.
//! The types carry geometry only; no function of this module reads a document.

mod box_model;
mod layout;
mod scale;
mod text;

pub use box_model::{
    BODY_MARGIN, Background, BlendMode, BlockBox, BoxShadow, Clip, ContainingBlock, CornerShape,
    FilterOp, ImageLayer, ImageRendering, MAX_CLIP_POINTS, ObjectFit, Outline, Rule, Transform,
    TransformBox,
};
pub use layout::{
    Layout, LineCap, LineJoin, SvgForeign, SvgGradient, SvgGroup, SvgImage, SvgMask, SvgPattern,
    SvgPatternRect, SvgShape, SvgStop,
};
pub use text::{BorderStyle, Decoration, Glyph, InlinePaint, TextRun};
