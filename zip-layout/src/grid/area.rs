//! Named grid areas and their physical track ranges.

use super::placement;
use crate::grid_style;
use zip_style::{ComputedStyle, PropertyId};

/// Resolves one axis of an item's placement, with area names.
pub(super) fn axis_from(
    style: Option<&ComputedStyle<'_>>,
    start_property: PropertyId,
    end_property: PropertyId,
    explicit: usize,
    areas: &std::collections::HashMap<String, grid_style::Area>,
    line_names: &[Vec<String>],
    row_axis: bool,
) -> placement::Axis {
    let start_text = style
        .map_or("auto", |style| style.get(start_property))
        .trim();
    let end_text = style.map_or("auto", |style| style.get(end_property)).trim();
    if !start_text.eq_ignore_ascii_case("auto")
        && start_text.eq_ignore_ascii_case(end_text)
        && let Some(area) = areas.get(start_text)
    {
        return placement::Axis::Definite {
            start: if row_axis { area.row } else { area.col },
            span: if row_axis {
                area.row_span
            } else {
                area.col_span
            },
        };
    }
    if !start_text.eq_ignore_ascii_case("auto") && start_text.eq_ignore_ascii_case(end_text) {
        let start_name = format!("{start_text}-start");
        let end_name = format!("{end_text}-end");
        let start = named_line(&start_name, areas, line_names, false, row_axis);
        let end = named_line(&end_name, areas, line_names, true, row_axis);
        if !matches!(start, grid_style::Line::Auto) || !matches!(end, grid_style::Line::Auto) {
            return placement::resolve(start, end, explicit);
        }
    }
    let start = named_line(start_text, areas, line_names, false, row_axis);
    let end = named_line(end_text, areas, line_names, true, row_axis);
    placement::resolve(start, end, explicit)
}

/// The grid area axis whose physical range is computed.
pub(super) struct AreaAxis<'a> {
    /// The `grid-*-start` value of the area.
    pub(super) start_text: &'a str,
    /// The `grid-*-end` value of the area.
    pub(super) end_text: &'a str,
    /// The named areas of the container.
    pub(super) areas: &'a std::collections::HashMap<String, grid_style::Area>,
    /// The line names of the axis.
    pub(super) line_names: &'a [Vec<String>],
    /// True for the row axis.
    pub(super) row_axis: bool,
    /// Physical starts of the tracks.
    pub(super) positions: &'a [f32],
    /// Sizes of the tracks.
    pub(super) sizes: &'a [f32],
    /// Physical start of the grid container.
    pub(super) origin: f32,
    /// Physical extent of the grid container.
    pub(super) extent: f32,
    /// Padding on the start side of the axis.
    pub(super) pad_start: f32,
    /// Padding on the end side of the axis.
    pub(super) pad_end: f32,
    /// True when the axis starts on its high physical side.
    pub(super) reverse: bool,
    /// Number of explicit tracks on the axis.
    pub(super) explicit: usize,
}

