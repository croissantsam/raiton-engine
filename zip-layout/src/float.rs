//! Floating boxes: `float: left` and `float: right`.
//!
//! A float leaves the normal flow: it gives no height to its parent and no
//! place to the boxes after it. It sits at the inline start or the inline end
//! of the line where the flow would have put it, and it moves to the next band
//! down only when it does not fit beside the floats already there.
//!
//! Placement uses the margin box of the float, as CSS does, so a margin pushes
//! the next float away and a negative margin lets two floats overlap. A float
//! of zero width or zero height occupies no room, which is what an empty margin
//! box means. Text does not wrap beside a float yet, because the line boxes of
//! the text pass do not know the floats of their block.
//!
//! A box with `clear` moves below the bottom of the floats on the side it
//! names, before its own layout starts.

use crate::*;
use zip_style::{ComputedStyle, PropertyId};

/// The side a box floats to.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum Side {
    /// At the inline start, stacked from the left edge.
    Left,
    /// At the inline end, stacked from the right edge.
    Right,
}

/// The margin box of a float that the caller wants placed.
#[derive(Clone, Copy, Debug)]
pub(crate) struct Outer {
    /// Width of the margin box, margins included.
    pub(crate) width: f32,
    /// Height of the margin box, margins included.
    pub(crate) height: f32,
}

/// A float that is already placed, described by its margin box.
#[derive(Clone, Copy, Debug)]
struct Placed {
    /// The side the float sits on.
    side: Side,
    /// Left edge of the margin box.
    left: f32,
    /// Top edge of the margin box.
    top: f32,
    /// Right edge of the margin box.
    right: f32,
    /// Bottom edge of the margin box.
    bottom: f32,
}

impl Placed {
    /// Reports whether this float shares a band with a box at `top` of `height`.
    ///
    /// A box without height shares no band, so it never pushes a float down,
    /// and a float without height blocks nothing.
    fn shares(&self, top: f32, height: f32) -> bool {
        const EPSILON: f32 = 0.001;
        height > 0.0 && self.bottom - top > EPSILON && top + height - self.top > EPSILON
    }
}

/// The floats of one block container, in the order they were placed.
///
/// The list lives for the layout of one container, so a float of a child does
/// not move the boxes of the parent or of a sibling container.
#[derive(Debug, Default)]
pub(crate) struct Floats {
    placed: Vec<Placed>,
}

impl Floats {
    /// Returns an empty set of floats.
    pub(crate) fn new() -> Self {
        Self::default()
    }

    /// Returns one set that holds the floats of both sets.
    ///
    /// A block in normal flow shares the floats of the formatting context
    /// around it, so its own floats and the ancestor floats act together for
    /// clearance and for boxes that avoid floats.
    pub(crate) fn merged(&self, other: &Self) -> Self {
        let mut placed = self.placed.clone();
        placed.extend_from_slice(&other.placed);
        Self { placed }
    }

    /// Places one float and returns the left and top of its margin box.
    ///
    /// The band starts at `line_top`, which is where the flow stands when the
    /// float arrives. A float that does not fit beside the floats of that band
    /// moves down to the lowest bottom among them, and tries again.
    pub(crate) fn place(
        &mut self,
        side: Side,
        outer: Outer,
        line_top: f32,
        content: ContentRect,
    ) -> [f32; 2] {
        let mut top = line_top;
        // Rule 5: a float may not sit above an earlier float of the container.
        if let Some(highest) = self.placed.iter().map(|placed| placed.top).reduce(f32::max) {
            top = top.max(highest);
        }
        let mut left = match side {
            Side::Left => content.x,
            Side::Right => content.x + content.width - outer.width,
        };
        for _ in 0..32 {
            let candidate = self.candidate(side, outer.width, top, outer.height, content);
            if let Some(found) = self.fit(side, outer.width, top, outer.height, content, candidate)
            {
                left = found;
                break;
            }
            // The float does not fit beside the floats of this band. It moves
            // under them. When no float shares the band, it stays at the
            // candidate position, which may overhang the containing block.
            match self.lowest(top, outer.height) {
                Some(next) if next > top => top = next,
                _ => {
                    left = candidate;
                    break;
                }
            }
        }
        self.placed.push(Placed {
            side,
            left,
            top,
            right: left + outer.width,
            bottom: top + outer.height,
        });
        [left, top]
    }

