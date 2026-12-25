//! Expansion of one declaration into its longhand candidates.

use super::LogicalWriting;
use crate::property::PropertyId;
use crate::value;

mod border;
mod flow;
mod grid;
mod parts;
mod radius;
mod rule;
mod text;

/// Expands one declaration into the longhands of `out`.
pub(super) fn expand_properties<'v>(
    name: &str,
    value: &'v str,
    writing: LogicalWriting,
    legacy_box: bool,
    add: &mut impl FnMut(PropertyId, &'v str, usize),
) -> usize {
    let name = name
        .strip_prefix("-webkit-")
        .filter(|rest| rest.starts_with("mask"))
        .unwrap_or(name);
    let wide = ["inherit", "initial", "unset", "revert"]
        .iter()
        .any(|keyword| value.trim().eq_ignore_ascii_case(keyword));
    if name.eq_ignore_ascii_case("all") {
        if wide {
            for property in PropertyId::ALL {
                if property != PropertyId::Direction
                    && property != PropertyId::UnicodeBidi
                    && !property.is_internal()
                {
                    add(property, value.trim(), 0);
                }
            }
        }
        return 0;
    }
    if wide {
        if let Some(property) = PropertyId::from_name(name) {
            add(property, value, 0);
            let sides: &[(usize, PropertyId)] = match property {
                PropertyId::BorderWidth => &[
                    (1, PropertyId::BorderTopWidth),
                    (2, PropertyId::BorderRightWidth),
                    (3, PropertyId::BorderBottomWidth),
                    (4, PropertyId::BorderLeftWidth),
                ],
                PropertyId::BorderStyle => &[
                    (1, PropertyId::BorderTopStyle),
                    (2, PropertyId::BorderRightStyle),
                    (3, PropertyId::BorderBottomStyle),
                    (4, PropertyId::BorderLeftStyle),
                ],
                PropertyId::BorderColor => &[
                    (1, PropertyId::BorderTopColor),
                    (2, PropertyId::BorderRightColor),
                    (3, PropertyId::BorderBottomColor),
                    (4, PropertyId::BorderLeftColor),
                ],
                PropertyId::Overflow => &[(1, PropertyId::OverflowY)],
                _ => &[],
            };
            for &(offset, longhand) in sides {
                add(longhand, value, offset);
            }
            return 0;
        }
        let lower = name.to_ascii_lowercase();
        let longhands: &[PropertyId] = match lower.as_str() {
            "border" => &[
                PropertyId::BorderWidth,
                PropertyId::BorderStyle,
                PropertyId::BorderColor,
                PropertyId::BorderTopWidth,
                PropertyId::BorderRightWidth,
                PropertyId::BorderBottomWidth,
                PropertyId::BorderLeftWidth,
                PropertyId::BorderTopStyle,
                PropertyId::BorderRightStyle,
                PropertyId::BorderBottomStyle,
                PropertyId::BorderLeftStyle,
                PropertyId::BorderTopColor,
                PropertyId::BorderRightColor,
                PropertyId::BorderBottomColor,
                PropertyId::BorderLeftColor,
            ],
            "border-top" => &[
                PropertyId::BorderTopWidth,
                PropertyId::BorderTopStyle,
                PropertyId::BorderTopColor,
            ],
            "border-right" => &[
                PropertyId::BorderRightWidth,
                PropertyId::BorderRightStyle,
                PropertyId::BorderRightColor,
            ],
            "border-bottom" => &[
                PropertyId::BorderBottomWidth,
                PropertyId::BorderBottomStyle,
                PropertyId::BorderBottomColor,
            ],
            "border-left" => &[
                PropertyId::BorderLeftWidth,
                PropertyId::BorderLeftStyle,
                PropertyId::BorderLeftColor,
            ],
            "margin" => &[
                PropertyId::MarginTop,
                PropertyId::MarginRight,
                PropertyId::MarginBottom,
                PropertyId::MarginLeft,
            ],
            "padding" => &[
                PropertyId::PaddingTop,
                PropertyId::PaddingRight,
                PropertyId::PaddingBottom,
                PropertyId::PaddingLeft,
            ],
            "background" => &[
                PropertyId::BackgroundColor,
                PropertyId::BackgroundImage,
                PropertyId::BackgroundRepeat,
                PropertyId::BackgroundPosition,
                PropertyId::BackgroundSize,
                PropertyId::BackgroundClip,
                PropertyId::BackgroundOrigin,
                PropertyId::BackgroundAttachment,
                PropertyId::BackgroundImage2,
                PropertyId::BackgroundRepeat2,
                PropertyId::BackgroundPosition2,
                PropertyId::BackgroundSize2,
                PropertyId::BackgroundClip2,
                PropertyId::BackgroundOrigin2,
                PropertyId::BackgroundAttachment2,
            ],
            "font" => &[
                PropertyId::FontStyle,
                PropertyId::FontWeight,
                PropertyId::FontSize,
                PropertyId::LineHeight,
                PropertyId::FontFamily,
            ],
            "text-decoration" => &[
                PropertyId::TextDecorationLine,
                PropertyId::TextDecorationStyle,
                PropertyId::TextDecorationColor,
                PropertyId::TextDecorationThickness,
            ],
            "outline" => &[
                PropertyId::OutlineWidth,
                PropertyId::OutlineStyle,
                PropertyId::OutlineColor,
            ],
            "flex" => &[
                PropertyId::FlexGrow,
                PropertyId::FlexShrink,
                PropertyId::FlexBasis,
            ],
            "flex-flow" => &[PropertyId::FlexDirection, PropertyId::FlexWrap],
            "inset" => &[
                PropertyId::Top,
                PropertyId::Right,
                PropertyId::Bottom,
                PropertyId::Left,
            ],
            "list-style" => &[
                PropertyId::ListStyleType,
                PropertyId::ListStylePosition,
                PropertyId::ListStyleImage,
            ],
            "columns" => &[PropertyId::ColumnWidth, PropertyId::ColumnCount],
            _ => &[],
        };
        if !longhands.is_empty() {
            for (offset, &longhand) in longhands.iter().enumerate() {
                add(longhand, value, offset);
            }
            return 0;
        }
    }
    if let Some(ignored) = parts::expand(name, value, add) {
        return ignored;
    }
    if let Some(ignored) = radius::expand(name, value, add) {
        return ignored;
    }
    if let Some(ignored) = border::expand(name, value, add) {
        return ignored;
    }
    if let Some(ignored) = rule::expand(name, value, add) {
        return ignored;
    }
    if let Some(ignored) = flow::expand(name, value, add) {
        return ignored;
    }
    if let Some(ignored) = grid::expand(name, value, add) {
        return ignored;
    }
    if let Some(ignored) = flow::expand_property(name, value, add) {
        return ignored;
    }
    if let Some(ignored) = text::expand(name, value, add) {
        return ignored;
    }
    if let Some(ignored) = super::logical::shorthand(name, value, writing.0, add) {
        return ignored;
    }
    if let Some(property) = super::logical::longhand(name, writing.0) {
        let value = value.trim();
        if !value.is_empty() {
            add(property, value, 0);
        }
        return 0;
    }

    if name.eq_ignore_ascii_case("-webkit-box-orient")
        || name.eq_ignore_ascii_case("-webkit-box-direction")
        || name.eq_ignore_ascii_case("-webkit-box-align")
        || name.eq_ignore_ascii_case("-webkit-box-pack")
        || name.eq_ignore_ascii_case("-webkit-box-flex")
    {
        return 0;
    }

    if name.eq_ignore_ascii_case("display") {
        let word = value.trim();
        let mapped = if word.eq_ignore_ascii_case("-webkit-box") {
            "block"
        } else if word.eq_ignore_ascii_case("-webkit-inline-box") {
            "inline-block"
        } else {
            word
        };
        if !mapped.is_empty() {
            add(PropertyId::Display, mapped, 0);
        }
        return 0;
    }

    if name.eq_ignore_ascii_case("corner-shape") {
        let value = value.trim();
        if !value.is_empty() {
            add(PropertyId::CornerShape, value, 0);
            add(PropertyId::CornerTopLeftShape, value, 1);
            add(PropertyId::CornerTopRightShape, value, 2);
            add(PropertyId::CornerBottomRightShape, value, 3);
            add(PropertyId::CornerBottomLeftShape, value, 4);
        }
        return 0;
    }

    if name.eq_ignore_ascii_case("-webkit-line-clamp") {
        if legacy_box {
            add(PropertyId::LineClamp, value, 0);
        }
        return 0;
    }

    if name.eq_ignore_ascii_case("-webkit-text-fill-color") {
        add(PropertyId::Color, value, 0);
        return 0;
    }

    if name.eq_ignore_ascii_case("aspect-ratio") {
        if let Some(value) = value::aspect_ratio(value) {
            add(PropertyId::AspectRatio, value, 0);
        }
        return 0;
    }

    if name.eq_ignore_ascii_case("box-sizing") {
        // A value the reader does not know is dropped, so layout never sees a
        // box model it cannot honour.
        let Some(value) = value::box_sizing(value) else {
            return 0;
        };
        add(PropertyId::BoxSizing, value, 0);
        return 0;
    }

    if name.eq_ignore_ascii_case("list-style-type") {
        let trimmed = value.trim();
        if trimmed.to_ascii_lowercase().starts_with("symbols(") && !symbols_function_valid(trimmed)
        {
            return 0;
        }
    }

    match PropertyId::from_name(name) {
        Some(property) => {
            add(property, value, 0);
            0
        }
        None => 1,
    }
}

