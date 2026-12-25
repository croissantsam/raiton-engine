//! Reading the grid properties from the computed style.
//!
//! The grid pass reads the track templates, the placement of one item, the
//! auto-placement flow, the gaps and the alignment here. Each value is parsed
//! against the content box of the container, which a percentage, an `em` or a
//! `calc()` needs.

use crate::*;
use zip_style::{ComputedStyle, PropertyId};

mod alignment;
mod templates;
mod tracks;

pub(crate) use alignment::{
    Align, Alignment, ContentAlign, align_content, align_items, align_self, content_flow,
    justify_content, justify_items, justify_self, share, swap_content,
};
pub(crate) use tracks::{
    Track, auto_repeat_listing, auto_repeat_segments, auto_tracks, marked_tracks,
    named_tracks_sized, parse_list,
};

/// One line of a `grid-row` or `grid-column` placement.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum Line {
    /// `auto`, or a named line this slice does not know.
    Auto,
    /// An explicit line number, which may be negative.
    Number(i32),
    /// `span n`: a count of tracks.
    Span(u32),
}

/// How `grid-auto-flow` places an item without a definite position.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) struct Flow {
    /// True when the flow advances in columns and grows new columns.
    pub(crate) column: bool,
    /// True when `dense` packs later items into earlier holes.
    pub(crate) dense: bool,
}

/// Reports whether the content of this box is a grid.
pub(crate) fn is_grid(style: Option<&ComputedStyle<'_>>) -> bool {
    let Some(style) = style else {
        return false;
    };
    let text = style.get(PropertyId::Display);
    let text = text.trim();
    text.eq_ignore_ascii_case("grid")
        || text.eq_ignore_ascii_case("inline-grid")
        || text.eq_ignore_ascii_case("inline grid")
        || text.eq_ignore_ascii_case("grid-lanes")
        || text.eq_ignore_ascii_case("inline-grid-lanes")
        || text.eq_ignore_ascii_case("inline grid-lanes")
}

/// Returns the intrinsic content width of a grid container when every column
/// track is a fixed size, for a float or positioned box that shrinks to fit.
pub(crate) fn intrinsic_width(style: Option<&ComputedStyle<'_>>, available: f32) -> Option<f32> {
    // A percentage gap contributes zero to intrinsic sizing, since no definite
    // inline size exists yet; an absolute part of a `calc()` still counts.
    let gap = gap(style, true, 0.0, None);
    // An auto repeat has no definite container size during intrinsic sizing,
    // so it contributes a single repetition. Layout uses the real size later.
    let value = style.map_or("", |style| style.get(PropertyId::GridTemplateColumns));
    let lowered = value.to_ascii_lowercase();
    let minimum = |property| {
        let text = style.map_or("", |style| style.get(property).trim());
        !text.is_empty() && !text.eq_ignore_ascii_case("auto") && !text.eq_ignore_ascii_case("none")
    };
    let aspect = style.map_or("", |style| style.get(PropertyId::AspectRatio).trim());
    let repeats_minimum = minimum(PropertyId::MinWidth)
        || minimum(PropertyId::MinHeight)
        || (!aspect.is_empty() && !aspect.eq_ignore_ascii_case("auto"));
    let base =
        if (lowered.contains("auto-fill") || lowered.contains("auto-fit")) && !repeats_minimum {
            0.0
        } else {
            available
        };
    let (tracks, fit) = marked_tracks(style, PropertyId::GridTemplateColumns, base, true, gap);
    if tracks.is_empty() || fit.iter().any(|eligible| *eligible) {
        return None;
    }
    let mut total = 0.0;
    for track in &tracks {
        match track {
            Track::Px(size) => total += size,
            _ => return None,
        }
    }
    Some(total + gap * (tracks.len().saturating_sub(1)) as f32)
}

/// Reads one placement line from its declared text.
pub(crate) fn line_text(text: &str) -> Line {
    let text = text.trim();
    if text.is_empty() || text.eq_ignore_ascii_case("auto") {
        return Line::Auto;
    }
    let mut words = text.split_whitespace();
    let first = words.next().unwrap_or("");
    if first.eq_ignore_ascii_case("span") {
        let count = words
            .next()
            .and_then(|word| word.parse::<u32>().ok())
            .unwrap_or(1);
        return Line::Span(count.max(1));
    }
    if let Ok(number) = first.parse::<i32>() {
        return if number == 0 {
            Line::Auto
        } else {
            Line::Number(number)
        };
    }
    // A named line without an area falls back to `auto`.
    Line::Auto
}

/// One area named by `grid-template-areas`, in track coordinates.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) struct Area {
    /// Start row track, zero based.
    pub(crate) row: usize,
    /// Number of rows the area spans.
    pub(crate) row_span: usize,
    /// Start column track, zero based.
    pub(crate) col: usize,
    /// Number of columns the area spans.
    pub(crate) col_span: usize,
}

