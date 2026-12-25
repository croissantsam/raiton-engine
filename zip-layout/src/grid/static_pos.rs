//! Static-position alignment of an absolutely positioned grid child.

use crate::grid_style::{self, Align};
use zip_style::{ComputedStyle, PropertyId};

/// The writing modes and directions of a grid container and its item.
#[derive(Clone, Copy)]
pub(super) struct Directions {
    /// True when the container uses a vertical writing mode.
    pub(super) container_vertical: bool,
    /// True when the container block axis starts on its right side.
    pub(super) container_block_right: bool,
    /// True when the container runs right to left.
    pub(super) container_rtl: bool,
    /// True when the item uses a vertical writing mode.
    pub(super) item_vertical: bool,
    /// True when the item block axis starts on its right side.
    pub(super) item_block_right: bool,
    /// True when the item runs right to left.
    pub(super) item_rtl: bool,
}

/// Reads the alignment of an absolutely positioned box on one physical axis.
///
/// Returns the logical alignment along the axis, its `safe` flag and whether
/// the axis starts on its low physical side. `axis_vertical` says whether the
/// physical axis is the vertical one; the property tells which logical axis it
/// belongs to.
pub(super) fn abspos_axis(
    style: Option<&ComputedStyle<'_>>,
    property: PropertyId,
    fallback: grid_style::Alignment,
    axis_vertical: bool,
    directions: Directions,
) -> (Align, bool, bool) {
    let Directions {
        container_vertical,
        container_block_right,
        container_rtl,
        item_vertical,
        item_block_right,
        item_rtl,
    } = directions;
    let inline_axis = property == PropertyId::JustifySelf;
    let horizontal_axis = !axis_vertical;
    let start_low = if inline_axis {
        !container_rtl
    } else if horizontal_axis {
        !container_block_right
    } else {
        true
    };
    let item_start_low = if horizontal_axis {
        if item_vertical {
            !item_block_right
        } else {
            !item_rtl
        }
    } else if item_vertical {
        !item_rtl
    } else {
        true
    };
    let text = style.map_or("", |style| style.get(property));
    let mut words = text.split_whitespace();
    let first = words.next().unwrap_or("");
    let mut safe = false;
    let mut value_words: Vec<&str> = Vec::new();
    if first.eq_ignore_ascii_case("safe") {
        safe = true;
        value_words.extend(words);
    } else if first.eq_ignore_ascii_case("unsafe") {
        value_words.extend(words);
    } else {
        value_words.push(first);
        value_words.extend(words);
    }
    let value = value_words.join(" ");
    let side = |low: bool| if low { Align::Start } else { Align::End };
    let align = if value.is_empty() || value.eq_ignore_ascii_case("auto") {
        safe = fallback.safe;
        if matches!(
            fallback.align,
            Align::Stretch | Align::Baseline | Align::LastBaseline
        ) {
            Align::Start
        } else {
            fallback.align
        }
    } else if value.eq_ignore_ascii_case("center") {
        Align::Center
    } else if value.eq_ignore_ascii_case("normal")
        || value.eq_ignore_ascii_case("stretch")
        || value.eq_ignore_ascii_case("start")
        || value.eq_ignore_ascii_case("flex-start")
        || value.eq_ignore_ascii_case("baseline")
        || value.eq_ignore_ascii_case("first baseline")
    {
        Align::Start
    } else if value.eq_ignore_ascii_case("end")
        || value.eq_ignore_ascii_case("flex-end")
        || value.eq_ignore_ascii_case("last baseline")
    {
        Align::End
    } else if value.eq_ignore_ascii_case("self-start") {
        side(item_start_low == start_low)
    } else if value.eq_ignore_ascii_case("self-end") {
        side(item_start_low != start_low)
    } else if value.eq_ignore_ascii_case("left") {
        if !inline_axis || container_vertical {
            Align::Start
        } else {
            side(start_low)
        }
    } else if value.eq_ignore_ascii_case("right") {
        if !inline_axis {
            Align::Start
        } else if container_vertical {
            Align::End
        } else {
            side(!start_low)
        }
    } else {
        Align::Start
    };
    (align, safe, start_low)
}

/// The static-position and containing ranges of one aligned axis.
#[derive(Clone, Copy)]
pub(super) struct StaticRange {
    /// Start of the static-position rectangle.
    pub(super) spr0: f32,
    /// End of the static-position rectangle.
    pub(super) spr1: f32,
    /// Start of the containing block along the axis.
    pub(super) cb0: f32,
    /// End of the containing block along the axis, when definite.
    pub(super) cb1: Option<f32>,
}

/// How an absolutely positioned box aligns in its static-position rectangle.
#[derive(Clone, Copy)]
pub(super) struct AxisAlignment {
    /// The alignment value.
    pub(super) align: Align,
    /// True when the alignment is `safe`.
    pub(super) safe: bool,
    /// Size of the box margin box along the axis.
    pub(super) size: f32,
    /// True when the axis starts on its low physical side.
    pub(super) start_low: bool,
}

/// Computes the physical margin-box start of a statically aligned box.
///
/// The static-position rectangle `[spr0, spr1]` and the original containing
/// block `[cb0, cb1]` first give an inset-modified containing block, as CSS
/// Position §3.5.1 does; the box then aligns inside it. A `safe` box that
/// overflows that rectangle falls back to its start edge.
pub(super) fn aligned_axis_position(range: StaticRange, alignment: AxisAlignment) -> f32 {
    let StaticRange {
        spr0,
        spr1,
        cb0,
        cb1,
    } = range;
    let AxisAlignment {
        align,
        safe,
        size,
        start_low,
    } = alignment;
    let spr_size = (spr1 - spr0).max(0.0);
    let place = |free: f32| -> f32 {
        let offset = match align {
            Align::Center => free / 2.0,
            Align::End => free,
            Align::Start | Align::Stretch | Align::Baseline | Align::LastBaseline => 0.0,
        };
        if start_low {
            spr0 + offset
        } else {
            spr1 - offset - size
        }
    };
    let Some(cb1) = cb1 else {
        if safe && size > spr_size + 0.001 {
            return if start_low { spr0 } else { spr1 - size };
        }
        return place(spr_size - size);
    };
    let cb_size = (cb1 - cb0).max(0.0);
    let (spr_u0, spr_u1) = if start_low {
        (spr0 - cb0, spr1 - cb0)
    } else {
        (cb1 - spr1, cb1 - spr0)
    };
    let center = (spr_u0 + spr_u1) / 2.0;
    let (imcb0, imcb1) = match align {
        Align::Start | Align::Stretch | Align::Baseline | Align::LastBaseline => (spr_u0, cb_size),
        Align::End => (0.0, spr_u1),
        Align::Center => {
            let start_distance = center.abs();
            let end_distance = (cb_size - center).abs();
            if start_distance <= end_distance {
                (0.0, 2.0 * start_distance)
            } else {
                (cb_size - 2.0 * end_distance, cb_size)
            }
        }
    };
    let imcb_size = (imcb1 - imcb0).max(0.0);
    let target = if safe && size > imcb_size + 0.001 {
        imcb0
    } else {
        match align {
            Align::Start | Align::Stretch | Align::Baseline | Align::LastBaseline => imcb0,
            Align::End => imcb1 - size,
            Align::Center => (imcb0 + imcb1) / 2.0 - size / 2.0,
        }
    };
    if start_low {
        cb0 + target
    } else {
        cb1 - target - size
    }
}
