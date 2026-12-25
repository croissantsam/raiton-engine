//! `position-area` selection and placement of a positioned box.

use super::lookup::{find_node, first_anchor, position_anchor};
use super::measure::measure;
use crate::*;
use zip_dom::{Document, NodeId};
use zip_style::{ComputedStyle, ComputedStyles, PropertyId};

/// The containing block and default alignment of a `position-area` box.
#[derive(Clone, Copy, Debug)]
pub(in crate::absolute) struct Area {
    x: f32,
    y: f32,
    width: f32,
    height: f32,
    anchor_center: [f32; 2],
    rows: (usize, usize),
    cols: (usize, usize),
    rtl: bool,
    /// Bounds of the containing block that auto safety keeps the box in.
    clip: Option<[f32; 4]>,
}

/// Which edge or center an aligned box uses in one axis.
#[derive(Clone, Copy)]
enum Align {
    Start,
    Center,
    End,
    AnchorCenter,
}

/// Maps one axis of a `position-area` keyword to a track range.
fn tracks(word: &str, vertical: bool, rtl: bool) -> Option<(usize, usize)> {
    let lower = word.to_ascii_lowercase();
    let flip = rtl && !vertical;
    let side = |start: usize, end: usize| -> Option<(usize, usize)> {
        if flip {
            Some((2 - end, 2 - start))
        } else {
            Some((start, end))
        }
    };
    match lower.as_str() {
        "center" => Some((1, 1)),
        "span-all" => Some((0, 2)),
        "top" | "y-start" if vertical => Some((0, 0)),
        "bottom" | "y-end" if vertical => Some((2, 2)),
        "span-top" | "span-y-start" if vertical => Some((0, 1)),
        "span-bottom" | "span-y-end" if vertical => Some((1, 2)),
        "block-start" | "span-block-start" if vertical => {
            if flip {
                Some((2, 2))
            } else if lower.starts_with("span") {
                Some((0, 1))
            } else {
                Some((0, 0))
            }
        }
        "block-end" | "span-block-end" if vertical => {
            if flip {
                Some((0, 0))
            } else if lower.starts_with("span") {
                Some((1, 2))
            } else {
                Some((2, 2))
            }
        }
        "left" if !vertical => Some((0, 0)),
        "right" if !vertical => Some((2, 2)),
        "span-left" if !vertical => Some((0, 1)),
        "span-right" if !vertical => Some((1, 2)),
        "start" | "span-start" if !vertical => {
            let (lo, hi) = if lower.starts_with("span") {
                (0, 1)
            } else {
                (0, 0)
            };
            side(lo, hi)
        }
        "end" | "span-end" if !vertical => {
            let (lo, hi) = if lower.starts_with("span") {
                (1, 2)
            } else {
                (2, 2)
            };
            side(lo, hi)
        }
        "inline-start" | "span-inline-start" if !vertical => {
            let (lo, hi) = if lower.starts_with("span") {
                (0, 1)
            } else {
                (0, 0)
            };
            side(lo, hi)
        }
        "inline-end" | "span-inline-end" if !vertical => {
            let (lo, hi) = if lower.starts_with("span") {
                (1, 2)
            } else {
                (2, 2)
            };
            side(lo, hi)
        }
        _ => None,
    }
}

/// Reads a `position-area` value into row and column track ranges.
fn selection(text: &str, rtl: bool) -> Option<((usize, usize), (usize, usize))> {
    let words: Vec<&str> = text.split_whitespace().collect();
    if words.is_empty() || words.len() > 2 {
        return None;
    }
    if words.len() == 1 {
        let word = words[0];
        let lower = word.to_ascii_lowercase();
        if lower == "span-all" {
            return Some(((0, 2), (0, 2)));
        }
        if vertical_tracks(word) {
            return Some((tracks(word, true, rtl)?, (0, 2)));
        }
        if let Some(cols) = tracks(word, false, rtl) {
            return Some(((0, 2), cols));
        }
        return None;
    }
    let (first, second) = (words[0], words[1]);
    let first_vertical = vertical_tracks(first);
    let second_vertical = vertical_tracks(second);
    if first_vertical && !second_vertical {
        return Some((tracks(first, true, rtl)?, tracks(second, false, rtl)?));
    }
    if !first_vertical && second_vertical {
        return Some((tracks(second, true, rtl)?, tracks(first, false, rtl)?));
    }
    // `center` names a track on either axis, so pair it with the other word.
    if !first_vertical && second.eq_ignore_ascii_case("center") {
        return Some((tracks(second, true, rtl)?, tracks(first, false, rtl)?));
    }
    if first.eq_ignore_ascii_case("center") && !second_vertical {
        return Some((tracks(first, true, rtl)?, tracks(second, false, rtl)?));
    }
    None
}

