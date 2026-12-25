//! Main-axis size resolution and fit-content width of flex items.

use crate::flex::items::{Item, clamp_item_main, row_outer};
use crate::flex_style::{Align, align_self, right_margin};
use crate::*;
use zip_dom::Document;
use zip_style::{ComputedStyle, ComputedStyles};

/// Resolves the main sizes of a row line: distributes free space by
/// `flex-grow` or `flex-shrink`, freezing an item when its min or max size
/// clamps it and sharing the rest among the active items, until no item
/// violates a limit.
pub(super) fn resolve_row_sizes(
    items: &mut [Item],
    styles: &ComputedStyles<'_>,
    available: f32,
    content_width: f32,
    main_gap: f32,
    visible: usize,
) {
    let count = items.len();
    if count == 0 {
        return;
    }
    let base: Vec<f32> = items.iter().map(|item| item.main).collect();
    let outer_of = |index: usize, size: f32| -> f32 {
        row_outer(&items[index], styles.get(items[index].node), content_width) - items[index].main
            + size
    };
    let outer_sum: f32 = (0..count)
        .filter(|&index| !items[index].collapsed)
        .map(|index| outer_of(index, base[index]))
        .sum::<f32>()
        + main_gap * visible.saturating_sub(1) as f32;
    let free = available - outer_sum;
    let growing = free >= 0.0;
    let mut final_size: Vec<Option<f32>> = vec![None; count];
    let mut active: Vec<bool> = vec![false; count];
    for index in 0..count {
        if items[index].collapsed {
            continue;
        }
        let style = styles.get(items[index].node);
        let flexible = if growing {
            items[index].grow > 0.0
        } else {
            items[index].shrink > 0.0
        };
        if flexible {
            active[index] = true;
        } else {
            let edges = items[index].metrics.horizontal_edges();
            let clamped = clamp_item_main(&items[index], base[index], style, content_width, edges)
                .max(items[index].minimum);
            final_size[index] = Some(clamped);
        }
    }
    let automatic = (0..count)
        .filter(|&index| !items[index].collapsed && items[index].automatic)
        .count();
    for _ in 0..=count {
        let used: f32 = (0..count)
            .filter(|&index| !items[index].collapsed)
            .map(|index| outer_of(index, final_size[index].unwrap_or(base[index])))
            .sum::<f32>()
            + main_gap * visible.saturating_sub(1) as f32;
        let remaining = available - used;
        let any_active = active.iter().any(|flag| *flag);
        if !any_active {
            if growing && automatic > 0 && remaining > 0.0 {
                let share = remaining / automatic as f32;
                for index in 0..count {
                    if !items[index].collapsed && items[index].automatic {
                        let style = styles.get(items[index].node);
                        let edges = items[index].metrics.horizontal_edges();
                        let target = clamp_item_main(
                            &items[index],
                            base[index] + share,
                            style,
                            content_width,
                            edges,
                        )
                        .max(items[index].minimum);
                        final_size[index] = Some(target);
                    }
                }
            }
            break;
        }
        let infinite_grow: Vec<usize> = (0..count)
            .filter(|&index| {
                active[index]
                    && items[index].grow.is_infinite()
                    && !items[index].grow.is_sign_negative()
            })
            .collect();
        let total_grow: f32 = (0..count)
            .filter(|&index| active[index])
            .map(|index| items[index].grow)
            .filter(|grow| grow.is_finite())
            .sum();
        let total_shrink: f32 = (0..count)
            .filter(|&index| active[index])
            .map(|index| items[index].shrink)
            .sum();
        let total_weight: f32 = (0..count)
            .filter(|&index| active[index])
            .map(|index| items[index].shrink * base[index])
            .sum();
        let mut violated = false;
        let mut tentative: Vec<(usize, f32)> = Vec::new();
        for index in 0..count {
            if !active[index] {
                continue;
            }
            let style = styles.get(items[index].node);
            let edges = items[index].metrics.horizontal_edges();
            let target = if growing {
                if !infinite_grow.is_empty() {
                    if items[index].grow.is_infinite() && !items[index].grow.is_sign_negative() {
                        let share = remaining.max(0.0) / infinite_grow.len() as f32;
                        base[index] + share
                    } else {
                        base[index]
                    }
                } else if total_grow <= 0.0 {
                    if automatic > 0 {
                        base[index] + remaining / automatic as f32
                    } else {
                        base[index]
                    }
                } else if total_grow < 1.0 {
                    base[index] + remaining * items[index].grow
                } else {
                    base[index] + remaining * items[index].grow / total_grow
                }
            } else if total_weight <= 0.0 {
                base[index]
            } else {
                let overflow = if total_shrink < 1.0 {
                    remaining * total_shrink
                } else {
                    remaining
                };
                base[index] + overflow * items[index].shrink * base[index] / total_weight
            };
            let clamped = clamp_item_main(&items[index], target, style, content_width, edges)
                .max(items[index].minimum);
            if (clamped - target).abs() > 0.001 {
                violated = true;
                final_size[index] = Some(clamped);
                active[index] = false;
            } else {
                tentative.push((index, clamped));
            }
        }
        if !violated {
            for (index, size) in tentative {
                final_size[index] = Some(size);
            }
            break;
        }
    }
    for index in 0..count {
        if items[index].collapsed {
            continue;
        }
        if let Some(size) = final_size[index] {
            items[index].main = size;
        }
    }
}

