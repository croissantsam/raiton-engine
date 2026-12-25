//! Flow shorthands: inset, overflow, flex, flex-flow and columns.

use super::super::attr::is_length;
use crate::property::PropertyId;
use crate::shorthand;
use crate::value;

pub(super) fn expand<'v>(
    name: &str,
    value: &'v str,
    add: &mut impl FnMut(PropertyId, &'v str, usize),
) -> Option<usize> {
    if name.eq_ignore_ascii_case("inset") {
        // `inset` names the four offsets with the margin rule: top, right,
        // bottom and left. Every part is read before any is added, so an
        // unreadable part adds nothing at all.
        let Some(parts) = shorthand::sides(value) else {
            return Some(1);
        };
        let mut kept = [""; 4];
        for (index, part) in parts.iter().enumerate() {
            let Some(offset) = shorthand::offset(part) else {
                return Some(1);
            };
            kept[index] = offset;
        }
        let properties = [
            PropertyId::Top,
            PropertyId::Right,
            PropertyId::Bottom,
            PropertyId::Left,
        ];
        for (offset, (property, part)) in properties.into_iter().zip(kept).enumerate() {
            add(property, part, offset);
        }
        return Some(0);
    }

    if name.eq_ignore_ascii_case("overflow") {
        let Some((across, down)) = shorthand::overflow_axes(value) else {
            return Some(1);
        };
        add(PropertyId::Overflow, across, 0);
        add(PropertyId::OverflowY, down, 1);
        return Some(0);
    }

    if name.eq_ignore_ascii_case("overflow-x") || name.eq_ignore_ascii_case("overflow-y") {
        let Some(value) = shorthand::overflow(value) else {
            return Some(1);
        };
        let property = if name.eq_ignore_ascii_case("overflow-x") {
            PropertyId::Overflow
        } else {
            PropertyId::OverflowY
        };
        add(property, value, 0);
        return Some(0);
    }

    if name.eq_ignore_ascii_case("flex") {
        // `flex` names a grow, a shrink and a basis. A number fills the grow
        // and then the shrink, and the one word that is not a number is the
        // basis; a missing part takes the initial value of `flex`.
        let (grow, shrink, basis) = if value.eq_ignore_ascii_case("none") {
            ("0", "0", "auto")
        } else if value.eq_ignore_ascii_case("auto") {
            ("1", "1", "auto")
        } else {
            let mut grow = None;
            let mut shrink = None;
            let mut basis = None;
            for word in value.split_whitespace() {
                let numeric = value::number(word).is_some()
                    || word.eq_ignore_ascii_case("calc(infinity)")
                    || word.eq_ignore_ascii_case("calc(-infinity)");
                if numeric {
                    if grow.is_none() {
                        grow = Some(word);
                    } else if shrink.is_none() {
                        shrink = Some(word);
                    } else if basis.is_none() && word.trim().parse::<f32>() == Ok(0.0) {
                        // A unitless zero is a valid `flex-basis` length.
                        basis = Some(word);
                    } else {
                        return Some(1);
                    }
                } else if basis.is_none() {
                    basis = Some(word);
                } else {
                    return Some(1);
                }
            }
            (
                grow.unwrap_or("1"),
                shrink.unwrap_or("1"),
                basis.unwrap_or("0"),
            )
        };
        add(PropertyId::FlexGrow, grow, 0);
        add(PropertyId::FlexShrink, shrink, 1);
        add(PropertyId::FlexBasis, basis, 2);
        return Some(0);
    }

    if name.eq_ignore_ascii_case("flex-flow") {
        // `flex-flow` names a direction and a wrap in either order; each part
        // must be readable before either is added.
        let mut direction = None;
        let mut wrap = None;
        for word in value.split_whitespace() {
            if let Some(found) = value::flex_direction(word) {
                if direction.replace(found).is_some() {
                    return Some(1);
                }
            } else if let Some(found) = value::flex_wrap(word) {
                if wrap.replace(found).is_some() {
                    return Some(1);
                }
            } else {
                return Some(1);
            }
        }
        if direction.is_none() && wrap.is_none() {
            return Some(1);
        }
        // A part the value omits resets, as the shorthand does.
        add(
            PropertyId::FlexDirection,
            direction.unwrap_or(PropertyId::FlexDirection.initial()),
            0,
        );
        add(
            PropertyId::FlexWrap,
            wrap.unwrap_or(PropertyId::FlexWrap.initial()),
            1,
        );
        return Some(0);
    }

    if name.eq_ignore_ascii_case("list-style") {
        let mut kind = None;
        let mut position = None;
        let mut image = None;
        let mut count = 0;
        for part in split_parts(value) {
            count += 1;
            if part.eq_ignore_ascii_case("inside") || part.eq_ignore_ascii_case("outside") {
                if position.replace(part).is_some() {
                    return Some(1);
                }
            } else if part.eq_ignore_ascii_case("none") {
                if kind.is_none() && image.is_none() {
                    kind = Some("none");
                    image = Some("none");
                } else if kind.is_none() {
                    kind = Some("none");
                } else if image.is_none() {
                    image = Some("none");
                } else {
                    return Some(1);
                }
            } else if part.starts_with(['"', '\''])
                || part.to_ascii_lowercase().starts_with("url(")
                || part.to_ascii_lowercase().contains("gradient(")
            {
                let slot = if part.starts_with(['"', '\'']) {
                    &mut kind
                } else {
                    &mut image
                };
                if slot.replace(part).is_some() {
                    return Some(1);
                }
            } else if kind.replace(part).is_some() {
                return Some(1);
            }
        }
        if count == 0 || count > 3 {
            return Some(1);
        }
        add(
            PropertyId::ListStyleType,
            kind.unwrap_or(PropertyId::ListStyleType.initial()),
            0,
        );
        add(
            PropertyId::ListStylePosition,
            position.unwrap_or(PropertyId::ListStylePosition.initial()),
            1,
        );
        add(
            PropertyId::ListStyleImage,
            image.unwrap_or(PropertyId::ListStyleImage.initial()),
            2,
        );
        return Some(0);
    }

    if name.eq_ignore_ascii_case("columns") {
        // `columns` names a column count and a column width, in either order.
        // `auto` leaves the matching longhand at its initial value.
        let mut count = "auto";
        let mut width = "auto";
        let mut valid = true;
        let mut seen = 0;
        for word in value.split_whitespace() {
            seen += 1;
            if word.eq_ignore_ascii_case("auto") {
                continue;
            }
            if word.chars().all(|ch| ch.is_ascii_digit()) {
                count = word;
            } else if is_length(word) {
                width = word;
            } else {
                valid = false;
            }
        }
        if !valid || seen == 0 || seen > 2 {
            return Some(1);
        }
        add(PropertyId::ColumnCount, count, 0);
        add(PropertyId::ColumnWidth, width, 1);
        return Some(0);
    }
    None
}

