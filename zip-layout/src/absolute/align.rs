//! Flip and alignment adjustments of an absolutely positioned box.

use super::anchor;
use crate::*;
use zip_dom::{Document, NodeId};
use zip_style::{ComputedStyle, ComputedStyles};

/// Applies `flip-block`/`flip-inline` fallbacks and self alignment to a box.
#[allow(clippy::too_many_arguments)]
pub(super) fn adjust(
    document: &Document,
    styles: &ComputedStyles<'_>,
    flow: &Flow<'_>,
    node: NodeId,
    parent_node: NodeId,
    parent: ContentRect,
    containing: Containing,
    style: Option<&ComputedStyle<'_>>,
    offsets: Offsets,
    mut x: f32,
    mut y: f32,
    box_width: f32,
    height: f32,
    margin_left: f32,
    margin_right: f32,
    margin_top: f32,
    margin_bottom: f32,
) -> (f32, f32) {
    let fallback = style.map_or_else(String::new, |computed| {
        computed.get(PropertyId::PositionTryFallbacks).to_owned()
    });
    if (fallback.contains("flip-block") || fallback.contains("flip-inline"))
        && let Some(rect) = anchor::anchor_rect(
            document,
            styles,
            flow,
            node,
            parent_node,
            parent,
            containing,
        )
    {
        if fallback.contains("flip-block")
            && let Some(extent) = containing.height
        {
            let bottom = containing.y + extent;
            if offsets.top.is_some() && y + height > bottom {
                y = rect.y - height - margin_bottom;
            } else if offsets.bottom.is_some() && y < containing.y {
                y = rect.y + rect.height + margin_top;
            }
        }
        if fallback.contains("flip-inline") {
            let right = containing.x + containing.width;
            if offsets.left.is_some() && x + box_width > right {
                x = rect.x - box_width - margin_right;
            } else if offsets.right.is_some() && x < containing.x {
                x = rect.x + rect.width + margin_left;
            }
        }
    }
    let anchor_center = |property: PropertyId| {
        style.is_some_and(|computed| {
            computed
                .get(property)
                .split_whitespace()
                .last()
                .is_some_and(|word| word.eq_ignore_ascii_case("anchor-center"))
        })
    };
    let center_like = |property: PropertyId| {
        style.is_some_and(|computed| {
            computed
                .get(property)
                .split_whitespace()
                .last()
                .is_some_and(|word| {
                    word.eq_ignore_ascii_case("anchor-center")
                        || word.eq_ignore_ascii_case("center")
                })
        })
    };
    // Grid and flex containers place an absolutely positioned child in its
    // grid area or flex line, with its own alignment; a plain containing block
    // uses the child's `align-self` and `justify-self` here.
    let parent_places = styles.get(parent_node).is_some_and(|computed| {
        crate::grid::is_grid(Some(computed)) || crate::flex_style::is_flex(Some(computed))
    });
    if anchor_center(PropertyId::JustifySelf)
        || anchor_center(PropertyId::AlignSelf)
        || (!parent_places
            && (center_like(PropertyId::JustifySelf) || center_like(PropertyId::AlignSelf)))
    {
        let rect = anchor::anchor_rect(
            document,
            styles,
            flow,
            node,
            parent_node,
            parent,
            containing,
        );
        let vertical = style.is_some_and(|computed| {
            let mode = computed.get(PropertyId::WritingMode);
            mode.contains("vertical") || mode.contains("sideways")
        });
        let horizontal_self = if vertical {
            PropertyId::AlignSelf
        } else {
            PropertyId::JustifySelf
        };
        let vertical_self = if vertical {
            PropertyId::JustifySelf
        } else {
            PropertyId::AlignSelf
        };
        let horizontal_centre = anchor_center(horizontal_self)
            || (rect.is_none()
                && center_like(horizontal_self)
                && offsets.left.is_none()
                && offsets.right.is_none());
        if horizontal_centre {
            let centred = rect.map_or(f32::NAN, |rect| {
                rect.x + rect.width / 2.0 - (box_width + margin_left + margin_right) / 2.0
                    + margin_left
            });
            let left = offsets.left.unwrap_or(0.0);
            let right = offsets.right.unwrap_or(0.0);
            let low = containing.x + left + margin_left;
            let high = containing.x + containing.width - right - margin_right - box_width;
            x = if low <= high {
                if centred.is_finite() {
                    centred.clamp(low, high)
                } else {
                    (low + high) / 2.0
                }
            } else {
                centred
            };
        }
        let vertical_centre = anchor_center(vertical_self)
            || (rect.is_none()
                && center_like(vertical_self)
                && offsets.top.is_none()
                && offsets.bottom.is_none());
        if vertical_centre && let Some(extent) = containing.height {
            let centred = rect.map_or(f32::NAN, |rect| {
                rect.y + rect.height / 2.0 - (height + margin_top + margin_bottom) / 2.0
                    + margin_top
            });
            let top = offsets.top.unwrap_or(0.0);
            let bottom = offsets.bottom.unwrap_or(0.0);
            let low = containing.y + top + margin_top;
            let high = containing.y + extent - bottom - margin_bottom - height;
            y = if low <= high {
                if centred.is_finite() {
                    centred.clamp(low, high)
                } else {
                    (low + high) / 2.0
                }
            } else {
                centred
            };
        }
    }

    (x, y)
}
