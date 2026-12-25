//! Track helpers: indexing, extension, sizing inputs and positions.

use crate::grid_style::{self, ContentAlign, Track};
use crate::*;
use zip_dom::{Document, NodeId};
use zip_style::{ComputedStyle, ComputedStyles, PropertyId};

pub(super) fn mapped(map: &[usize], index: usize) -> usize {
    map.get(index).copied().unwrap_or(0)
}

/// Extends an explicit track list with implicit tracks to reach `count`.
pub(super) fn extend_tracks(tracks: &mut Vec<Track>, count: usize, auto: &[Track]) {
    let explicit = tracks.len();
    let mut index = 0;
    while tracks.len() < count {
        let track = auto
            .get(index % auto.len().max(1))
            .copied()
            .unwrap_or(Track::Auto {
                min: 0.0,
                max: None,
                stretch: true,
                max_content: false,
                max_content_max: false,
            });
        tracks.push(track);
        index += 1;
    }
    if tracks.len() < explicit {
        tracks.truncate(explicit);
    }
}

/// Returns the total size of a span of tracks, gaps included.
pub(super) fn span_size(sizes: &[f32], start: usize, span: usize, gap: f32) -> f32 {
    let end = (start + span).min(sizes.len());
    let sum: f32 = sizes.get(start..end).map_or(0.0, |part| part.iter().sum());
    sum + gap * (span.saturating_sub(1)) as f32
}

/// Returns the total size of every track, gaps included.
pub(super) fn span_total(sizes: &[f32], gap: f32) -> f32 {
    let sum: f32 = sizes.iter().sum();
    sum + gap * (sizes.len().saturating_sub(1)) as f32
}

/// Shares `free` space equally between the `open` tracks, up to each cap.
pub(super) fn share_free(
    open: &[usize],
    caps: &[Option<f32>],
    sizes: &mut [f32],
    free: f32,
) -> f32 {
    let mut remaining = free.max(0.0);
    for _ in 0..64 {
        let live: Vec<usize> = open
            .iter()
            .copied()
            .filter(|index| caps[*index].is_none_or(|cap| sizes[*index] < cap - 0.001))
            .collect();
        if live.is_empty() || remaining <= 0.001 {
            break;
        }
        let share = remaining / live.len() as f32;
        let mut added = 0.0;
        for index in live {
            let cap = caps[index].map_or(share, |cap| (cap - sizes[index]).max(0.0));
            let delta = share.min(cap);
            sizes[index] += delta;
            added += delta;
        }
        if added <= 0.001 {
            break;
        }
        remaining -= added;
    }
    remaining
}

/// Returns which tracks collapse: `auto-fit` tracks that no item covers.
pub(super) fn dropped_tracks(
    fit: &[bool],
    explicit: usize,
    total: usize,
    spans: impl Iterator<Item = (usize, usize)>,
) -> Vec<bool> {
    let mut covered = vec![false; total];
    for (start, span) in spans {
        for slot in covered
            .iter_mut()
            .take((start + span).min(total))
            .skip(start)
        {
            *slot = true;
        }
    }
    let mut drop = vec![false; total];
    for (index, flag) in drop.iter_mut().enumerate() {
        *flag = index < explicit && fit.get(index).copied().unwrap_or(false) && !covered[index];
    }
    drop
}

/// Removes the collapsed tracks and maps an old track index to its new one.
pub(super) fn collapse(tracks: Vec<Track>, drop: &[bool]) -> (Vec<Track>, Vec<usize>) {
    let mut kept = Vec::new();
    let mut map = vec![0usize; tracks.len()];
    for (index, track) in tracks.into_iter().enumerate() {
        if drop.get(index).copied().unwrap_or(false) {
            continue;
        }
        map[index] = kept.len();
        kept.push(track);
    }
    (kept, map)
}

/// Computes the physical start position of every track from the content
/// alignment. `reverse` means the axis starts on its high physical side.
pub(super) fn oriented_positions(
    sizes: &[f32],
    gap: f32,
    origin: f32,
    available: f32,
    align: ContentAlign,
    reverse: bool,
) -> Vec<f32> {
    let free = (available - span_total(sizes, gap)).max(0.0);
    let (start, extra) = grid_style::share(align, free, sizes.len());
    let mut positions = Vec::with_capacity(sizes.len());
    let mut cursor = start;
    for size in sizes {
        let position = if reverse {
            origin + available - cursor - size
        } else {
            origin + cursor
        };
        positions.push(position);
        cursor += size + gap + extra;
    }
    positions
}