/// Reads the value of one flow property, in the forms the layout can resolve.
fn flow_value(property: PropertyId, value: &str) -> Option<&str> {
    match property {
        PropertyId::Position => shorthand::position(value),
        PropertyId::Top | PropertyId::Right | PropertyId::Bottom | PropertyId::Left => {
            shorthand::offset(value)
        }
        PropertyId::Float => shorthand::float(value),
        PropertyId::Overflow | PropertyId::OverflowY => shorthand::overflow(value),
        PropertyId::FlexWrap => value::flex_wrap_longhand(value),
        PropertyId::AlignContent => value::align_content(value),
        PropertyId::Clear => value::clear(value),
        PropertyId::Direction => value::direction(value),
        PropertyId::ColumnCount => column_count(value),
        PropertyId::ColumnWidth | PropertyId::ColumnHeight => column_length(value),
        PropertyId::ColumnWrap => column_wrap(value),
        _ => None,
    }
}

/// Reads a `column-count` value: a positive integer or `auto`.
fn column_count(value: &str) -> Option<&str> {
    let word = shorthand::single(value)?;
    if word.eq_ignore_ascii_case("auto") {
        return Some(word);
    }
    let count = word.parse::<u32>().ok()?;
    (word.chars().all(|ch| ch.is_ascii_digit()) && count >= 1).then_some(word)
}