    /// Returns the left edge of the margin box of a float, or `None` when the
    /// band has no room for it.
    ///
    /// A left float starts at the inline start of the band and steps past every
    /// float it overlaps, a right float starts at the inline end and steps the
    /// other way. A float that leaves the band, or that overhangs the inline
    /// start or the inline end, moves down instead. A float wider than the
    /// whole band overhangs the inline end, as CSS allows.
    fn candidate(
        &self,
        side: Side,
        width: f32,
        top: f32,
        height: f32,
        content: ContentRect,
    ) -> f32 {
        const EPSILON: f32 = 0.001;
        let mut left = match side {
            Side::Left => content.x,
            Side::Right => content.x + content.width - width,
        };
        for _ in 0..16 {
            let Some(placed) = self.placed.iter().find(|placed| {
                placed.shares(top, height)
                    && left + width - placed.left > EPSILON
                    && placed.right - left > EPSILON
            }) else {
                break;
            };
            left = match side {
                Side::Left => placed.right,
                Side::Right => placed.left - width,
            };
        }
        left
    }

    /// Returns whether `left` is a place the float may occupy.
    fn fit(
        &self,
        side: Side,
        width: f32,
        top: f32,
        height: f32,
        content: ContentRect,
        left: f32,
    ) -> Option<f32> {
        const EPSILON: f32 = 0.001;
        let start = match side {
            Side::Left => content.x,
            Side::Right => content.x + content.width - width,
        };
        let blocked = (left - start).abs() > EPSILON
            || self.placed.iter().any(|placed| {
                placed.shares(top, height)
                    && left + width - placed.left > EPSILON
                    && placed.right - left > EPSILON
            });
        let inside =
            left + EPSILON >= content.x && left + width - EPSILON <= content.x + content.width;
        // A float that finds no float in its way stays at its start edge, even
        // when it overhangs a containing block that is narrower than itself.
        (!blocked || inside).then_some(left)
    }

    /// Returns the lowest bottom among the floats that share the band at `top`.
    fn lowest(&self, top: f32, height: f32) -> Option<f32> {
        self.placed
            .iter()
            .filter(|placed| placed.shares(top, height))
            .map(|placed| placed.bottom)
            .reduce(f32::max)
    }

    /// Returns the margin boxes of the placed floats, in the order they were
    /// placed: `true` for a left float and `false` for a right float, then
    /// `left`, `top`, `right` and `bottom` in viewport pixels.
    pub(crate) fn rects(&self) -> Vec<(bool, f32, f32, f32, f32)> {
        self.placed
            .iter()
            .map(|placed| {
                (
                    placed.side == Side::Left,
                    placed.left,
                    placed.top,
                    placed.right,
                    placed.bottom,
                )
            })
            .collect()
    }

    /// Returns the free inline space of a block at `top`: its left edge and its
    /// width.
    ///
    /// Text does not wrap beside a float yet, so the caller shrinks the whole
    /// text of the block to the room the floats of the first band leave. A
    /// float that starts at the inline start takes the left room, one that ends
    /// at the inline end takes the right room.
    pub(crate) fn free(&self, top: f32, content: ContentRect) -> (f32, f32) {
        const EPSILON: f32 = 0.5;
        let mut left = content.x;
        let mut right = content.x + content.width;
        for placed in &self.placed {
            if !placed.shares(top, 1.0) {
                continue;
            }
            if placed.left - content.x < EPSILON && placed.right > left {
                left = placed.right;
            }
            if content.x + content.width - placed.right < EPSILON && placed.left < right {
                right = placed.left;
            }
        }
        (left, (right - left).max(0.0))
    }

    /// Returns the edge below which a box with `clear` must start, when one of
    /// the floats on its side reaches past `top`.
    ///
    /// The edge is the lowest bottom among those floats, so a box clears every
    /// float it names at once. `None` means no float on that side is in the
    /// way, and the box keeps its place.
    pub(crate) fn clearance(&self, clear: Clear, top: f32) -> Option<f32> {
        const EPSILON: f32 = 0.001;
        self.placed
            .iter()
            .filter(|placed| clear.holds(placed.side) && placed.bottom - top > EPSILON)
            .map(|placed| placed.bottom)
            .reduce(f32::max)
    }

