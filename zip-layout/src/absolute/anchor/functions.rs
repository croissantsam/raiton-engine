//! The `anchor()` and `anchor-size()` functions and the anchor side lookup.

use super::lookup::AnchorRect;
use crate::*;
use zip_style::{ComputedStyle, PropertyId};

impl AnchorRect {
    /// Returns the coordinate of one anchor side.
    pub(super) fn side(&self, word: &str) -> Option<f32> {
        match word.to_ascii_lowercase().as_str() {
            "top" => Some(self.y),
            "bottom" => Some(self.y + self.height),
            "left" => Some(self.x),
            "right" => Some(self.x + self.width),
            "center" => None,
            "start" => Some(if self.rtl {
                self.x + self.width
            } else {
                self.x
            }),
            "end" => Some(if self.rtl {
                self.x
            } else {
                self.x + self.width
            }),
            _ => None,
        }
    }
}

/// Splits the first `name(…)` call out of `text`.
///
/// Returns the inside of the call and the text around it, so a call inside
/// `calc()` can still contribute the rest of the sum.
fn call_parts<'a>(text: &'a str, name: &str) -> Option<(&'a str, String)> {
    let lower = text.to_ascii_lowercase();
    let start = lower.find(name)?;
    let before = text.get(..start)?;
    let rest = text.get(start + name.len()..)?;
    let mut depth = 1usize;
    let mut end = None;
    for (index, ch) in rest.char_indices() {
        match ch {
            '(' => depth += 1,
            ')' => {
                depth -= 1;
                if depth == 0 {
                    end = Some(index);
                    break;
                }
            }
            _ => {}
        }
    }
    let end = end?;
    let inner = rest.get(..end)?;
    let after = rest.get(end + 1..)?;
    Some((inner, format!("{before} {after}")))
}

/// Reads the length terms outside an anchor call, as in `calc(anchor(…) + 5px)`.
fn outside_offset(text: &str, base: f32, font: f32) -> f32 {
    let mut total = 0.0;
    let mut sign = 1.0f32;
    let mut token = String::new();
    let flush = |token: &mut String, sign: &mut f32, total: &mut f32| {
        let word = token.trim_matches(|c: char| c == '(' || c == ')').trim();
        if !word.is_empty()
            && let Some(value) = offset_px(word, base, *sign * font)
        {
            *total += *sign * value;
        }
        token.clear();
        *sign = 1.0;
    };
    for ch in text.chars() {
        if ch == '+' || ch == '-' {
            flush(&mut token, &mut sign, &mut total);
            sign = if ch == '-' { -1.0 } else { 1.0 };
        } else if ch.is_whitespace() || ch == '(' || ch == ')' || ch == ',' {
            flush(&mut token, &mut sign, &mut total);
        } else {
            token.push(ch);
        }
    }
    flush(&mut token, &mut sign, &mut total);
    total
}

/// Resolves one length or percentage offset in an anchor function.
fn offset_px(word: &str, base: f32, font: f32) -> Option<f32> {
    let word = word.trim();
    if word.is_empty() {
        return Some(0.0);
    }
    if let Some(percent) = word.strip_suffix('%') {
        return percent
            .trim()
            .parse::<f32>()
            .ok()
            .map(|value| base * value / 100.0);
    }
    crate::pixel(word)
        .or_else(|| crate::Length::read(word, font).and_then(|length| length.resolve(font)))
}

/// Resolves `anchor(…)` in an inset property to its value in CSS pixels from
/// the containing block edge, or `None` when the property has no anchor call.
pub(in crate::absolute) fn inset(
    style: Option<&ComputedStyle<'_>>,
    property: PropertyId,
    rect: Option<AnchorRect>,
    containing: Containing,
) -> Option<f32> {
    let style = style?;
    let (inner, outside) = call_parts(style.get(property), "anchor(")?;
    let rect = rect?;
    let font = font_size_px(style);
    let horizontal = matches!(property, PropertyId::Left | PropertyId::Right);
    let base = if horizontal {
        containing.width
    } else {
        containing.height.unwrap_or(0.0)
    };
    let mut side_value = None;
    let mut offset = outside_offset(&outside, base, font);
    for word in inner.split(|c: char| c.is_whitespace() || c == ',') {
        let word = word.trim();
        if word.is_empty() || word.starts_with("--") {
            continue;
        }
        let word = if word.eq_ignore_ascii_case("outside") {
            match property {
                PropertyId::Top => "bottom",
                PropertyId::Bottom => "top",
                PropertyId::Left => "right",
                PropertyId::Right => "left",
                _ => word,
            }
        } else if word.eq_ignore_ascii_case("inside") {
            match property {
                PropertyId::Top => "top",
                PropertyId::Bottom => "bottom",
                PropertyId::Left => "left",
                PropertyId::Right => "right",
                _ => word,
            }
        } else {
            word
        };
        if let Some(value) = rect.side(word) {
            side_value = Some(value);
        } else if let Some(value) = offset_px(word, base, font) {
            offset += value;
        }
    }
    let value = match side_value {
        Some(side) => side + offset,
        None => {
            let center = if horizontal {
                rect.x + rect.width / 2.0
            } else {
                rect.y + rect.height / 2.0
            };
            center + offset
        }
    };
    match property {
        PropertyId::Left => Some(value - containing.x),
        PropertyId::Right => Some(containing.x + containing.width - value),
        PropertyId::Top => Some(value - containing.y),
        PropertyId::Bottom => Some(containing.y + containing.height? - value),
        _ => None,
    }
}

/// Resolves `anchor-size(…)` in a size property to CSS pixels.
pub(in crate::absolute) fn size(
    style: Option<&ComputedStyle<'_>>,
    property: PropertyId,
    rect: Option<AnchorRect>,
    base: f32,
) -> Option<f32> {
    let style = style?;
    let (inner, outside) = call_parts(style.get(property), "anchor-size(")?;
    let rect = rect?;
    let font = font_size_px(style);
    let mut value = None;
    let mut offset = outside_offset(&outside, base, font);
    for word in inner.split(|c: char| c.is_whitespace() || c == ',') {
        let word = word.trim();
        if word.is_empty() || word.starts_with("--") {
            continue;
        }
        match word.to_ascii_lowercase().as_str() {
            "width" | "inline" | "self-width" | "self-inline" => value = Some(rect.width),
            "height" | "block" | "self-height" | "self-block" => value = Some(rect.height),
            _ => {
                if let Some(extra) = offset_px(word, base, font) {
                    offset += extra;
                }
            }
        }
    }
    let value = value.unwrap_or(0.0) + offset;
    Some(value)
}

/// Reports whether an inset property names an `anchor()` call.
pub(in crate::absolute) fn inset_uses_anchor(
    style: Option<&ComputedStyle<'_>>,
    property: PropertyId,
) -> bool {
    style.is_some_and(|style| style.get(property).contains("anchor("))
}

/// Reports whether a size property names an `anchor-size()` call.
pub(in crate::absolute) fn size_uses_anchor(
    style: Option<&ComputedStyle<'_>>,
    property: PropertyId,
) -> bool {
    style.is_some_and(|style| style.get(property).contains("anchor-size("))
}
