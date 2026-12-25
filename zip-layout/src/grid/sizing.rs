//! Sizing the column and row tracks of a grid.

use super::tracks::{share_free, span_size};
use crate::grid_style::Track;

/// Reports whether a track takes its minimum from the content minimum.
fn takes_min(track: Track) -> bool {
    match track {
        Track::Auto { .. } => true,
        Track::Flex { auto_min, .. } => auto_min,
        Track::Px(_) => false,
    }
}

/// Returns the flex factor of a track, or zero for a non-flexible track.
fn flex_factor(track: Track) -> f32 {
    match track {
        Track::Flex { fr, .. } => fr,
        _ => 0.0,
    }
}

/// Resolves the used size of every flexible track.
///
/// With a definite `available` size, the free space is divided by the sum of
/// the flex factors. A track whose share is below its base size is treated as
/// inflexible and the division restarts. Without a definite size, the flex
/// fraction comes from the base sizes and the maximum content contributions.
fn resolve_flex(
    tracks: &[Track],
    sizes: &mut [f32],
    available: Option<f32>,
    gap: f32,
    intrinsics: &[(usize, usize, f32, f32)],
) {
    if !tracks
        .iter()
        .any(|track| matches!(track, Track::Flex { fr, .. } if *fr > 0.0))
    {
        return;
    }
    if let Some(space) = available {
        let total_gap = gap * (tracks.len().saturating_sub(1)) as f32;
        let space = space - total_gap;
        let mut flexible: Vec<usize> = tracks
            .iter()
            .enumerate()
            .filter(|(_, track)| flex_factor(**track) > 0.0)
            .map(|(index, _)| index)
            .collect();
        let mut outside: f32 = tracks
            .iter()
            .enumerate()
            .filter(|(index, _)| !flexible.contains(index))
            .map(|(index, _)| sizes[index])
            .sum();
        let mut fraction = 0.0_f32;
        for _ in 0..tracks.len() + 1 {
            if flexible.is_empty() {
                break;
            }
            let factors: f32 = flexible
                .iter()
                .map(|&index| flex_factor(tracks[index]))
                .sum();
            let leftover = (space - outside).max(0.0);
            fraction = leftover / factors.max(1.0);
            let violated: Vec<usize> = flexible
                .iter()
                .copied()
                .filter(|&index| fraction * flex_factor(tracks[index]) < sizes[index] - 0.001)
                .collect();
            if violated.is_empty() {
                break;
            }
            for index in violated {
                flexible.retain(|&other| other != index);
                outside += sizes[index];
            }
        }
        for (index, track) in tracks.iter().enumerate() {
            if flex_factor(*track) > 0.0 {
                let size = if flexible.contains(&index) {
                    fraction * flex_factor(*track)
                } else {
                    sizes[index]
                };
                sizes[index] = sizes[index].max(size);
            }
        }
        return;
    }
    let mut fraction = 0.0_f32;
    for (index, track) in tracks.iter().enumerate() {
        let factor = flex_factor(*track);
        if factor > 0.0 {
            fraction = fraction.max(sizes[index] / factor);
        }
    }
    for &(start, span, _min, max) in intrinsics {
        let end = (start + span).min(tracks.len());
        let Some(part) = tracks.get(start..end) else {
            continue;
        };
        let factor: f32 = part.iter().map(|track| flex_factor(*track)).sum();
        if factor <= 0.0 {
            continue;
        }
        // A fixed track of the span keeps its size; only the rest is left for
        // the flexible tracks.
        let outside: f32 = tracks
            .iter()
            .enumerate()
            .skip(start)
            .take(end - start)
            .filter(|(_, track)| flex_factor(**track) <= 0.0)
            .map(|(index, _)| sizes[index])
            .sum();
        fraction = fraction.max((max - outside).max(0.0) / factor.max(1.0));
    }
    for (index, track) in tracks.iter().enumerate() {
        let factor = flex_factor(*track);
        if factor > 0.0 {
            sizes[index] = sizes[index].max(fraction * factor);
        }
    }
}

