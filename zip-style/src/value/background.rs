//! Readers for `background` layers and its longhands.

use super::color::{is_color_function, looks_like_color};
use super::length::{is_any_length, is_length, is_non_negative_percentage};
use crate::shorthand::{Background, words};

/// Words of `background` that never name a color and never name an image.
const BACKGROUND_WORDS: [&str; 24] = [
    "no-repeat",
    "repeat",
    "repeat-x",
    "repeat-y",
    "space",
    "round",
    "scroll",
    "fixed",
    "local",
    "center",
    "top",
    "bottom",
    "left",
    "right",
    "cover",
    "contain",
    "auto",
    "none",
    "border-box",
    "padding-box",
    "content-box",
    "initial",
    "inherit",
    "unset",
];

/// Reads every layer of a `background` shorthand, top to bottom.
///
/// A comma inside a function argument stays inside its layer.
pub(crate) fn background_layers(value: &str) -> Vec<Background<'_>> {
    split_layers(value)
        .into_iter()
        .map(background_layer)
        .collect()
}

/// Splits a comma separated value at its top level commas.
fn split_layers(value: &str) -> Vec<&str> {
    let mut layers = Vec::new();
    let mut depth = 0_i32;
    let mut start = 0_usize;
    for (index, character) in value.char_indices() {
        match character {
            '(' => depth += 1,
            ')' => depth -= 1,
            ',' if depth == 0 => {
                if let Some(layer) = value.get(start..index) {
                    layers.push(layer.trim());
                }
                start = index + 1;
            }
            _ => {}
        }
    }
    if let Some(layer) = value.get(start..) {
        layers.push(layer.trim());
    }
    layers
}

/// Splits a `background` layer at its top-level `/`.
fn split_background_slash(value: &str) -> (&str, &str) {
    let mut depth = 0_i32;
    for (index, character) in value.char_indices() {
        match character {
            '(' => depth += 1,
            ')' => depth -= 1,
            '/' if depth == 0 => {
                return (&value[..index], value.get(index + 1..).unwrap_or(""));
            }
            _ => {}
        }
    }
    (value, "")
}

/// Reads the parts of one layer of a `background` value.
fn background_layer(value: &str) -> Background<'_> {
    let mut background = Background::default();
    // The size comes after a `/`, which joins it to the position. The head
    // therefore holds the image, the color, the repeat and the position, and
    // the tail holds the size and the words that follow it. A slash inside
    // `url(...)` belongs to the image, not to the size.
    let (head, tail) = split_background_slash(value);
    let mut position: Option<(&str, &str)> = None;
    let mut boxes: Vec<&str> = Vec::new();
    for word in words(head) {
        if is_image(word) {
            background.image.get_or_insert(word);
        } else if is_repeat(word) {
            background.repeat.get_or_insert(word);
        } else if is_attachment(word) {
            background.attachment.get_or_insert(word);
        } else if is_position(word) {
            position = Some(match position {
                None => (word, word),
                Some((first, _)) => (first, word),
            });
        } else if is_color_function(word) || (looks_like_color(word) && !is_background_word(word)) {
            background.color.get_or_insert(word);
        } else if is_clip(word) {
            boxes.push(word);
        }
    }
    if let Some((first, last)) = position {
        background.position = span(head, first, last);
    }
    let mut size: Option<(&str, &str)> = None;
    for word in words(tail) {
        if !is_size(word) {
            break;
        }
        size = Some(match size {
            None => (word, word),
            Some((first, _)) => (first, word),
        });
    }
    if let Some((first, last)) = size {
        background.size = span(tail, first, last);
    }
    // The words after the size keep the rest of the layer: a repeat, a clip
    // area or a color, in any order.
    for word in words(tail) {
        if is_size(word) {
            continue;
        }
        if is_repeat(word) {
            background.repeat.get_or_insert(word);
        } else if is_attachment(word) {
            background.attachment.get_or_insert(word);
        } else if is_clip(word) {
            boxes.push(word);
        } else if is_color_function(word) || looks_like_color(word) {
            background.color.get_or_insert(word);
        }
    }
    if let Some(last) = boxes.last().copied() {
        background.clip = Some(last);
        background.origin = Some(if boxes.len() >= 2 { boxes[0] } else { last });
    }
    background
}

/// Returns the part of `value` from the start of `first` to the end of `last`.
///
/// Both words come from [`words`], so they point into `value`; the slice keeps
/// the space between them, which the position and the size of a background
/// carry.
fn span<'a>(value: &'a str, first: &'a str, last: &'a str) -> Option<&'a str> {
    let start = (first.as_ptr() as usize).checked_sub(value.as_ptr() as usize)?;
    let end = (last.as_ptr() as usize)
        .checked_sub(value.as_ptr() as usize)?
        .checked_add(last.len())?;
    value.get(start..end)
}

/// Reports whether a word repeats a background.
fn is_repeat(word: &str) -> bool {
    [
        "repeat",
        "repeat-x",
        "repeat-y",
        "no-repeat",
        "space",
        "round",
    ]
    .iter()
    .any(|keyword| keyword.eq_ignore_ascii_case(word))
}

/// Reports whether a word places a background: a keyword, a length or a
/// percentage.
fn is_position(word: &str) -> bool {
    ["left", "right", "top", "bottom", "center"]
        .iter()
        .any(|keyword| keyword.eq_ignore_ascii_case(word))
        || is_any_length(word)
        || is_non_negative_percentage(word)
}

