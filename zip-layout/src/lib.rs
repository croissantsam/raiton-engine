//! Block layout of the Zip web engine, first slice.
//!
//! Two kinds of box exist: the `body` element and every block descendant below
//! it. Width, height, margins, padding and borders come from the `<style>`
//! sheets of the document when they declare a pixel length, and from the user
//! agent rules otherwise: an 8 pixel margin on each side of the body, a size
//! that the viewport leaves, and no margin on a descendant. A `div` is a block
//! box; any other element takes the initial `display: inline` and gets no box
//! yet.
//!
//! A box is a border box: it covers the content, the padding and the border on
//! each side. A declared `width` and `height` are the content size, as CSS says,
//! so the border box is larger by the padding and the two borders. The border
//! is uniform: when the four sides differ, the top side wins. It exists only
//! when `border-style` is neither `none` nor `hidden` and the width is positive,
//! and a `currentcolor` border takes the computed `color` of the element.
//!
//! A block with `height: auto` takes its content height: the lines of its own
//! inline content, then the sum of its block children, each with its top and
//! bottom margin, plus its vertical padding and borders. Margins collapse
//! between adjacent siblings, where the larger of the bottom and the top margin
//! wins, and between a parent and its first child, when the parent has no
//! border and no padding on that side. The bottom margin of a last child does
//! not collapse with the parent bottom margin yet.
//!
//! The inline content of a block is laid out in Ahem metrics, in `text.rs`. Ahem
//! is the test font of WPT: a glyph is a filled square of the font size and a
//! space is empty, so no font file is read. White space is collapsed as
//! `white-space` says, a word that does not fit starts a new line, `line-height`
//! sizes the line box, `text-align` shifts the line, and the glyphs leave as
//! [`TextRun`]s that the painter fills. The text of a block follows its block
//! children, which is exact while a block child starts every content group.
//!
//! A length may be a pixel value, a percentage or `auto`. A percentage of a
//! `width`, of a `margin-*` or of a `padding-*` resolves against the width of
//! the containing block content box, and a percentage of a `height` against the
//! height of that box, which must be definite. `auto` on a horizontal margin
//! centres a box of declared width in its containing block; it counts as zero
//! on a vertical margin, and on a box whose width is also `auto`.
//!
//! `position` moves a box in three ways. `relative` keeps the box in the flow
//! and shifts it, with its whole subtree, by `top` or `left` (`bottom` and
//! `right` shift it the other way). `absolute` and `fixed` take the box out of
//! the flow: it gives no height to its parent and no place to its siblings, and
//! it places itself against the padding box of its nearest positioned ancestor,
//! or against the viewport when there is none. `static` is the flow itself, and
//! `sticky` behaves as `static` because there is no scroll yet.
//!
//! `zip-style` has no user agent origin, so the initial `0px` of a margin
//! cannot be told apart from a declared zero. A zero margin therefore counts as
//! undeclared and gets the 8 pixel default on the body. The `margin`, `padding`
//! and `background` shorthands are expanded by `zip-style`; the `border`
//! shorthand is up to it too.
//!
//! This crate produces geometry only. Turning a box into pixels is the job of
//! the painter, which lives in `zip-paint`.

#![forbid(unsafe_code)]

mod absolute;
mod aspect;
mod clip;
mod color;
mod corner;
mod flex;
mod flex_style;
mod float;
mod flow;
mod font;
mod grid;
mod grid_style;
mod image;
mod length;
mod margin;
mod multicol;
mod offset;
mod page;
mod shadow;
mod shift;
mod style;
mod svg;
mod table;
mod text;
mod transform;
mod types;
mod woff;

pub use color::{Gradient, GradientStop, Radial, WideChannels};
pub use font::FontSet;
pub use page::{ImageSize, layout_page, layout_page_with_animations, layout_page_with_images};
pub use svg::SvgAnimations;
pub use types::{
    BODY_MARGIN, Background, BlendMode, BlockBox, BorderStyle, BoxShadow, Clip, ContainingBlock,
    CornerShape, Decoration, FilterOp, Glyph, ImageLayer, ImageRendering, InlinePaint, Layout,
    LineCap, LineJoin, MAX_CLIP_POINTS, ObjectFit, Outline, Rule, SvgForeign, SvgGradient,
    SvgGroup, SvgImage, SvgMask, SvgPattern, SvgPatternRect, SvgShape, SvgStop, TextRun, Transform,
    TransformBox,
};

pub(crate) use absolute::layout_absolute;
pub(crate) use clip::clip_path;
pub(crate) use corner::corner_shape;
pub(crate) use flow::*;
pub(crate) use image::*;
pub(crate) use length::*;
pub(crate) use margin::*;
pub(crate) use offset::Place;
pub(crate) use shift::{clip_runs, relative_delta, shift, shift_runs};
pub(crate) use style::*;

pub(crate) use zip_base::ViewportSize;
pub(crate) use zip_dom::{Document, NodeId};
pub(crate) use zip_style::{ComputedStyle, PropertyId};
