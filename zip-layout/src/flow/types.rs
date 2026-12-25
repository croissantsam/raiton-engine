//! Types shared by the block flow passes.

use crate::*;

/// The rectangle that an absolutely positioned box places itself against.
///
/// It is the padding box of the nearest positioned ancestor, or the viewport
/// when there is none. The height is `None` while the box below is still being
/// laid out, so a `bottom` offset against it counts as `auto`.
#[derive(Clone, Copy, Debug)]
pub(crate) struct Containing {
    /// Left edge of the containing block, in viewport coordinates.
    pub(crate) x: f32,
    /// Top edge of the containing block, in viewport coordinates.
    pub(crate) y: f32,
    /// Width of the containing block, in CSS pixels.
    pub(crate) width: f32,
    /// Height of the containing block, when it is definite.
    pub(crate) height: Option<f32>,
    /// The box that owns the containing block.
    pub(crate) owner: ContainingBlock,
}

/// The boxes and the text runs of the page being laid out.
///
/// The two travel together because one shift moves both: a relative box
/// displaces its text with it, and so does an absolutely positioned one.
pub(crate) struct Flow<'a> {
    /// Block boxes, in paint order.
    pub(crate) boxes: &'a mut Vec<BlockBox>,
    /// Text runs, in paint order.
    pub(crate) runs: &'a mut Vec<TextRun>,
    /// Gap rules to paint, in paint order. The flex pass adds to it.
    pub(crate) rules: &'a mut Vec<Rule>,
    /// True when side borders of positioned boxes paint, which is off while
    /// grid and multicol gap rules are not painted yet.
    pub(crate) side_borders: bool,
    /// True when positioned boxes with no negative `z-index` paint after the
    /// in-flow boxes. Multicol pages keep their DOM paint order because their
    /// layout is not painted yet.
    pub(crate) defer_absolute: bool,
    /// Size of the viewport, which `vw`, `vh`, `vmin` and `vmax` resolve
    /// against.
    pub(crate) viewport: zip_base::ViewportSize,
    /// Fonts the page draws text with.
    pub(crate) fonts: &'a FontSet,
    /// Decoded size of every image resource of the page, by URL.
    pub(crate) image_sizes: &'a std::collections::HashMap<String, crate::ImageSize>,
    /// URLs of the images the layout placed, in index order.
    pub(crate) image_urls: &'a mut Vec<String>,
    /// Painted SVG shapes of the page, in paint order.
    pub(crate) svg: &'a mut Vec<SvgShape>,
    /// The `line-clamp` scope of the block being laid out, when one is open.
    pub(crate) clamp: ClampFlow,
    /// Static positions of inline-level absolute boxes, by node, in viewport
    /// pixels. The inline pass fills it before the absolute boxes place
    /// themselves.
    pub(crate) static_positions: Vec<(zip_dom::NodeId, f32, f32)>,
}

/// The state of one `line-clamp` scope during layout.
///
/// A clamped block is laid out twice when it overflows: first in `Count` to
/// find how many lines its subtree holds, then in `Apply` to keep only the
/// lines before the clamp point. A box out of the scope (an independent
/// formatting context, a float or a positioned box) suspends the state.
#[derive(Clone, Default)]
pub(crate) enum ClampMode {
    /// No clamp scope is open.
    #[default]
    None,
    /// Lines are added to `ClampFlow::counted` and no clamp applies yet.
    Count,
    /// `remaining` lines are kept; the rest of the scope is hidden.
    Apply {
        /// Lines still kept before the clamp point.
        remaining: usize,
        /// The ellipsis text, or `None` for `no-ellipsis`.
        ellipsis: Option<String>,
    },
    /// The scope does not reach the box being laid out.
    Suspended,
}

/// The `line-clamp` state carried by the layout flow.
#[derive(Default)]
pub(crate) struct ClampFlow {
    /// What the current scope asks of the boxes it reaches.
    pub(crate) mode: ClampMode,
    /// Lines counted by a `Count` pass.
    pub(crate) counted: usize,
}

impl ClampFlow {
    /// Reports whether the mode keeps the content and hides what comes next.
    pub(crate) fn exhausted(&self) -> bool {
        matches!(self.mode, ClampMode::Apply { remaining: 0, .. })
    }
}

/// The box and place of one block layout pass.
#[derive(Clone, Copy)]
pub(crate) struct BlockPlace {
    /// Top edge of the border box.
    pub(crate) border_top: f32,
    /// The content box of the parent.
    pub(crate) parent: ContentRect,
    /// The box that owns the containing block.
    pub(crate) containing: Containing,
}

/// Imposed content width and border-box height of a block box.
#[derive(Clone, Copy)]
pub(crate) struct BlockSize {
    /// Imposed content width, when some.
    pub(crate) width: Option<f32>,
    /// Imposed border-box height, when some.
    pub(crate) height: Option<f32>,
}