/// Reports whether a keyword names a block-axis row.
fn vertical_tracks(word: &str) -> bool {
    let lower = word.to_ascii_lowercase();
    matches!(
        lower.as_str(),
        "top"
            | "bottom"
            | "y-start"
            | "y-end"
            | "span-top"
            | "span-bottom"
            | "span-y-start"
            | "span-y-end"
            | "block-start"
            | "block-end"
            | "span-block-start"
            | "span-block-end"
    )
}

/// Reads the anchor and position area of a positioned box, when it names one.
#[allow(clippy::too_many_arguments)]
pub(in crate::absolute) fn area_for(
    document: &Document,
    styles: &ComputedStyles<'_>,
    flow: &Flow<'_>,
    target: NodeId,
    parent_node: NodeId,
    parent: ContentRect,
    containing: Containing,
) -> Option<Area> {
    let style = styles.get(target)?;
    let text = style.get(PropertyId::PositionArea).trim();
    if text.is_empty() || text.eq_ignore_ascii_case("none") {
        return None;
    }
    let rtl = style
        .get(PropertyId::Direction)
        .trim()
        .eq_ignore_ascii_case("rtl");
    let (rows, cols) = selection(text, rtl)?;
    let name = position_anchor(style);
    let node = match name.as_deref() {
        Some(name) => find_node(document, styles, name, target, parent_node),
        None => first_anchor(document, styles, target, parent_node),
    }?;
    if node == target {
        return None;
    }
    let rect = measure(
        document,
        styles,
        flow,
        node,
        parent_node,
        parent,
        containing,
    )?;
    let cb_x = containing.x;
    let cb_y = containing.y;
    let cb_w = containing.width;
    let cb_h = containing.height.unwrap_or(0.0);
    let x0 = cb_x.min(rect.x);
    let x3 = (cb_x + cb_w).max(rect.x + rect.width);
    let y0 = cb_y.min(rect.y);
    let y3 = (cb_y + cb_h).max(rect.y + rect.height);
    let xs = [x0, rect.x, rect.x + rect.width, x3];
    let ys = [y0, rect.y, rect.y + rect.height, y3];
    let x = xs[cols.0];
    let y = ys[rows.0];
    let width = (xs[cols.1 + 1] - x).max(0.0);
    let height = (ys[rows.1 + 1] - y).max(0.0);
    Some(Area {
        x,
        y,
        width,
        height,
        anchor_center: [rect.x + rect.width / 2.0, rect.y + rect.height / 2.0],
        rows,
        cols,
        rtl,
        clip: containing
            .height
            .filter(|height| height.is_finite() && *height > 0.0)
            .map(|height| [cb_x, cb_y, cb_x + cb_w, cb_y + height]),
    })
}

/// Reads an explicit self-alignment property, when it names one.
///
/// The flag is true for a physical keyword (`left`, `right`, `top`,
/// `bottom`), which does not flip with the direction.
fn self_align(style: &ComputedStyle<'_>, vertical: bool) -> Option<(Align, bool)> {
    let property = if vertical {
        PropertyId::AlignSelf
    } else {
        PropertyId::JustifySelf
    };
    let word = style
        .get(property)
        .split_whitespace()
        .last()
        .unwrap_or("")
        .to_ascii_lowercase();
    match word.as_str() {
        "start" | "self-start" | "flex-start" => Some((Align::Start, false)),
        "end" | "self-end" | "flex-end" => Some((Align::End, false)),
        "left" if !vertical => Some((Align::Start, true)),
        "top" if vertical => Some((Align::Start, true)),
        "right" if !vertical => Some((Align::End, true)),
        "bottom" if vertical => Some((Align::End, true)),
        "center" => Some((Align::Center, true)),
        "anchor-center" => Some((Align::AnchorCenter, true)),
        _ => None,
    }
}