/// Sizes the columns of the grid and returns their used widths.
pub(super) fn size_columns(
    tracks: &[Track],
    available: f32,
    gap: f32,
    intrinsics: &[(usize, usize, f32, f32)],
    definite: bool,
    stretch: bool,
    independent: bool,
) -> Vec<f32> {
    let mut sizes: Vec<f32> = tracks
        .iter()
        .map(|track| match *track {
            Track::Px(value) => value,
            Track::Flex { min, .. } => min,
            Track::Auto { min, .. } => min,
        })
        .collect();
    let mut limits: Vec<Option<f32>> = sizes.iter().map(|size| Some(*size)).collect();
    // An `auto` track takes the minimum contribution of the single-span items
    // as its base size, and their maximum contribution as its growth limit.
    for &(col, span, min, max) in intrinsics {
        if span != 1 {
            continue;
        }
        let Some(&track) = tracks.get(col) else {
            continue;
        };
        if takes_min(track) {
            sizes[col] = sizes[col].max(min);
        }
        if matches!(track, Track::Auto { .. }) {
            let limit = limits[col].unwrap_or(sizes[col]);
            limits[col] = Some(limit.max(max).max(sizes[col]));
        }
    }
    // An item spanning several tracks adds its deficit to the content tracks
    // of its span, first for its minimum and then for its maximum contribution.
    // In a grid-lanes container every auto-placed item contributes at every
    // position, and each copy sizes the tracks of its span directly.
    if independent {
        for &(col, span, min, max) in intrinsics {
            if span <= 1 {
                continue;
            }
            let end = (col + span).min(tracks.len());
            let mut fixed = 0.0;
            let mut content = 0usize;
            for (index, size) in sizes.iter().enumerate().take(end).skip(col) {
                if matches!(tracks.get(index), Some(Track::Auto { .. })) {
                    content += 1;
                } else {
                    fixed += size.max(0.0);
                }
            }
            if content == 0 {
                continue;
            }
            let gap_sum = gap * (span.saturating_sub(1)) as f32;
            let share = (min - fixed - gap_sum) / content as f32;
            if share > 0.0 {
                for (index, size) in sizes.iter_mut().enumerate().take(end).skip(col) {
                    if matches!(tracks.get(index), Some(Track::Auto { .. })) && share > *size {
                        *size = share;
                    }
                }
            }
            let mut fixed = 0.0;
            let mut content = 0usize;
            for (index, size) in sizes.iter().enumerate().take(end).skip(col) {
                if matches!(tracks.get(index), Some(Track::Auto { .. })) {
                    content += 1;
                } else {
                    fixed += size.max(0.0);
                }
            }
            if content == 0 {
                continue;
            }
            let share = (max - fixed - gap_sum) / content as f32;
            if share > 0.0 {
                for (index, limit) in limits.iter_mut().enumerate().take(end).skip(col) {
                    if matches!(tracks.get(index), Some(Track::Auto { .. })) {
                        let current = limit.unwrap_or(sizes[index]);
                        if share > current {
                            *limit = Some(share);
                        }
                    }
                }
            }
        }
    } else {
        for &(col, span, min, max) in intrinsics {
            if span <= 1 {
                continue;
            }
            let content: Vec<usize> = (col..(col + span).min(tracks.len()))
                .filter(|index| matches!(tracks.get(*index), Some(Track::Auto { .. })))
                .collect();
            if content.is_empty() {
                continue;
            }
            let current = span_size(&sizes, col, span, gap);
            if min > current {
                let share = (min - current) / content.len() as f32;
                for &index in &content {
                    sizes[index] += share;
                }
            }
            let autos: Vec<usize> = (col..(col + span).min(tracks.len()))
                .filter(|index| matches!(tracks.get(*index), Some(Track::Auto { .. })))
                .collect();
            if autos.is_empty() {
                continue;
            }
            let current_limit: f32 = (col..(col + span).min(tracks.len()))
                .map(|index| limits[index].unwrap_or(sizes[index]))
                .sum::<f32>()
                + gap * (span.saturating_sub(1)) as f32;
            if max > current_limit {
                let share = (max - current_limit) / autos.len() as f32;
                for &index in &autos {
                    let limit = limits[index].unwrap_or(sizes[index]);
                    limits[index] = Some(limit + share);
                }
            }
        }
    }
    for (index, track) in tracks.iter().enumerate() {
        if let Track::Auto { max: Some(cap), .. } = track {
            let limit = limits[index].unwrap_or(sizes[index]);
            limits[index] = Some(limit.min(*cap).max(sizes[index]));
            sizes[index] = sizes[index].min(*cap);
        }
    }
    if !definite {
        for (index, track) in tracks.iter().enumerate() {
            if matches!(track, Track::Auto { .. }) {
                sizes[index] = limits[index].unwrap_or(sizes[index]);
            }
        }
    }
    let total_gap = gap * (tracks.len().saturating_sub(1)) as f32;
    if definite {
        let free = (available - total_gap - sizes.iter().sum::<f32>()).max(0.0);
        let autos: Vec<usize> = tracks
            .iter()
            .enumerate()
            .filter(|(_, track)| matches!(track, Track::Auto { .. }))
            .map(|(index, _)| index)
            .collect();
        share_free(&autos, &limits, &mut sizes, free);
    }
    resolve_flex(
        tracks,
        &mut sizes,
        if definite { Some(available) } else { None },
        gap,
        intrinsics,
    );
    if definite && stretch {
        let free = (available - total_gap - sizes.iter().sum::<f32>()).max(0.0);
        if free > 0.0 {
            // Auto tracks share the leftover space, up to a `fit-content()` cap.
            let autos: Vec<usize> = tracks
                .iter()
                .enumerate()
                .filter(|(_, track)| matches!(track, Track::Auto { stretch: true, .. }))
                .map(|(index, _)| index)
                .collect();
            let caps: Vec<Option<f32>> = tracks
                .iter()
                .map(|track| match track {
                    Track::Auto { max, .. } => *max,
                    _ => Some(f32::NEG_INFINITY),
                })
                .collect();
            share_free(&autos, &caps, &mut sizes, free);
        }
    }
    sizes
}

