//! Block overflow ellipsis, from `line-clamp`.

use super::lines::{Line, Placed};
use super::style::TextStyle;
use crate::font::FontSet;
use zip_style::{ComputedStyle, PropertyId};

/// The parsed `line-clamp` value of one block container.
pub(super) struct Clamp {
    /// Maximum number of lines kept.
    pub(super) lines: usize,
    /// The ellipsis text, or `None` for `no-ellipsis`.
    pub(super) ellipsis: Option<String>,
}

/// Reads one CSS string token, returning its text and the rest of the input.
fn read_string(text: &str) -> Option<(String, &str)> {
    let quote = text.chars().next()?;
    if quote != '"' && quote != '\'' {
        return None;
    }
    let mut out = String::new();
    let mut rest = &text[quote.len_utf8()..];
    while let Some(character) = rest.chars().next() {
        rest = &rest[character.len_utf8()..];
        if character == quote {
            return Some((out, rest));
        }
        if character != '\\' {
            out.push(character);
            continue;
        }
        let mut hex = String::new();
        while hex.len() < 6
            && let Some(next) = rest.chars().next()
            && next.is_ascii_hexdigit()
        {
            hex.push(next);
            rest = &rest[next.len_utf8()..];
        }
        if !hex.is_empty() {
            if let Ok(code) = u32::from_str_radix(&hex, 16)
                && let Some(decoded) = char::from_u32(code)
            {
                out.push(decoded);
            }
            if rest.starts_with(char::is_whitespace)
                && let Some(next) = rest.chars().next()
            {
                rest = &rest[next.len_utf8()..];
            }
            continue;
        }
        if let Some(next) = rest.chars().next() {
            rest = &rest[next.len_utf8()..];
            out.push(next);
        }
    }
    None
}

/// Reports whether a style has no line clamp, so a clamp may come from an
/// ancestor block.
pub(super) fn is_none(style: &ComputedStyle<'_>) -> bool {
    let text = style.get(PropertyId::LineClamp).trim();
    text.is_empty() || text.eq_ignore_ascii_case("none")
}

/// Reads `line-clamp`, with `line_height` and `content_width` in CSS pixels.
///
/// `None` means no clamping: `none`, `auto` without a height limit, or a value
/// this reader does not know.
pub(super) fn read(
    style: Option<&ComputedStyle<'_>>,
    content_width: f32,
    line_height: f32,
) -> Option<Clamp> {
    let style = style?;
    let text = style.get(PropertyId::LineClamp).trim();
    if text.is_empty() || text.eq_ignore_ascii_case("none") {
        return None;
    }
    let mut lines: Option<usize> = None;
    let mut auto = false;
    let mut no_ellipsis = false;
    let mut custom: Option<String> = None;
    let mut rest = text;
    while !rest.is_empty() {
        rest = rest.trim_start();
        if rest.is_empty() {
            break;
        }
        if rest.starts_with('"') || rest.starts_with('\'') {
            let (value, tail) = read_string(rest)?;
            custom = Some(value);
            rest = tail;
            continue;
        }
        let end = rest
            .find(|character: char| character.is_whitespace())
            .unwrap_or(rest.len());
        let word = &rest[..end];
        rest = &rest[end..];
        if word.eq_ignore_ascii_case("auto") {
            auto = true;
        } else if word.eq_ignore_ascii_case("no-ellipsis") {
            no_ellipsis = true;
        } else if let Ok(value) = word.parse::<usize>() {
            lines = Some(value);
        } else {
            return None;
        }
    }
    if auto && lines.is_none() {
        let height = height_limit(style, content_width, line_height)?;
        let count = (height / line_height.max(f32::EPSILON)).floor() as usize;
        lines = Some(count);
    }
    let count = lines?;
    // `block-ellipsis: ""` means no ellipsis, as `no-ellipsis` does: it must
    // not displace content. In `line-clamp`, an empty string names the same.
    let empty = custom.as_deref().is_some_and(str::is_empty);
    let ellipsis = if no_ellipsis || empty {
        None
    } else {
        Some(custom.unwrap_or_else(|| "\u{2026}".to_owned()))
    };
    Some(Clamp {
        lines: count,
        ellipsis,
    })
}

/// Resolves the block size constraint of `line-clamp: auto` in CSS pixels.
///
/// The constraint is the smaller of a definite `height` and a definite
/// `max-height`, raised to `min-height` when one exists. `None` means no
/// constraint: neither `height` nor `max-height` is definite, and a
/// `min-height` alone does not clamp.
fn height_limit(style: &ComputedStyle<'_>, content_width: f32, line_height: f32) -> Option<f32> {
    let height = limit_px(style, PropertyId::Height, content_width, line_height);
    let max = limit_px(style, PropertyId::MaxHeight, content_width, line_height);
    let limit = match (height, max) {
        (Some(height), Some(max)) => height.min(max),
        (Some(height), None) => height,
        (None, Some(max)) => max,
        (None, None) => return None,
    };
    let min = limit_px(style, PropertyId::MinHeight, content_width, line_height);
    Some(min.map_or(limit, |floor| floor.max(limit)))
}

