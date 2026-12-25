//! Intrinsic auto-repeat sizing of the lanes of a column- or row-lanes grid.

use super::super::area::axis_from;
use super::super::items::is_item;
use super::super::placement;
use super::super::tracks::{height_contributions, intrinsic_widths};
use crate::grid_style::{self, Track};
use crate::*;
use zip_dom::{Document, NodeId};
use zip_style::{ComputedStyle, ComputedStyles, PropertyId};

pub(in crate::grid) struct AutoRepeat {
    /// Hypothetical size of each entry of the repeated listing.
    pub(in crate::grid) entries: Vec<f32>,
    /// Sum of the grid axis spans of the items, used to cap the tracks.
    pub(in crate::grid) limit: usize,
}

#[allow(clippy::too_many_arguments)]
pub(in crate::grid) fn auto_repeat_sizes(
    document: &Document,
    styles: &ComputedStyles<'_>,
    parent: NodeId,
    style: Option<&ComputedStyle<'_>>,
    fonts: &FontSet,
    available: f32,
    gap: f32,
) -> Option<AutoRepeat> {
    auto_repeat_entries(
        document,
        styles,
        parent,
        style,
        fonts,
        PropertyId::GridTemplateColumns,
        available,
        gap,
        None,
    )
}

/// Computes the hypothetical size of each row-track entry of a relaxed auto
/// repeat in a row-lanes container, from measured item heights.
#[allow(clippy::too_many_arguments)]
pub(in crate::grid) fn auto_repeat_row_sizes(
    document: &Document,
    styles: &ComputedStyles<'_>,
    parent: NodeId,
    style: Option<&ComputedStyle<'_>>,
    fonts: &FontSet,
    viewport: zip_base::ViewportSize,
    image_sizes: &std::collections::HashMap<String, crate::ImageSize>,
    content: ContentRect,
    containing: Containing,
    gap: f32,
) -> Option<AutoRepeat> {
    auto_repeat_entries(
        document,
        styles,
        parent,
        style,
        fonts,
        PropertyId::GridTemplateRows,
        content.height.unwrap_or(0.0),
        gap,
        Some(RowTarget {
            viewport,
            image_sizes,
            content,
            containing,
        }),
    )
}

/// What the hypothetical row sizing needs from the layout pass.
struct RowTarget<'a> {
    viewport: zip_base::ViewportSize,
    image_sizes: &'a std::collections::HashMap<String, crate::ImageSize>,
    content: ContentRect,
    containing: Containing,
}

/// Measures the laid-out border-box height of one item for the hypothetical
/// row sizing, at the width it would take in its lane.
#[allow(clippy::too_many_arguments)]
fn measure_item_height(
    document: &Document,
    styles: &ComputedStyles<'_>,
    node: NodeId,
    fonts: &FontSet,
    target: &RowTarget<'_>,
    available: f32,
) -> f32 {
    let style = styles.get(node);
    let mut layout_width = available.max(0.0);
    if let Some(keyword) = crate::style::width_keyword(style) {
        let max = text::max_content_width(document, styles, node, layout_width, fonts);
        let min = text::min_content_width(document, styles, node, layout_width, fonts);
        layout_width = if keyword.eq_ignore_ascii_case("min-content") {
            min
        } else if keyword.eq_ignore_ascii_case("fit-content") {
            min.max(max.min(layout_width))
        } else {
            max
        };
    } else if matches!(length(style, PropertyId::Width), None | Some(Length::Auto)) {
        let max = text::max_content_width(document, styles, node, layout_width, fonts);
        let min = text::min_content_width(document, styles, node, layout_width, fonts);
        layout_width = min.max(layout_width).min(max);
    }
    let mut boxes = Vec::new();
    let mut runs = Vec::new();
    let mut rules = Vec::new();
    let mut urls = Vec::new();
    let mut svg = Vec::new();
    let mut scratch = Flow {
        boxes: &mut boxes,
        runs: &mut runs,
        rules: &mut rules,
        side_borders: true,
        defer_absolute: false,
        viewport: target.viewport,
        fonts,
        image_sizes: target.image_sizes,
        image_urls: &mut urls,
        svg: &mut svg,
        clamp: ClampFlow::default(),
        static_positions: Vec::new(),
    };
    let place = BlockPlace {
        border_top: target.content.y,
        parent: ContentRect {
            x: target.content.x,
            y: target.content.y,
            width: layout_width,
            height: None,
        },
        containing: target.containing,
    };
    layout_block_item(document, node, styles, place, &mut scratch)
}