/// Reads a `column-width` or `column-height` value: `auto` or a length.
fn column_length(value: &str) -> Option<&str> {
    let word = shorthand::single(value)?;
    if word.eq_ignore_ascii_case("auto") {
        return Some(word);
    }
    (is_length(word) && !word.trim_start().starts_with('-')).then_some(word)
}

/// Reads a `column-wrap` value: `auto`, `nowrap` or `wrap`.
fn column_wrap(value: &str) -> Option<&str> {
    let word = shorthand::single(value)?;
    let readable = word.eq_ignore_ascii_case("auto")
        || word.eq_ignore_ascii_case("nowrap")
        || word.eq_ignore_ascii_case("wrap");
    readable.then_some(word)
}

/// Expands the flow properties that have no shorthand.
pub(super) fn expand_property<'v>(
    name: &str,
    value: &'v str,
    add: &mut impl FnMut(PropertyId, &'v str, usize),
) -> Option<usize> {
    if let Some(property) = flow_property(name) {
        let Some(value) = flow_value(property, value) else {
            // The property is known, so a value in a form the layout cannot
            // read is dropped without counting it as an unknown property.
            return Some(0);
        };
        add(property, value, 0);
        return Some(0);
    }
    None
}

/// Returns the flow property that a `position`, offset, `float` or `overflow`
/// declaration names.
fn flow_property(name: &str) -> Option<PropertyId> {
    if name.eq_ignore_ascii_case("position") {
        Some(PropertyId::Position)
    } else if name.eq_ignore_ascii_case("top") {
        Some(PropertyId::Top)
    } else if name.eq_ignore_ascii_case("right") {
        Some(PropertyId::Right)
    } else if name.eq_ignore_ascii_case("bottom") {
        Some(PropertyId::Bottom)
    } else if name.eq_ignore_ascii_case("left") {
        Some(PropertyId::Left)
    } else if name.eq_ignore_ascii_case("float") {
        Some(PropertyId::Float)
    } else if name.eq_ignore_ascii_case("overflow") {
        Some(PropertyId::Overflow)
    } else if name.eq_ignore_ascii_case("flex-wrap") {
        Some(PropertyId::FlexWrap)
    } else if name.eq_ignore_ascii_case("align-content") {
        Some(PropertyId::AlignContent)
    } else if name.eq_ignore_ascii_case("clear") {
        Some(PropertyId::Clear)
    } else if name.eq_ignore_ascii_case("direction") {
        Some(PropertyId::Direction)
    } else if name.eq_ignore_ascii_case("column-count") {
        Some(PropertyId::ColumnCount)
    } else if name.eq_ignore_ascii_case("column-width") {
        Some(PropertyId::ColumnWidth)
    } else if name.eq_ignore_ascii_case("column-height") {
        Some(PropertyId::ColumnHeight)
    } else if name.eq_ignore_ascii_case("column-wrap") {
        Some(PropertyId::ColumnWrap)
    } else {
        None
    }
}

/// Splits a shorthand value at white space outside strings and parentheses.
fn split_parts(value: &str) -> Vec<&str> {
    let mut out = Vec::new();
    let mut start = None;
    let mut depth = 0_i32;
    let mut quote = None;
    for (index, character) in value.char_indices() {
        if let Some(active) = quote {
            if character == active {
                quote = None;
            }
            continue;
        }
        match character {
            '"' | '\'' => {
                quote = Some(character);
                if start.is_none() {
                    start = Some(index);
                }
            }
            '(' => {
                depth += 1;
                if start.is_none() {
                    start = Some(index);
                }
            }
            ')' => depth = (depth - 1).max(0),
            ch if ch.is_ascii_whitespace() && depth == 0 => {
                if let Some(begin) = start.take() {
                    out.push(&value[begin..index]);
                }
            }
            _ => {
                if start.is_none() {
                    start = Some(index);
                }
            }
        }
    }
    if let Some(begin) = start {
        out.push(&value[begin..]);
    }
    out
}