/// Resolves one block size property, with `lh` against `line_height`.
fn limit_px(
    style: &ComputedStyle<'_>,
    property: PropertyId,
    content_width: f32,
    line_height: f32,
) -> Option<f32> {
    let text = style.get(property).trim();
    if text.is_empty() || text.eq_ignore_ascii_case("auto") || text.eq_ignore_ascii_case("none") {
        return None;
    }
    if let Some(number) = text.strip_suffix("lh") {
        return number
            .trim()
            .parse::<f32>()
            .ok()
            .map(|value| value * line_height);
    }
    crate::length_px(Some(style), property, content_width)
}

/// Reports whether a line may break between two placed items.
fn breakable(before: &Placed, after: &Placed) -> bool {
    if before.space || after.space {
        return true;
    }
    if before.inline.is_some() || after.inline.is_some() {
        return true;
    }
    if let (Some(first), Some(second)) = (before.character, after.character)
        && before.glyph
        && after.glyph
    {
        return before.style.break_anywhere
            || after.style.break_anywhere
            || after.style.break_words
            || after.style.breaks_between(first, second);
    }
    false
}

/// Recomputes the x positions and width of items from `start`.
fn relayout(line: &mut Line, start: usize, x: f32) {
    let mut cursor = x;
    for placed in &mut line.placed[start..] {
        placed.x = cursor;
        cursor += placed.width;
    }
    line.width = cursor;
}

/// Tolerance, in CSS pixels, for an item that fits a line exactly.
const FIT_TOLERANCE: f32 = 0.001;

/// Applies the clamp to the lines of one block.
///
/// `overflow` tells that more content follows these lines in the same clamp
/// scope. When it is true, the ellipsis is added even on a line that is the
/// last kept line by itself, as the text pass holds the clamp point there.
pub(super) fn apply(
    mut lines: Vec<Line>,
    clamp: &Clamp,
    style: TextStyle,
    fonts: &FontSet,
    width: f32,
    overflow: bool,
) -> Vec<Line> {
    let keep = clamp.lines;
    if lines.len() <= keep && !overflow {
        return lines;
    }
    if lines.len() < keep {
        return lines;
    }
    if keep == 0 {
        lines.clear();
        return lines;
    }
    lines.truncate(keep);
    let Some(ellipsis) = &clamp.ellipsis else {
        return lines;
    };
    let Some(last) = lines.last_mut() else {
        return lines;
    };
    // The ellipsis is styled by the root inline box of the block, not by
    // the last span or inline box that held the text before it.
    let glyph_style = style;
    let advance: f32 = ellipsis
        .chars()
        .map(|character| glyph_style.glyph_width(character, fonts))
        .sum();
    // Find the last break opportunity whose prefix still fits the ellipsis.
    let mut keep_count: Option<usize> = None;
    let mut prefix = last.width;
    let mut index = last.placed.len();
    while index > 0 {
        if prefix + advance <= width + FIT_TOLERANCE
            && (index == last.placed.len()
                || breakable(&last.placed[index - 1], &last.placed[index]))
        {
            keep_count = Some(index);
            break;
        }
        index -= 1;
        prefix -= last.placed[index].width;
    }
    let start_x = last.placed.first().map_or(0.0, |placed| placed.x);
    if let Some(mut count) = keep_count {
        while count > 0 && (last.placed[count - 1].space || last.placed[count - 1].glue) {
            count -= 1;
        }
        last.placed.truncate(count);
        relayout(last, 0, start_x);
    } else {
        // A single word that cannot fit even after cutting: remove trailing
        // glyphs until the ellipsis fits, keeping at least an empty line.
        while last.width + advance > width + FIT_TOLERANCE && !last.placed.is_empty() {
            if let Some(item) = last.placed.pop() {
                last.width -= item.width;
            }
        }
        relayout(last, 0, start_x);
    }
    let line_height = glyph_style.line_height;
    for character in ellipsis.chars() {
        let step = glyph_style.glyph_width(character, fonts);
        let x = last.width;
        last.placed.push(Placed {
            x,
            width: step,
            style: glyph_style,
            glyph: true,
            character: Some(character),
            space: false,
            keep: false,
            glue: false,
            hang: false,
            control: None,
            inline: None,
            dy: 0.0,
        });
        last.width += step;
        last.height = last.height.max(line_height);
    }
    let _ = (style, fonts);
    lines
}