/// Returns the content width of a column item whose width is automatic and
/// whose cross alignment is not stretch: its fit-content width, bounded by
/// the container content width and its own min/max width.
pub(super) fn column_fit_width(
    document: &Document,
    styles: &ComputedStyles<'_>,
    item: &Item,
    style: Option<&ComputedStyle<'_>>,
    content: ContentRect,
    flow: &Flow<'_>,
    align: Align,
) -> Option<f32> {
    let auto_width = matches!(length(style, PropertyId::Width), Some(Length::Auto) | None);
    let has_keywords = item.keyword_min.is_some() || item.keyword_max.is_some();
    if !auto_width
        || (align_self(style, align) == Align::Stretch
            && !item.auto_left
            && !item.auto_right
            && !has_keywords)
    {
        return None;
    }
    let edges = item.metrics.horizontal_edges();
    let margins = item.metrics.margin_left + right_margin(style, content.width);
    let image = crate::image::is_image_element(document, item.node);
    let svg = crate::image::is_svg_element(document, item.node);
    let (minimum, maximum) = if image || svg {
        let natural = if svg {
            crate::svg::inline_svg_size(
                document,
                item.node,
                style,
                content.width,
                content.height,
                flow.viewport,
                edges,
            )
            .0
        } else {
            crate::image::replaced_size(
                document,
                item.node,
                style,
                crate::image::ReplacedBox {
                    base_width: content.width,
                    base_height: content.height,
                    viewport: flow.viewport,
                    edges,
                },
                flow.image_sizes,
            )
            .map_or(0.0, |(width, _)| width)
        };
        let outer = (natural.max(0.0) + edges + margins).max(0.0);
        (outer, outer)
    } else {
        let minimum = crate::flex::intrinsic::min_width(
            document,
            styles,
            item.node,
            content.width,
            flow.fonts,
        ) + edges
            + margins;
        let maximum = crate::flex::intrinsic::intrinsic_width(
            document,
            styles,
            item.node,
            content.width,
            flow.fonts,
            true,
        ) + edges
            + margins;
        let minimum = minimum.max(0.0);
        (minimum, maximum.max(minimum))
    };
    let convert = |value: f32| {
        if border_box(style) {
            (value + margins).max(0.0)
        } else {
            (value + edges + margins).max(0.0)
        }
    };
    let mut min_outer = length_px(style, PropertyId::MinWidth, content.width)
        .filter(|value| value.is_finite())
        .map_or(0.0, convert);
    let mut max_outer = length_px(style, PropertyId::MaxWidth, content.width)
        .filter(|value| value.is_finite())
        .map_or(f32::INFINITY, convert);
    if let Some(limit) = item.keyword_min {
        min_outer = min_outer.max((limit + edges + margins).max(0.0));
    }
    if let Some(limit) = item.keyword_max {
        max_outer = max_outer.min((limit + edges + margins).max(0.0));
    }
    let max_outer = max_outer.max(min_outer);
    let outer = maximum
        .min(minimum.max(content.width))
        .max(min_outer)
        .min(max_outer);
    Some((outer - edges - margins).max(0.0))
}