/// Default alignment for one axis of a `position-area` selection.
fn default_align(range: (usize, usize)) -> Align {
    if range == (0, 2) {
        Align::AnchorCenter
    } else if range.0 == 0 {
        Align::End
    } else if range.1 == 2 {
        Align::Start
    } else {
        Align::Center
    }
}

impl Area {
    /// The left edge of the position area in viewport pixels.
    pub(in crate::absolute) fn region_x(&self) -> f32 {
        self.x
    }

    /// The top edge of the position area in viewport pixels.
    pub(in crate::absolute) fn region_y(&self) -> f32 {
        self.y
    }

    /// The width of the position area in CSS pixels.
    pub(in crate::absolute) fn region_width(&self) -> f32 {
        self.width
    }

    /// The height of the position area in CSS pixels.
    pub(in crate::absolute) fn region_height(&self) -> f32 {
        self.height
    }

    /// Places a box of these border-box dimensions in the position area.
    pub(in crate::absolute) fn place(
        &self,
        style: Option<&ComputedStyle<'_>>,
        width: f32,
        height: f32,
        margins: [f32; 4],
    ) -> (f32, f32) {
        let explicit_h = style.and_then(|style| self_align(style, false));
        let explicit_v = style.and_then(|style| self_align(style, true));
        let (horizontal, _) = explicit_h.unwrap_or((default_align(self.cols), false));
        let (vertical, _) = explicit_v.unwrap_or((default_align(self.rows), false));
        let [left, top, right, bottom] = margins;
        let size_x = width + left + right;
        let size_y = height + top + bottom;
        let place =
            |align: Align, start: f32, extent: f32, size: f32, margin_start: f32, centre: f32| {
                let offset = match align {
                    Align::Start => 0.0,
                    Align::End => extent - size,
                    Align::Center => (extent - size) / 2.0,
                    Align::AnchorCenter => centre - start - size / 2.0,
                };
                margin_start + offset
            };
        let mut x = self.x
            + place(
                horizontal,
                self.x,
                self.width,
                size_x,
                left,
                self.anchor_center[0],
            );
        let mut y = self.y
            + place(
                vertical,
                self.y,
                self.height,
                size_y,
                top,
                self.anchor_center[1],
            );
        // Auto safety shifts an overflowing box back inside the containing
        // block. An explicit `safe` allows it for a named alignment, and
        // `unsafe` turns it off.
        let safe_word = |property: PropertyId| {
            style.is_some_and(|style| {
                style
                    .get(property)
                    .split_whitespace()
                    .any(|word| word.eq_ignore_ascii_case("safe"))
            })
        };
        let unsafe_word = |property: PropertyId| {
            style.is_some_and(|style| {
                style
                    .get(property)
                    .split_whitespace()
                    .any(|word| word.eq_ignore_ascii_case("unsafe"))
            })
        };
        // `place-self: unsafe normal` expands to `align-self: unsafe` and
        // `justify-self: normal`; treat that bare keyword as unsafe on both
        // axes.
        let place_self_unsafe = style.is_some_and(|style| {
            style
                .get(PropertyId::AlignSelf)
                .trim()
                .eq_ignore_ascii_case("unsafe")
                || style
                    .get(PropertyId::JustifySelf)
                    .trim()
                    .eq_ignore_ascii_case("unsafe")
        });
        let safe_h = !place_self_unsafe
            && !unsafe_word(PropertyId::JustifySelf)
            && ((explicit_h.is_none() || matches!(explicit_h, Some((Align::AnchorCenter, _))))
                || safe_word(PropertyId::JustifySelf));
        let safe_v = !place_self_unsafe
            && !unsafe_word(PropertyId::AlignSelf)
            && ((explicit_v.is_none() || matches!(explicit_v, Some((Align::AnchorCenter, _))))
                || safe_word(PropertyId::AlignSelf));
        if let Some(clip) = self.clip {
            if safe_h {
                let min_x = clip[0] + left;
                let max_x = clip[2] - right - width;
                x = if min_x <= max_x {
                    x.clamp(min_x, max_x)
                } else {
                    min_x
                };
            }
            if safe_v {
                let min_y = clip[1] + top;
                let max_y = clip[3] - bottom - height;
                y = if min_y <= max_y {
                    y.clamp(min_y, max_y)
                } else {
                    min_y
                };
            }
        }
        let _ = self.rtl;
        (x, y)
    }
}
