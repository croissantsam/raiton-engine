//! The items of a flex container: their collection and their outer sizes.

use crate::*;
use zip_dom::{Document, NodeId};
use zip_style::{ComputedStyle, PropertyId};

mod collect;
mod minimum;
mod replaced;
mod sizing;

pub(super) use collect::collect;
pub(super) use sizing::{
    aspect_height_floor, clamp_item_main, cross_outer, main_size, outer_height, row_outer,
    vertical_outer,
};

/// One item of the container, with what the placement needs.
#[derive(Clone, Copy, Debug)]
pub(super) struct Item {
    /// The element.
    pub(super) node: NodeId,
    /// Its horizontal metrics against the container content width.
    pub(super) metrics: Horizontal,
    /// Content width the item takes on the main axis.
    pub(super) main: f32,
    /// Content height the item declares, when it declares one.
    pub(super) declared_height: Option<Length>,
    /// The extra content width that `flex-grow` shares.
    pub(super) grow: f32,
    /// The factor `flex-shrink` uses to take space back.
    pub(super) shrink: f32,
    /// The automatic minimum size of the item on the main axis.
    pub(super) minimum: f32,
    /// True when `visibility: collapse` removes the item from the main axis.
    pub(super) collapsed: bool,
    /// True when the item is a replaced image or inline SVG.
    pub(super) replaced: bool,
    /// True when the item declares no width, so it takes a share of the space.
    pub(super) automatic: bool,
    /// True when the item has an `auto` margin on the main axis of a row.
    pub(super) auto_left: bool,
    /// True when the item has an `auto` margin on the far side of a row.
    pub(super) auto_right: bool,
    /// True when the item has an `auto` margin above it.
    pub(super) auto_top: bool,
    /// True when the item has an `auto` margin below it.
    pub(super) auto_bottom: bool,
    /// Box numbers this item owns, for a later shift.
    pub(super) start: usize,
    /// First run of this item, for a later shift.
    pub(super) run: usize,
    /// Height the item used.
    pub(super) height: f32,
    /// Main size imposed on the item on the vertical axis of a column.
    pub(super) main_height: Option<f32>,
    /// Upper limit of the main height, from `max-height: min-content`.
    pub(super) max_main: Option<f32>,
    /// Main-axis minimum from a keyword `min-width`, in content pixels.
    pub(super) keyword_min: Option<f32>,
    /// Main-axis maximum from a keyword `max-width`, in content pixels.
    pub(super) keyword_max: Option<f32>,
}

/// Reports whether the minimum height of an item is the automatic one.
fn min_height_auto(style: Option<&ComputedStyle<'_>>) -> bool {
    style.is_none_or(|style| {
        let text = style.get(PropertyId::MinHeight).trim();
        text.is_empty()
            || text.eq_ignore_ascii_case("auto")
            || text.eq_ignore_ascii_case("min-content")
            || text.eq_ignore_ascii_case("max-content")
            || text.eq_ignore_ascii_case("fit-content")
    })
}

/// Reports whether the minimum size of an item is the automatic one.
fn min_width_auto(style: Option<&ComputedStyle<'_>>) -> bool {
    style.is_none_or(|style| {
        let text = style.get(PropertyId::MinWidth).trim();
        text.is_empty() || text.eq_ignore_ascii_case("auto")
    })
}

/// Reports whether an item uses its content-based automatic minimum size.
///
/// The minimum applies when both overflow axes are `visible` or `clip`; any
/// other value makes the automatic minimum size zero.
fn automatic_minimum(style: Option<&ComputedStyle<'_>>) -> bool {
    let Some(style) = style else {
        return true;
    };
    let free = |text: &str| {
        let text = text.trim();
        text.is_empty() || text.eq_ignore_ascii_case("visible") || text.eq_ignore_ascii_case("clip")
    };
    free(style.get(PropertyId::Overflow)) && free(style.get(PropertyId::OverflowY))
}

/// Reads `order` of one flex item; a value the reader does not know is zero.
fn order(style: Option<&ComputedStyle<'_>>) -> i32 {
    style
        .and_then(|style| style.get(PropertyId::Order).trim().parse::<i32>().ok())
        .unwrap_or(0)
}

/// Returns the first baseline of one laid-out item, from its box top.
///
/// The baseline is the baseline of the first text run of the item; an item
/// without text uses its bottom edge.
pub(super) fn baseline_in_box(flow: &Flow<'_>, item: &Item, end: (usize, usize)) -> f32 {
    let Some(block) = flow.boxes.get(item.start) else {
        return 0.0;
    };
    let box_top = block.y;
    let run_end = end.1.max(item.run);
    let runs = flow.runs.get(item.run..run_end).unwrap_or(&[]);
    if let Some(run) = runs.iter().find(|run| run.height > 0.0 && run.width > 0.0) {
        let ratio = run
            .glyph
            .map_or(0.8_f32, |glyph| flow.fonts.ascent_ratio(glyph.font));
        return (run.y - box_top) + run.height * ratio;
    }
    // A nested block may emit its runs outside the item's own slice, or the
    // line pass may join adjacent items into one run. Take the first run that
    // overlaps this item's box on both axes, which gives the line baseline
    // instead of the bottom edge.
    let width = flow.boxes.get(item.start).map_or(0.0, |block| block.width);
    if let Some(run) = flow.runs.iter().find(|run| {
        run.height > 0.0
            && run.width > 0.0
            && run.y >= box_top - 0.5
            && run.y < box_top + block.height + 0.5
            && run.x < block.x + width + 0.5
            && run.x + run.width > block.x - 0.5
    }) {
        let ratio = run
            .glyph
            .map_or(0.8_f32, |glyph| flow.fonts.ascent_ratio(glyph.font));
        return (run.y - box_top) + run.height * ratio;
    }
    block.height
}

/// Reports whether one margin is `auto`, which takes the free space.
pub(super) fn is_auto(style: Option<&ComputedStyle<'_>>, property: PropertyId) -> bool {
    matches!(length(style, property), Some(Length::Auto))
}

/// Reports whether a child of a flex container is an item.
///
/// CSS blockifies every child of a flex container, so an element needs no
/// `display: block` here, unlike a block child. Text is not an item: the text of
/// the container is laid out by its own pass, after the items.
fn is_item(document: &Document, node: NodeId) -> bool {
    const SILENT: [&str; 8] = [
        "script", "style", "template", "noscript", "title", "head", "link", "meta",
    ];
    let Some(element) = document
        .node(node)
        .and_then(|node| node.data().as_element())
    else {
        return false;
    };
    let name = element.qualified_name();
    !SILENT.iter().any(|tag| tag.eq_ignore_ascii_case(&name))
}
