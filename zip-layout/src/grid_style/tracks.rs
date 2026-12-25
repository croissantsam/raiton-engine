//! Reading grid track lists.

use super::templates::{auto_repeat_listing as template_auto_repeat_listing, parse_template};
use crate::*;
use zip_style::{ComputedStyle, PropertyId};

/// One track of the grid, after its size expression is read.
#[derive(Clone, Copy, Debug, PartialEq)]
pub(crate) enum Track {
    /// A fixed size, in CSS pixels.
    Px(f32),
    /// A flexible track: a minimum in pixels and an `fr` factor.
    Flex {
        /// The minimum size, in CSS pixels.
        min: f32,
        /// The flex factor.
        fr: f32,
        /// True when the minimum is `auto` and takes the content minimum.
        auto_min: bool,
    },
    /// A content-sized track: a minimum and an optional maximum.
    Auto {
        /// The minimum size, in CSS pixels.
        min: f32,
        /// The maximum size, when the template names one.
        max: Option<f32>,
        /// True when the max track sizing function is `auto`, so
        /// `align-content`/`justify-content` stretch may grow it.
        stretch: bool,
        /// True when the minimum sizing function is `max-content`.
        max_content: bool,
        /// True when the maximum sizing function is `max-content`.
        max_content_max: bool,
    },
}

/// Reads the track list of one property against a base size.
///
/// `gap` is the gap of the axis, which an `auto-fill` or `auto-fit` repeat
/// needs to count its repetitions. Returns an empty list for `none` or a form
/// the reader does not know.
pub(crate) fn tracks(
    style: Option<&ComputedStyle<'_>>,
    property: PropertyId,
    base: f32,
    definite: bool,
    gap: f32,
) -> Vec<Track> {
    let Some(style) = style else {
        return Vec::new();
    };
    let font = font_size_px(style);
    parse_tracks(style.get(property), base, font, definite, gap)
}

/// Reads the track list of one property and marks the tracks that come from
/// an `auto-fit` repeat, which collapse when no item touches them.
pub(crate) fn marked_tracks(
    style: Option<&ComputedStyle<'_>>,
    property: PropertyId,
    base: f32,
    definite: bool,
    gap: f32,
) -> (Vec<Track>, Vec<bool>) {
    let Some(style) = style else {
        return (Vec::new(), Vec::new());
    };
    let font = font_size_px(style);
    let template = parse_template(style.get(property), base, font, definite, gap);
    template.into_tracks()
}

/// Reads one track template with line names and an optional hypothetical size
/// for each track of a relaxed auto repeat.
pub(crate) fn named_tracks_sized(
    style: Option<&ComputedStyle<'_>>,
    property: PropertyId,
    base: f32,
    definite: bool,
    gap: f32,
    repeat_sizes: Option<&[f32]>,
    repeat_limit: Option<usize>,
) -> (Vec<Track>, Vec<bool>, Vec<Vec<String>>) {
    let Some(style) = style else {
        return (Vec::new(), Vec::new(), Vec::new());
    };
    let font = font_size_px(style);
    let template = super::templates::parse_template_sized(
        style.get(property),
        base,
        font,
        definite,
        gap,
        repeat_sizes,
        repeat_limit,
    );
    let lines = template.lines.clone();
    let (tracks, fit) = template.into_tracks();
    (tracks, fit, lines)
}

/// Returns the repeated listing of a top-level auto repeat in a track list.
pub(crate) fn auto_repeat_listing(value: &str) -> Option<String> {
    template_auto_repeat_listing(value)
}

/// Splits a track template of a style property around its auto repeat.
pub(crate) fn auto_repeat_segments(
    style: Option<&ComputedStyle<'_>>,
    property: PropertyId,
    base: f32,
    definite: bool,
    gap: f32,
) -> Option<(Vec<Track>, String, Vec<Track>)> {
    let style = style?;
    let font = font_size_px(style);
    super::templates::auto_repeat_segments(style.get(property), base, font, definite, gap)
}

/// Parses a plain track list against a base size.
pub(crate) fn parse_list(
    style: Option<&ComputedStyle<'_>>,
    value: &str,
    base: f32,
    gap: f32,
) -> Vec<Track> {
    let font = style.map_or(16.0, font_size_px);
    parse_tracks(value, base, font, true, gap)
}

/// Parses a track list against a base size.
///
/// When `definite` is false, a percentage track has no base to resolve against
/// and counts as `auto`, as CSS says for a percentage row in an auto-height
/// grid.
pub(crate) fn parse_tracks(
    value: &str,
    base: f32,
    font: f32,
    definite: bool,
    gap: f32,
) -> Vec<Track> {
    parse_template(value, base, font, definite, gap)
        .into_tracks()
        .0
}

/// Splits `text` on the first top-level comma.
pub(crate) fn split_once_top(text: &str, separator: char) -> Option<(&str, &str)> {
    let mut depth = 0_i32;
    let mut quote: Option<char> = None;
    for (index, character) in text.char_indices() {
        if let Some(open) = quote {
            if character == open {
                quote = None;
            }
            continue;
        }
        match character {
            '\'' | '"' => quote = Some(character),
            '(' => depth += 1,
            ')' => depth -= 1,
            other if other == separator && depth == 0 => {
                return Some((&text[..index], &text[index + character.len_utf8()..]));
            }
            _ => {}
        }
    }
    None
}

/// Reads the tracks of `grid-auto-columns` or `grid-auto-rows`, falling back
/// to one `auto` track.
pub(crate) fn auto_tracks(
    style: Option<&ComputedStyle<'_>>,
    property: PropertyId,
    base: f32,
) -> Vec<Track> {
    let tracks = tracks(style, property, base, true, 0.0);
    if tracks.is_empty() {
        vec![Track::Auto {
            min: 0.0,
            max: None,
            stretch: true,
            max_content: false,
            max_content_max: false,
        }]
    } else {
        tracks
    }
}