/// Returns the minimum and maximum outer width contributions of one item.
///
/// A percentage width or `max-width` is cyclic against an automatic track and
/// counts as `auto` here; a percentage `min-width` supplies no base minimum,
/// while an `auto` minimum measures the content.
pub(super) fn intrinsic_widths(
    document: &Document,
    styles: &ComputedStyles<'_>,
    node: NodeId,
    available: f32,
    fonts: &FontSet,
) -> (f32, f32) {
    let style = styles.get(node);
    let metrics = horizontal(style, available, 0.0);
    let edges = metrics.horizontal_edges();
    // A percentage margin is cyclic against an automatic track and counts as
    // zero during intrinsic sizing.
    let margin_of = |property| match length(style, property) {
        Some(Length::Percent(_)) => 0.0,
        Some(Length::Calc { px, percent }) if percent != 0.0 => px.max(0.0),
        _ => margin_px(style, property, available),
    };
    let margins = margin_of(PropertyId::MarginLeft) + margin_of(PropertyId::MarginRight);
    let minimum_content = text::min_content_width(document, styles, node, available, fonts);
    let maximum_content = text::max_content_width(document, styles, node, available, fonts);
    let max_decl = length(style, PropertyId::Width);
    let content_max = match max_decl {
        Some(Length::Auto) | None | Some(Length::Percent(_)) => maximum_content,
        Some(Length::Calc { px, percent }) if percent != 0.0 => {
            (maximum_content + px.max(0.0)).max(0.0)
        }
        Some(declared) => declared
            .resolve(available)
            .map_or(maximum_content, |value| value.max(0.0)),
    };
    let content_max = match length(style, PropertyId::MaxWidth) {
        Some(Length::Percent(_)) | Some(Length::Auto) | None => content_max,
        Some(Length::Calc { percent, .. }) if percent != 0.0 => maximum_content.max(content_max),
        Some(declared) => declared
            .resolve(available)
            .map_or(content_max, |value| content_max.min(value.max(0.0))),
    };
    let preferred_auto = matches!(
        max_decl,
        None | Some(Length::Auto) | Some(Length::Percent(_))
    );
    let min_base = if preferred_auto {
        minimum_content
    } else {
        content_max
    };
    let min_base = match length(style, PropertyId::MaxWidth) {
        Some(Length::Percent(fraction)) => min_base.min((fraction * available).max(0.0)),
        Some(Length::Calc { px, percent }) if percent != 0.0 => {
            min_base.min((px + percent * available).max(0.0))
        }
        _ => min_base,
    };
    let min_content = match length(style, PropertyId::MinWidth) {
        Some(Length::Auto) | None => min_base,
        Some(Length::Percent(_)) => 0.0,
        Some(Length::Calc { px, percent }) if percent != 0.0 => px.max(0.0),
        Some(declared) => declared
            .resolve(available)
            .map_or(minimum_content, |value| value.max(0.0)),
    };
    let min = (min_content.min(content_max) + edges + margins).max(0.0);
    let max = (content_max + edges + margins).max(0.0);
    (min, max.max(min))
}

/// Returns the minimum and maximum outer height contributions of one item.
///
/// The used height of the laid-out item gives its automatic minimum and its
/// maximum contribution. A percentage `min-height` replaces the automatic
/// minimum with zero, as an automatic track sees it.
pub(super) fn height_contributions(
    style: Option<&ComputedStyle<'_>>,
    box_height: f32,
    base: f32,
) -> (f32, f32) {
    let margins = vertical_margin(style, PropertyId::MarginTop, base)
        + vertical_margin(style, PropertyId::MarginBottom, base);
    let metrics = horizontal(style, base, 0.0);
    let edges = metrics.vertical_edges();
    let minimum = match length(style, PropertyId::MinHeight) {
        Some(Length::Percent(_)) => edges,
        Some(Length::Calc { px, percent }) if percent != 0.0 => (px.max(0.0) + edges).max(edges),
        _ => box_height,
    };
    let max = box_height.max(0.0);
    let min = minimum.max(0.0);
    ((min + margins).max(0.0), (max + margins).max(min + margins))
}

/// Returns the new index of an old track, with zero for an absent one.
/// The track sizes, maps and gaps of one grid container.
#[derive(Clone, Copy)]
pub(super) struct TrackAxes<'a> {
    /// Sizes of the column tracks.
    pub(super) columns: &'a [f32],
    /// Sizes of the row tracks.
    pub(super) rows: &'a [f32],
    /// Map of an old column index to its new index.
    pub(super) col_map: &'a [usize],
    /// Map of an old row index to its new index.
    pub(super) row_map: &'a [usize],
    /// Gap between adjacent columns.
    pub(super) column_gap: f32,
    /// Gap between adjacent rows.
    pub(super) row_gap: f32,
}

/// The writing mode and alignment of one grid container.
#[derive(Clone, Copy)]
pub(super) struct GridOptions {
    /// True when the container uses a vertical writing mode.
    pub(super) vertical_writing: bool,
    /// True when the items are placed in column lanes.
    pub(super) column_lanes: bool,
    /// Alignment of the items along the inline axis.
    pub(super) align_items: grid_style::Alignment,
    /// Alignment of the items along the block axis.
    pub(super) justify_items: grid_style::Alignment,
}