/// Sizes the rows of the grid and returns their used heights.
pub(super) fn size_rows(
    tracks: &[Track],
    gap: f32,
    intrinsics: &[(usize, usize, f32, f32)],
    definite: Option<f32>,
    stretch: bool,
    independent: bool,
) -> Vec<f32> {
    let mut sizes: Vec<f32> = tracks
        .iter()
        .map(|track| match *track {
            Track::Px(value) => value,
            Track::Flex { min, .. } => min.max(0.0),
            Track::Auto { min, .. } => min.max(0.0),
        })
        .collect();
    let mut limits: Vec<Option<f32>> = tracks
        .iter()
        .zip(sizes.iter())
        .map(|(track, size)| match track {
            Track::Auto { max, .. } => Some(max.map_or(*size, |cap| cap.max(*size))),
            _ => Some(*size),
        })
        .collect();
    // Content tracks take the minimum contribution of their items, and the
    // auto tracks record the maximum contribution as their growth limit.
    if independent {
        // Grid-lanes containers: every auto-placed item contributes at every
        // position it can span. Each copy sizes its tracks directly, so a copy
        // next to a larger track does not add on top of that track's size.
        for &(row, span, min, _max) in intrinsics {
            if span == 0 {
                continue;
            }
            let end = (row + span).min(tracks.len());
            let mut fixed = 0.0;
            let mut content = 0usize;
            for (index, size) in sizes.iter().enumerate().take(end).skip(row) {
                if tracks.get(index).is_some_and(|track| takes_min(*track)) {
                    content += 1;
                } else if tracks.get(index).is_some() {
                    fixed += size.max(0.0);
                }
            }
            if content == 0 {
                continue;
            }
            let share = (min - fixed - gap * (span.saturating_sub(1)) as f32) / content as f32;
            if share <= 0.0 {
                continue;
            }
            for (index, size) in sizes.iter_mut().enumerate().take(end).skip(row) {
                if tracks.get(index).is_some_and(|track| takes_min(*track)) && share > *size {
                    *size = share;
                }
            }
        }
        for &(row, span, _min, max) in intrinsics {
            if span == 0 {
                continue;
            }
            let end = (row + span).min(tracks.len());
            let mut fixed = 0.0;
            let mut content = 0usize;
            for (index, size) in sizes.iter().enumerate().take(end).skip(row) {
                if matches!(tracks.get(index), Some(Track::Auto { .. })) {
                    content += 1;
                } else {
                    fixed += *size;
                }
            }
            if content == 0 {
                continue;
            }
            let share = (max - fixed - gap * (span.saturating_sub(1)) as f32) / content as f32;
            if share <= 0.0 {
                continue;
            }
            for (index, limit) in limits.iter_mut().enumerate().take(end).skip(row) {
                if matches!(tracks.get(index), Some(Track::Auto { .. })) {
                    let current = limit.unwrap_or(sizes[index]);
                    if share > current {
                        *limit = Some(share);
                    }
                }
            }
        }
    } else {
        for &(row, span, min, _max) in intrinsics {
            if span == 0 {
                continue;
            }
            let current = span_size(&sizes, row, span, gap);
            if min <= current {
                continue;
            }
            let content_tracks: Vec<usize> = (row..(row + span).min(tracks.len()))
                .filter(|index| tracks.get(*index).is_some_and(|track| takes_min(*track)))
                .collect();
            if content_tracks.is_empty() {
                continue;
            }
            let share = (min - current) / content_tracks.len() as f32;
            for index in content_tracks {
                sizes[index] += share;
            }
        }
        for &(row, span, _min, max) in intrinsics {
            if span == 0 {
                continue;
            }
            let autos: Vec<usize> = (row..(row + span).min(tracks.len()))
                .filter(|index| matches!(tracks.get(*index), Some(Track::Auto { .. })))
                .collect();
            if autos.is_empty() {
                continue;
            }
            let current_limit: f32 = (row..(row + span).min(tracks.len()))
                .map(|index| limits[index].unwrap_or(sizes[index]))
                .sum::<f32>()
                + gap * (span.saturating_sub(1)) as f32;
            if max > current_limit {
                let share = (max - current_limit) / autos.len() as f32;
                for index in autos {
                    let limit = limits[index].unwrap_or(sizes[index]);
                    limits[index] = Some(limit + share);
                }
            }
        }
    }
    for (index, track) in tracks.iter().enumerate() {
        if let Track::Auto { max: Some(cap), .. } = track {
            let limit = limits[index].unwrap_or(sizes[index]);
            limits[index] = Some(limit.min(*cap).max(sizes[index]));
            sizes[index] = sizes[index].min(*cap);
        }
    }
    if definite.is_none() {
        for (index, track) in tracks.iter().enumerate() {
            if matches!(track, Track::Auto { .. }) {
                sizes[index] = limits[index].unwrap_or(sizes[index]).max(sizes[index]);
            }
        }
    }
    let total_gap = gap * (tracks.len().saturating_sub(1)) as f32;
    if let Some(height) = definite {
        let free = (height - total_gap - sizes.iter().sum::<f32>()).max(0.0);
        let autos: Vec<usize> = tracks
            .iter()
            .enumerate()
            .filter(|(_, track)| matches!(track, Track::Auto { .. }))
            .map(|(index, _)| index)
            .collect();
        share_free(&autos, &limits, &mut sizes, free);
    }
    resolve_flex(tracks, &mut sizes, definite, gap, intrinsics);
    if let Some(height) = definite
        && stretch
    {
        let free = (height - total_gap - sizes.iter().sum::<f32>()).max(0.0);
        if free > 0.0 {
            let stretchable: Vec<usize> = tracks
                .iter()
                .enumerate()
                .filter(|(_, track)| matches!(track, Track::Auto { stretch: true, .. }))
                .map(|(index, _)| index)
                .collect();
            let caps: Vec<Option<f32>> = tracks
                .iter()
                .map(|track| match track {
                    Track::Auto { max, .. } => *max,
                    _ => Some(f32::NEG_INFINITY),
                })
                .collect();
            share_free(&stretchable, &caps, &mut sizes, free);
        }
    }
    sizes
}