/// Reads `grid-template-areas` into a map from area name to its rectangle.
pub(crate) fn areas(style: Option<&ComputedStyle<'_>>) -> std::collections::HashMap<String, Area> {
    let Some(style) = style else {
        return std::collections::HashMap::new();
    };
    let text = style.get(PropertyId::GridTemplateAreas);
    if text.trim().is_empty() || text.trim().eq_ignore_ascii_case("none") {
        return std::collections::HashMap::new();
    }
    let rows = quoted_rows(text);
    let mut map: std::collections::HashMap<String, Area> = std::collections::HashMap::new();
    for (row_index, row) in rows.iter().enumerate() {
        for (col_index, name) in row.iter().enumerate() {
            if name == "." || name.is_empty() {
                continue;
            }
            map.entry(name.clone())
                .and_modify(|area| {
                    area.row = area.row.min(row_index);
                    area.col = area.col.min(col_index);
                    let row_end = (row_index + 1).max(area.row + area.row_span);
                    let col_end = (col_index + 1).max(area.col + area.col_span);
                    area.row_span = row_end - area.row;
                    area.col_span = col_end - area.col;
                })
                .or_insert(Area {
                    row: row_index,
                    row_span: 1,
                    col: col_index,
                    col_span: 1,
                });
        }
    }
    map
}

/// Splits the quoted strings of `grid-template-areas` into rows of names.
fn quoted_rows(text: &str) -> Vec<Vec<String>> {
    let mut rows = Vec::new();
    let chars: Vec<char> = text.chars().collect();
    let mut index = 0;
    while index < chars.len() {
        let character = chars[index];
        index += 1;
        if character != '"' && character != '\'' {
            continue;
        }
        let quote = character;
        let mut content = String::new();
        while index < chars.len() {
            let next = chars[index];
            index += 1;
            if next == quote {
                break;
            }
            content.push(next);
        }
        let row: Vec<String> = content
            .split_whitespace()
            .map(|word| word.to_owned())
            .collect();
        rows.push(row);
    }
    rows
}

/// Reads `grid-auto-flow`.
pub(crate) fn flow(style: Option<&ComputedStyle<'_>>) -> Flow {
    let mut flow = Flow {
        column: false,
        dense: false,
    };
    let Some(style) = style else {
        return flow;
    };
    for word in style.get(PropertyId::GridAutoFlow).split_whitespace() {
        if word.eq_ignore_ascii_case("column") {
            flow.column = true;
        } else if word.eq_ignore_ascii_case("dense") {
            flow.dense = true;
        }
    }
    flow
}

/// Reads one gap: `normal` or a length.
pub(crate) fn gap(
    style: Option<&ComputedStyle<'_>>,
    horizontal: bool,
    width: f32,
    height: Option<f32>,
) -> f32 {
    let Some(style) = style else {
        return 0.0;
    };
    let property = if horizontal {
        PropertyId::ColumnGap
    } else {
        PropertyId::RowGap
    };
    let base = if horizontal {
        width
    } else {
        height.unwrap_or(0.0)
    };
    length(Some(style), property)
        .and_then(|length| length.resolve(base))
        .map_or(0.0, |value| value.max(0.0))
}

/// The direction and packing options of one grid lanes container.
#[derive(Clone, Copy, Debug, Default)]
pub(crate) struct LanesDirection {
    /// The explicit `row` or `column` keyword, when the value names one.
    pub(crate) axis: Option<bool>,
    /// True for `fill-reverse`: items stack backwards within their lane.
    pub(crate) fill_reverse: bool,
    /// True for `track-reverse`: lanes are placed in reverse visual order.
    pub(crate) track_reverse: bool,
}

/// Reads `grid-lanes-direction`.
pub(crate) fn lanes_direction(style: Option<&ComputedStyle<'_>>) -> LanesDirection {
    let Some(style) = style else {
        return LanesDirection::default();
    };
    let text = style
        .get(PropertyId::GridLanesDirection)
        .to_ascii_lowercase();
    let mut direction = LanesDirection::default();
    for word in text.split_whitespace() {
        if word.eq_ignore_ascii_case("row") {
            direction.axis = Some(false);
        } else if word.eq_ignore_ascii_case("column") {
            direction.axis = Some(true);
        } else if word.eq_ignore_ascii_case("fill-reverse") {
            direction.fill_reverse = true;
        } else if word.eq_ignore_ascii_case("track-reverse") {
            direction.track_reverse = true;
        }
    }
    direction
}

/// Reads `fit-tolerance` against the grid-axis content size of the container.
pub(crate) fn fit_tolerance(style: Option<&ComputedStyle<'_>>, grid_size: f32) -> f32 {
    let Some(style) = style else {
        return 0.0;
    };
    let font = font_size_px(style);
    let text = style.get(PropertyId::FitTolerance).trim();
    if text.eq_ignore_ascii_case("infinite") {
        return f32::INFINITY;
    }
    if text.is_empty() || text.eq_ignore_ascii_case("normal") {
        return font;
    }
    match Length::read(text, font) {
        Some(Length::Px(value)) => value.max(0.0),
        Some(Length::Percent(fraction)) => (fraction * grid_size).max(0.0),
        Some(Length::Calc { px, percent }) => (px + percent * grid_size).max(0.0),
        _ => font,
    }
}

/// Reports whether a grid lanes container uses dense packing.
pub(crate) fn lanes_dense(style: Option<&ComputedStyle<'_>>) -> bool {
    let Some(style) = style else {
        return false;
    };
    let pack = style.get(PropertyId::GridLanesPack);
    if pack
        .split_whitespace()
        .any(|word| word.eq_ignore_ascii_case("dense"))
    {
        return true;
    }
    style
        .get(PropertyId::GridAutoFlow)
        .split_whitespace()
        .any(|word| word.eq_ignore_ascii_case("dense"))
}