    /// Returns the lowest bottom edge of every float, in viewport pixels.
    ///
    /// A formatting context that holds floats uses this to size its automatic
    /// height, including the bottom margin of each float margin box.
    pub(crate) fn extent(&self) -> Option<f32> {
        self.placed
            .iter()
            .map(|placed| placed.bottom)
            .reduce(f32::max)
    }

    /// Returns the first free point for a zero-width formatting context at or
    /// below `top`, with the height the box occupies.
    ///
    /// The scan tries `top` and then each float bottom above it. In a band,
    /// the floats that touch the inline start or end edges leave the interval
    /// between them free; a zero-width box fits at its left edge when the
    /// interval is not negative.
    pub(crate) fn place_zero_width(
        &self,
        top: f32,
        height: f32,
        content: ContentRect,
    ) -> Option<[f32; 2]> {
        const EPSILON: f32 = 0.5;
        let mut candidates = vec![top];
        for placed in &self.placed {
            if placed.bottom > top + 0.001 {
                candidates.push(placed.bottom);
            }
        }
        candidates.sort_by(|a, b| a.total_cmp(b));
        candidates.dedup_by(|a, b| (*a - *b).abs() <= 0.001);
        for y in candidates {
            let band = height.max(1.0);
            let mut left = content.x;
            let mut right = content.x + content.width;
            for placed in &self.placed {
                if !placed.shares(y, band) {
                    continue;
                }
                if placed.left - content.x < EPSILON && placed.right > left {
                    left = placed.right;
                }
                if content.x + content.width - placed.right < EPSILON && placed.left < right {
                    right = placed.left;
                }
            }
            if right - left >= -0.01 {
                return Some([left, y]);
            }
        }
        None
    }

    /// Returns the lowest bottom among the floats that a box would overlap.
    ///
    /// A box that establishes its own block formatting context, such as one
    /// with `overflow` other than `visible`, must start below the floats that
    /// share its band and cross its width. `None` means it overlaps none.
    pub(crate) fn avoid(&self, left: f32, right: f32, top: f32, height: f32) -> Option<f32> {
        const EPSILON: f32 = 0.001;
        self.placed
            .iter()
            .filter(|placed| {
                let overlaps = if right > left {
                    placed.right - left > EPSILON && right - placed.left > EPSILON
                } else {
                    placed.left - EPSILON <= left && left <= placed.right + EPSILON
                };
                placed.shares(top, height) && overlaps
            })
            .map(|placed| placed.bottom)
            .reduce(f32::max)
    }
}

/// The sides a box keeps clear of floats.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum Clear {
    /// The box sits beside the floats.
    None,
    /// The box starts below every left float.
    Left,
    /// The box starts below every right float.
    Right,
    /// The box starts below every float.
    Both,
}

impl Clear {
    /// Reports whether this clearance moves a float on `side` below.
    fn holds(self, side: Side) -> bool {
        match self {
            Self::None => false,
            Self::Both => true,
            Self::Left => side == Side::Left,
            Self::Right => side == Side::Right,
        }
    }
}

/// Reads the side a box keeps clear of floats, or `None`.
pub(crate) fn clear(style: Option<&ComputedStyle<'_>>) -> Clear {
    let Some(style) = style else {
        return Clear::None;
    };
    match style.get(PropertyId::Clear) {
        value if value.eq_ignore_ascii_case("left") => Clear::Left,
        value if value.eq_ignore_ascii_case("right") => Clear::Right,
        value if value.eq_ignore_ascii_case("both") => Clear::Both,
        _ => Clear::None,
    }
}

/// Reports whether a box takes part in a block container as a block.
///
/// `flow-root` is a block box that also establishes its own formatting
/// context, and the crate lays it out as a block.
pub(crate) fn block_level(style: Option<&ComputedStyle<'_>>) -> bool {
    style.is_some_and(|style| {
        let display = style.get(PropertyId::Display);
        display.eq_ignore_ascii_case("flow-root") || display.eq_ignore_ascii_case("run-in")
    })
}