/// Returns the physical range of one axis of a grid area used as the
/// containing block of an absolutely positioned child.
///
/// An `auto` line sits on the padding edge of the grid container, and a line
/// outside the explicit grid clamps to that edge. `reverse` means the axis
/// starts on its high physical side; `positions` are the physical starts of
/// the tracks.
pub(super) fn area_axis(axis: AreaAxis<'_>) -> (f32, f32) {
    let AreaAxis {
        start_text,
        end_text,
        areas,
        line_names,
        row_axis,
        positions,
        sizes,
        origin,
        extent,
        pad_start,
        pad_end,
        reverse,
        explicit,
    } = axis;
    #[derive(Clone, Copy)]
    enum Place {
        Auto,
        Line(i32),
        Span(i32),
    }
    let place = |text: &str, end: bool| -> Place {
        match named_line(text, areas, line_names, end, row_axis) {
            grid_style::Line::Auto => Place::Auto,
            grid_style::Line::Number(number) if number > 0 => Place::Line(number),
            grid_style::Line::Number(number) => Place::Line(explicit as i32 + 2 + number),
            grid_style::Line::Span(count) => Place::Span(count.max(1) as i32),
        }
    };
    let start = place(start_text, false);
    let end = place(end_text, true);
    let tracks: Vec<(f32, f32)> = positions
        .iter()
        .zip(sizes.iter())
        .map(|(&position, &size)| {
            let offset = if reverse {
                origin + extent - (position + size)
            } else {
                position - origin
            };
            (offset, offset + size)
        })
        .collect();
    let count = tracks.len() as i32;
    let line_start = |line: i32| -> f32 {
        if line <= 0 {
            -pad_start
        } else if line <= count {
            tracks[(line - 1) as usize].0
        } else if line == count + 1 {
            tracks.last().map_or(0.0, |track| track.1)
        } else {
            extent + pad_end
        }
    };
    let line_end = |line: i32| -> f32 {
        if line <= 0 {
            -pad_start
        } else if line == 1 {
            tracks.first().map_or(0.0, |track| track.0)
        } else if line <= count + 1 {
            tracks[(line - 2) as usize].1
        } else {
            extent + pad_end
        }
    };
    let (begin, finish) = match (start, end) {
        (Place::Auto, Place::Auto) => (-pad_start, extent + pad_end),
        (Place::Auto, Place::Line(line)) => (-pad_start, line_end(line)),
        (Place::Auto, Place::Span(span)) => (-pad_start, line_end(1 + span)),
        (Place::Line(line), Place::Auto) => (line_start(line), extent + pad_end),
        (Place::Span(span), Place::Auto) => (line_start(1), line_end(1 + span)),
        (Place::Line(a), Place::Line(b)) if a <= b => (line_start(a), line_end(b)),
        (Place::Line(a), Place::Line(b)) => (line_start(b), line_end(a)),
        (Place::Line(line), Place::Span(span)) => (line_start(line), line_end(line + span)),
        (Place::Span(span), Place::Line(line)) => (line_start(line - span), line_end(line)),
        (Place::Span(a), Place::Span(b)) => (line_start(1), line_end(1 + a.max(b))),
    };
    if reverse {
        let base = origin + extent;
        (base - finish, base - begin)
    } else {
        (origin + begin, origin + finish)
    }
}

/// Reads one placement line, resolving an area name to its edge line.
fn named_line(
    text: &str,
    areas: &std::collections::HashMap<String, grid_style::Area>,
    line_names: &[Vec<String>],
    end: bool,
    row_axis: bool,
) -> grid_style::Line {
    let trimmed = text.trim();
    if let Some(area) = areas.get(trimmed) {
        let line = if row_axis { area.row } else { area.col };
        let span = if row_axis {
            area.row_span
        } else {
            area.col_span
        };
        let number = if end { line + span + 1 } else { line + 1 };
        return grid_style::Line::Number(number as i32);
    }
    // A named grid area also creates `<area>-start` and `<area>-end` lines.
    for (suffix, is_end) in [("-start", false), ("-end", true)] {
        if let Some(base) = trimmed.strip_suffix(suffix) {
            if let Some(area) = areas.get(base) {
                let line = if row_axis { area.row } else { area.col };
                let span = if row_axis {
                    area.row_span
                } else {
                    area.col_span
                };
                let number = if is_end { line + span + 1 } else { line + 1 };
                return grid_style::Line::Number(number as i32);
            }
        }
    }
    let mut name: Option<&str> = None;
    let mut number: Option<i32> = None;
    let mut span = false;
    for word in trimmed.split_whitespace() {
        if word.eq_ignore_ascii_case("span") {
            span = true;
        } else if let Ok(value) = word.parse::<i32>() {
            if value != 0 {
                number = Some(value);
            }
        } else if name.is_none() && !word.eq_ignore_ascii_case("auto") {
            name = Some(word);
        }
    }
    if let Some(name) = name {
        let matches: Vec<i32> = line_names
            .iter()
            .enumerate()
            .filter(|(_, names)| {
                names
                    .iter()
                    .any(|candidate| candidate.eq_ignore_ascii_case(name))
            })
            .map(|(index, _)| index as i32 + 1)
            .collect();
        if let Some(found) = resolve_named(&matches, number.unwrap_or(1)) {
            if span {
                return grid_style::Line::Span((number.unwrap_or(1)).unsigned_abs().max(1));
            }
            return grid_style::Line::Number(found);
        }
        if span {
            return grid_style::Line::Span((number.unwrap_or(1)).unsigned_abs().max(1));
        }
        return grid_style::Line::Auto;
    }
    grid_style::line_text(text)
}

/// Selects the nth line of one name, counting from the end for a negative
/// number.
fn resolve_named(matches: &[i32], number: i32) -> Option<i32> {
    if number > 0 {
        matches.get((number - 1) as usize).copied()
    } else {
        let back = (-number) as usize;
        matches
            .len()
            .checked_sub(back)
            .and_then(|index| matches.get(index).copied())
    }
}