/// Computes the hypothetical size of each entry of a relaxed auto repeat.
#[allow(clippy::too_many_arguments)]
fn auto_repeat_entries(
    document: &Document,
    styles: &ComputedStyles<'_>,
    parent: NodeId,
    style: Option<&ComputedStyle<'_>>,
    fonts: &FontSet,
    property: PropertyId,
    base: f32,
    gap: f32,
    rows: Option<RowTarget<'_>>,
) -> Option<AutoRepeat> {
    let (before, listing, after) =
        grid_style::auto_repeat_segments(style, property, base, true, gap)?;
    let inner = grid_style::parse_list(style, &listing, base, gap);
    if inner.is_empty() || inner.iter().all(|track| matches!(track, Track::Px(_))) {
        return None;
    }
    let areas = grid_style::areas(style);
    let parent_node = document.node(parent)?;
    let mut items: Vec<(usize, f32, f32)> = Vec::new();
    let mut max_span = 1usize;
    let mut span_sum = 0usize;
    for child in parent_node.children() {
        if !is_item(document, *child) {
            continue;
        }
        let child_style = styles.get(*child);
        if scheme(child_style) == Scheme::Absolute {
            continue;
        }
        let (span, min, max) = match &rows {
            Some(target) => {
                let axis = axis_from(
                    child_style,
                    PropertyId::GridRowStart,
                    PropertyId::GridRowEnd,
                    0,
                    &areas,
                    &[],
                    true,
                );
                let span = match axis {
                    placement::Axis::Definite { span, .. } | placement::Axis::Auto { span } => {
                        span.max(1)
                    }
                };
                let height = measure_item_height(
                    document,
                    styles,
                    *child,
                    fonts,
                    target,
                    target.content.width,
                );
                let (min, max) = height_contributions(child_style, height, target.content.width);
                (span, min, max)
            }
            None => {
                let axis = axis_from(
                    child_style,
                    PropertyId::GridColumnStart,
                    PropertyId::GridColumnEnd,
                    0,
                    &areas,
                    &[],
                    false,
                );
                let span = match axis {
                    placement::Axis::Definite { span, .. } | placement::Axis::Auto { span } => {
                        span.max(1)
                    }
                };
                let (min, max) = intrinsic_widths(document, styles, *child, base, fonts);
                (span, min, max)
            }
        };
        max_span = max_span.max(span);
        span_sum += span;
        items.push((span, min, max));
    }
    if items.is_empty() {
        return None;
    }
    let entries = inner.len();
    // Enough copies of the listing to place every span at every start
    // position (CSS Grid Layout Level 3, intrinsic auto repeats). The fixed
    // tracks before and after the repeat stay in the hypothetical grid, so a
    // spanning item can cross from one of them into the repeated tracks.
    let repeats = 2 + max_span.saturating_sub(2) / entries;
    let mut slots: Vec<(usize, Track)> = Vec::new();
    for track in &before {
        slots.push((usize::MAX, *track));
    }
    for _ in 0..repeats {
        for (entry, track) in inner.iter().enumerate() {
            slots.push((entry, *track));
        }
    }
    for track in &after {
        slots.push((usize::MAX, *track));
    }
    let total = slots.len();
    let initial = |track: Track| match track {
        Track::Px(value) => value,
        Track::Flex { min, .. } => min,
        Track::Auto { min, .. } => min,
    };
    let mut sizes: Vec<f32> = slots.iter().map(|(_, track)| initial(*track)).collect();
    let mut limits: Vec<f32>;
    let takes_min = |track: Track| match track {
        Track::Auto { .. } => true,
        Track::Flex { auto_min, .. } => auto_min,
        Track::Px(_) => false,
    };
    let grows = |track: Track| match track {
        Track::Auto {
            stretch,
            max_content_max,
            max,
            ..
        } => stretch || max_content_max || max.is_some(),
        Track::Flex { fr, .. } => fr > 0.0,
        Track::Px(_) => false,
    };
    // Each automatic item is assumed at every possible start position of the
    // hypothetical grid. Its contribution is divided over the intrinsic tracks
    // of the span, with fixed tracks and gutters taken out first. Every copy
    // sizes its entry directly, so a copy next to a larger entry does not add
    // its contribution on top of that entry's size.
    for &(span, min, max) in &items {
        let span = span.min(total);
        for start in 0..=total - span {
            let end = start + span;
            let mut target = f32::NEG_INFINITY;
            let mut fixed_sum = 0.0;
            let mut count = 0usize;
            for at in start..end {
                let (entry, track) = slots[at];
                if entry != usize::MAX && takes_min(track) {
                    let contribution = match track {
                        Track::Auto { max_content, .. } if max_content => max,
                        _ => min,
                    };
                    target = target.max(contribution);
                    count += 1;
                } else {
                    fixed_sum += sizes[at];
                }
            }
            if count == 0 || !target.is_finite() {
                continue;
            }
            let gap_sum = gap * (span.saturating_sub(1)) as f32;
            let share = (target - fixed_sum - gap_sum) / count as f32;
            if share <= 0.0 {
                continue;
            }
            for at in start..end {
                let (entry, track) = slots[at];
                if entry != usize::MAX && takes_min(track) && share > sizes[at] {
                    sizes[at] = share;
                }
            }
        }
    }
    limits = sizes.clone();
    for &(span, _min, max) in &items {
        let span = span.min(total);
        for start in 0..=total - span {
            let end = start + span;
            let mut fixed_sum = 0.0;
            let mut count = 0usize;
            for at in start..end {
                let (entry, track) = slots[at];
                if entry != usize::MAX && grows(track) {
                    count += 1;
                } else {
                    fixed_sum += sizes[at];
                }
            }
            if count == 0 || !max.is_finite() {
                continue;
            }
            let gap_sum = gap * (span.saturating_sub(1)) as f32;
            let share = (max - fixed_sum - gap_sum) / count as f32;
            if share <= 0.0 {
                continue;
            }
            for at in start..end {
                let (entry, track) = slots[at];
                if entry != usize::MAX && grows(track) && share > limits[at] {
                    limits[at] = share;
                }
            }
        }
    }
    for at in 0..total {
        let (entry, track) = slots[at];
        if entry != usize::MAX
            && let Track::Auto { max: Some(cap), .. } = track
        {
            limits[at] = limits[at].min(cap.max(sizes[at]));
        }
    }
    // Each entry of the listing takes the largest copy by index.
    let mut entry_sizes = vec![0.0_f32; entries];
    for at in 0..total {
        let (entry, _) = slots[at];
        if entry != usize::MAX {
            entry_sizes[entry] = entry_sizes[entry].max(limits[at]);
        }
    }
    Some(AutoRepeat {
        entries: entry_sizes,
        limit: span_sum.max(1),
    })
}