/// Reports whether a `symbols()` value has a valid type and symbol list.
fn symbols_function_valid(value: &str) -> bool {
    let lower = value.to_ascii_lowercase();
    let Some(rest) = lower.strip_prefix("symbols(") else {
        return false;
    };
    let Some(body) = rest.strip_suffix(')') else {
        return false;
    };
    let mut chars = body.char_indices().peekable();
    let mut tokens: Vec<String> = Vec::new();
    while let Some((_, character)) = chars.peek().copied() {
        if character.is_ascii_whitespace() {
            chars.next();
            continue;
        }
        if character == '\'' || character == '"' {
            let quote = character;
            chars.next();
            let mut closed = false;
            while let Some((_, next)) = chars.next() {
                if next == '\\' {
                    chars.next();
                } else if next == quote {
                    closed = true;
                    break;
                }
            }
            if !closed {
                return false;
            }
            tokens.push("\"\"".to_owned());
            continue;
        }
        let start = chars.peek().map(|(index, _)| *index).unwrap_or(body.len());
        let mut end = start;
        let mut depth = 0usize;
        for (index, next) in chars.by_ref() {
            if next.is_ascii_whitespace() && depth == 0 {
                end = index;
                break;
            }
            if next == '(' {
                depth += 1;
            } else if next == ')' {
                depth = depth.saturating_sub(1);
                end = index + next.len_utf8();
                if depth == 0 {
                    break;
                }
                continue;
            }
            end = index + next.len_utf8();
        }
        let token = &body[start..end];
        tokens.push(token.to_ascii_lowercase());
    }
    if tokens.is_empty() {
        return false;
    }
    let mut first = 0;
    let system = match tokens[0].as_str() {
        "cyclic" | "symbolic" | "fixed" => {
            first = 1;
            Some(tokens[0].as_str())
        }
        "alphabetic" | "numeric" => {
            first = 1;
            Some(tokens[0].as_str())
        }
        "additive" => return false,
        _ => None,
    };
    let symbols = &tokens[first..];
    if symbols.is_empty() {
        return false;
    }
    if symbols
        .iter()
        .any(|symbol| symbol != "\"\"" && !symbol.starts_with("url("))
    {
        return false;
    }
    if matches!(system, Some("alphabetic" | "numeric")) && symbols.len() < 2 {
        return false;
    }
    true
}
