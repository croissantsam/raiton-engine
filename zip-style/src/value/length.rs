//! Length, angle, percentage and ratio readers.

/// Reports whether a word is a length layout can resolve.
///
/// `px`, `pt`, `in`, `cm`, `mm`, the font units `em`, `ch` and `rem` are read,
/// and so is a `calc()` expression: layout decides whether it can use it, so a
/// form it refuses becomes no value instead of a guess.
pub(super) fn is_any_length(word: &str) -> bool {
    if word.parse::<f32>().is_ok_and(|value| value == 0.0) {
        return true;
    }
    if let Some(inner) = word
        .strip_prefix("calc(")
        .and_then(|rest| rest.strip_suffix(')'))
    {
        return !inner.trim().is_empty();
    }
    [
        "px", "pt", "in", "cm", "mm", "pc", "rem", "em", "ex", "ch", "q",
    ]
    .iter()
    .any(|unit| {
        word.strip_suffix(unit)
            .and_then(|number| number.trim().parse::<f32>().ok())
            .is_some()
    })
}

/// Reports whether a word is a non-negative length.
///
/// A `calc()` is accepted whatever its sign: layout resolves it and a negative
/// result reaches the caller as one.
pub(super) fn is_length(word: &str) -> bool {
    if !is_any_length(word) {
        return false;
    }
    let text = word.trim_start();
    if !text.starts_with('-') {
        return true;
    }
    if let Ok(value) = text.parse::<f32>() {
        return value == 0.0;
    }
    [
        "px", "pt", "in", "cm", "mm", "pc", "rem", "em", "ex", "ch", "q",
    ]
    .iter()
    .any(|unit| {
        text.strip_suffix(unit)
            .and_then(|number| number.trim().parse::<f32>().ok())
            .is_some_and(|value| value == 0.0)
    })
}

/// Reports whether a word is a non-negative percentage.
pub(super) fn is_non_negative_percentage(word: &str) -> bool {
    matches!(
        word.strip_suffix('%')
            .and_then(|number| number.trim().parse::<f32>().ok()),
        Some(value) if value >= 0.0
    )
}

/// Reads an `offset-path`: `none`, or a shape the reader keeps as written.
///
/// The shape may carry a coord-box word after its closing parenthesis, such as
/// `ray(0deg) border-box`, so the test is on the parenthesis and not on the end
/// of the value. A shape this reader does not name is a form the layout cannot
/// use, and the declaration is dropped.
pub(crate) fn offset_path(value: &str) -> Option<&str> {
    let text = value.trim();
    if text.eq_ignore_ascii_case("none") {
        return Some(text);
    }
    let lower = text.to_ascii_lowercase();
    let shapes = [
        "ray(", "path(", "circle(", "ellipse(", "inset(", "xywh(", "polygon(", "rect(", "shape(",
        "url(",
    ];
    (shapes.iter().any(|shape| lower.starts_with(shape)) && lower.contains(')')).then_some(text)
}

/// Reads an `offset-distance`: `auto`, a length or a percentage.
pub(crate) fn offset_distance(value: &str) -> Option<&str> {
    let word = value.trim();
    if word.eq_ignore_ascii_case("auto") {
        return Some(word);
    }
    (is_length(word) || is_percentage(word)).then_some(word)
}

/// Reads an `offset-rotate`: `auto`, `reverse`, an angle, `auto <angle>` or
/// `reverse <angle>`.
pub(crate) fn offset_rotate(value: &str) -> Option<&str> {
    let text = value.trim();
    if text.eq_ignore_ascii_case("auto") || text.eq_ignore_ascii_case("reverse") {
        return Some(text);
    }
    let rest = text
        .strip_prefix("auto")
        .or_else(|| text.strip_prefix("AUTO"))
        .or_else(|| text.strip_prefix("Auto"))
        .or_else(|| text.strip_prefix("reverse"))
        .or_else(|| text.strip_prefix("REVERSE"));
    match rest {
        Some(rest) => is_angle(rest.trim()).then_some(text),
        None => is_angle(text).then_some(text),
    }
}

/// Reports whether a word is an angle: `deg`, `grad`, `turn` or `rad`.
fn is_angle(word: &str) -> bool {
    ["deg", "grad", "turn", "rad"].iter().any(|unit| {
        word.strip_suffix(unit)
            .is_some_and(|number| number.trim().parse::<f32>().is_ok())
    })
}

/// Reports whether a word is a length, negative included.
///
/// Every unit layout reads is accepted, because an offset, a line height or a
/// spacing may use `pt`, `mm` or a `calc()` as well as `px`.
pub(crate) fn is_pixel(word: &str) -> bool {
    is_any_length(word)
}

/// Reports whether a word is a percentage length.
pub(crate) fn is_percentage(word: &str) -> bool {
    word.strip_suffix('%')
        .is_some_and(|number| number.trim().parse::<f32>().is_ok())
}

/// Reports whether a word of a `border` value is a width.
pub(crate) fn is_border_width(word: &str) -> bool {
    if word == "0"
        || word.eq_ignore_ascii_case("thin")
        || word.eq_ignore_ascii_case("medium")
        || word.eq_ignore_ascii_case("thick")
    {
        return true;
    }
    let lower = word.to_ascii_lowercase();
    [
        "px", "em", "rem", "ex", "ch", "in", "cm", "mm", "pt", "pc", "q",
    ]
    .iter()
    .any(|unit| {
        lower
            .strip_suffix(unit)
            .is_some_and(|number| number.trim().parse::<f32>().is_ok_and(|value| value >= 0.0))
    })
}

/// Reads a `box-sizing` value: the two box models the layout can honour.
/// Reads `aspect-ratio`: `auto`, or a non-negative ratio, optionally led by
/// `auto`.
///
pub(crate) fn aspect_ratio(value: &str) -> Option<&str> {
    let text = value.trim();
    let lower = text.to_ascii_lowercase();
    let rest = if lower == "auto" {
        return Some(text);
    } else if let Some(rest) = lower.strip_prefix("auto") {
        if !rest.starts_with(char::is_whitespace) {
            return None;
        }
        text.get("auto".len()..)?.trim()
    } else {
        text
    };
    let mut parts = rest.split('/');
    let first = parts.next()?.trim().parse::<f32>().ok()?;
    let valid = |number: f32| number.is_finite() && number >= 0.0;
    if !valid(first) {
        return None;
    }
    if let Some(second) = parts.next() {
        let second = second.trim().parse::<f32>().ok()?;
        if !valid(second) {
            return None;
        }
    }
    if parts.next().is_some() {
        return None;
    }
    Some(text)
}