/// Reports whether a box establishes its own block formatting context.
///
/// Such a box avoids the floats beside it instead of overlapping them. The two
/// forms this slice reads are an `overflow` other than `visible` and the
/// `flow-root` display.
pub(crate) fn establishes(style: Option<&ComputedStyle<'_>>) -> bool {
    let Some(style) = style else {
        return false;
    };
    let overflow = style.get(PropertyId::Overflow);
    let clips = !overflow.is_empty() && !overflow.eq_ignore_ascii_case("visible");
    if clips {
        return true;
    }
    let display = style.get(PropertyId::Display);
    display.eq_ignore_ascii_case("flow-root")
        || display.eq_ignore_ascii_case("table-cell")
        || display.eq_ignore_ascii_case("table-caption")
}

/// Reads the side a box floats to in the writing mode of its containing
/// block, or `None` when it is in the flow.
///
/// The line sides follow the writing mode and direction of the containing
/// block, not of the float itself.
pub(crate) fn side_in(
    style: Option<&ComputedStyle<'_>>,
    containing: Option<&ComputedStyle<'_>>,
) -> Option<Side> {
    let base = side_of(style)?;
    let Some(containing) = containing else {
        return Some(base);
    };
    Some(swap_for_writing_mode(base, containing))
}

/// Swaps left and right in a vertical writing mode with right-to-left inline
/// direction, where the physical line sides are mirrored.
fn swap_for_writing_mode(side: Side, style: &ComputedStyle<'_>) -> Side {
    let writing = style.get(PropertyId::WritingMode);
    let vertical = matches!(
        writing.trim().to_ascii_lowercase().as_str(),
        "vertical-rl" | "vertical-lr" | "sideways-rl" | "sideways-lr"
    );
    let rtl = style
        .get(PropertyId::Direction)
        .trim()
        .eq_ignore_ascii_case("rtl");
    if vertical && rtl {
        match side {
            Side::Left => Side::Right,
            Side::Right => Side::Left,
        }
    } else {
        side
    }
}

/// Reads the physical side named by `float`, or `None` when not floated.
fn side_of(style: Option<&ComputedStyle<'_>>) -> Option<Side> {
    let style = style?;
    let value = style.get(PropertyId::Float);
    if value.eq_ignore_ascii_case("left") || value.eq_ignore_ascii_case("inline-start") {
        Some(Side::Left)
    } else if value.eq_ignore_ascii_case("right") || value.eq_ignore_ascii_case("inline-end") {
        Some(Side::Right)
    } else {
        None
    }
}

/// Reads the side a box floats to, or `None` when it is in the flow.
pub(crate) fn side(style: Option<&ComputedStyle<'_>>) -> Option<Side> {
    let style = style?;
    let value = style.get(PropertyId::Float);
    let side = if value.eq_ignore_ascii_case("left") || value.eq_ignore_ascii_case("inline-start") {
        Side::Left
    } else if value.eq_ignore_ascii_case("right") || value.eq_ignore_ascii_case("inline-end") {
        Side::Right
    } else {
        return None;
    };
    // In a vertical writing mode with right-to-left inline direction the line
    // sides swap: `float: right` sits on the physical left side.
    let writing = style.get(PropertyId::WritingMode);
    let vertical = matches!(
        writing.trim().to_ascii_lowercase().as_str(),
        "vertical-rl" | "vertical-lr" | "sideways-rl" | "sideways-lr"
    );
    let rtl = style
        .get(PropertyId::Direction)
        .trim()
        .eq_ignore_ascii_case("rtl");
    if vertical && rtl {
        Some(match side {
            Side::Left => Side::Right,
            Side::Right => Side::Left,
        })
    } else {
        Some(side)
    }
}

/// Returns one margin of a float in CSS pixels, negative values included.
///
/// A float keeps its negative margins: they let two floats overlap, which the
/// tests of `css/CSS2/floats` cover. `auto` counts as zero on a float.
pub(crate) fn margin(style: Option<&ComputedStyle<'_>>, property: PropertyId, base: f32) -> f32 {
    match length(style, property) {
        Some(Length::Auto) | None => 0.0,
        Some(declared) => declared.resolve(base).unwrap_or(0.0),
    }
}