/// Reports whether a word sizes a background.
fn is_size(word: &str) -> bool {
    word.eq_ignore_ascii_case("auto")
        || word.eq_ignore_ascii_case("cover")
        || word.eq_ignore_ascii_case("contain")
        || is_length(word)
        || is_non_negative_percentage(word)
}

/// Reads a `background-repeat` value: one or two of its keywords.
///
/// The two-value form is kept as written, because layout reads the horizontal
/// value first: `repeat space` repeats across and spaces down.
pub(crate) fn background_repeat(value: &str) -> Option<&str> {
    let mut count = 0;
    for word in words(value) {
        if !is_repeat(word) {
            return None;
        }
        count += 1;
    }
    (count > 0 && count <= 2).then(|| value.trim())
}

/// Reads a `background-position` value: one or two keywords, lengths or
/// percentages.
pub(crate) fn background_position(value: &str) -> Option<&str> {
    let parts: Vec<&str> = words(value).collect();
    if parts.is_empty() || parts.len() > 4 {
        return None;
    }
    if !parts.iter().all(|word| is_position(word)) {
        return None;
    }
    if parts.len() >= 3 && !edge_position(&parts) {
        return None;
    }
    Some(value.trim())
}

/// Reads the three- and four-value form of `background-position`, where each
/// edge keyword may carry one offset: `left 50px center`, `right 25px top 75%`.
/// The words must name one horizontal and one vertical axis, and an offset
/// only follows an edge keyword, not `center`.
fn edge_position(words: &[&str]) -> bool {
    let mut horizontal = false;
    let mut vertical = false;
    let mut centers = 0u8;
    let mut index = 0;
    while index < words.len() {
        let word = words[index];
        let axis = if word.eq_ignore_ascii_case("left") || word.eq_ignore_ascii_case("right") {
            Some(false)
        } else if word.eq_ignore_ascii_case("top") || word.eq_ignore_ascii_case("bottom") {
            Some(true)
        } else if word.eq_ignore_ascii_case("center") {
            None
        } else {
            return false;
        };
        index += 1;
        if let Some(next) = words.get(index)
            && (is_any_length(next) || is_non_negative_percentage(next))
        {
            if axis.is_none() {
                return false;
            }
            index += 1;
        }
        match axis {
            Some(true) => {
                if vertical {
                    return false;
                }
                vertical = true;
            }
            Some(false) => {
                if horizontal {
                    return false;
                }
                horizontal = true;
            }
            None => centers += 1,
        }
    }
    u8::from(horizontal) + u8::from(vertical) + centers == 2
}

/// Reads a `background-size` value: `auto`, `cover`, `contain`, or one or two
/// lengths and percentages.
pub(crate) fn background_size(value: &str) -> Option<&str> {
    let mut count = 0;
    for word in words(value) {
        if !is_size(word) {
            return None;
        }
        count += 1;
    }
    (count > 0 && count <= 2).then(|| value.trim())
}

/// Reads a `background-clip` value: one or two of its three areas.
pub(crate) fn background_clip(value: &str) -> Option<&str> {
    let mut count = 0;
    for word in words(value) {
        if !is_clip(word) {
            return None;
        }
        count += 1;
    }
    (count > 0 && count <= 2).then(|| value.trim())
}

/// Reads a `background-attachment` value: one or more of its keywords.
pub(crate) fn background_attachment(value: &str) -> Option<&str> {
    let mut count = 0;
    for word in words(value) {
        if !is_attachment(word) {
            return None;
        }
        count += 1;
    }
    (count > 0 && count <= 2).then(|| value.trim())
}

/// Reports whether a word names a background attachment.
fn is_attachment(word: &str) -> bool {
    ["scroll", "fixed", "local"]
        .iter()
        .any(|keyword| keyword.eq_ignore_ascii_case(word))
}

/// Reads a `background-origin` value: one or two of its three areas.
pub(crate) fn background_origin(value: &str) -> Option<&str> {
    let mut count = 0;
    for word in words(value) {
        if !is_origin(word) {
            return None;
        }
        count += 1;
    }
    (count > 0 && count <= 2).then(|| value.trim())
}

/// Reports whether a word names a background origin area.
fn is_origin(word: &str) -> bool {
    ["border-box", "padding-box", "content-box"]
        .iter()
        .any(|keyword| keyword.eq_ignore_ascii_case(word))
}

/// Reports whether a word names a background clip area.
fn is_clip(word: &str) -> bool {
    ["border-box", "padding-box", "content-box", "text"]
        .iter()
        .any(|keyword| keyword.eq_ignore_ascii_case(word))
}

/// Reports whether a word names a `url()` or a gradient function.
pub(crate) fn is_image(word: &str) -> bool {
    let Some((name, _)) = word.split_once('(') else {
        return false;
    };
    name.eq_ignore_ascii_case("url") || ends_with_ci(name, "gradient")
}

/// Reports whether `text` ends with `suffix`, ignoring ASCII case.
pub(crate) fn ends_with_ci(text: &str, suffix: &str) -> bool {
    match text.len().checked_sub(suffix.len()) {
        Some(start) if text.is_char_boundary(start) => text[start..].eq_ignore_ascii_case(suffix),
        _ => false,
    }
}

/// Reports whether a word of a `background` value names no color and no image.
pub(crate) fn is_background_word(word: &str) -> bool {
    BACKGROUND_WORDS
        .iter()
        .any(|keyword| keyword.eq_ignore_ascii_case(word))
}
