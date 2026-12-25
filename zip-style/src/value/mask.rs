//! Readers for `mask` layers and its longhands.

use super::background::is_image;
use super::length::{is_any_length, is_length, is_non_negative_percentage};
use crate::shorthand::{Mask, words};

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

/// Splits a `mask` layer at its top-level `/`.
fn split_mask_slash(value: &str) -> (&str, &str) {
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

/// Reads every layer of a `mask` shorthand, top to bottom.
pub(crate) fn mask_layers(value: &str) -> Vec<Mask<'_>> {
    split_layers(value).into_iter().map(mask_layer).collect()
}

/// Reads the parts of one layer of a `mask` value.
fn mask_layer(value: &str) -> Mask<'_> {
    let mut mask = Mask::default();
    let (head, tail) = split_mask_slash(value);
    read_parts(head, &mut mask);
    let mut size: Option<(&str, &str)> = None;
    let mut rest_start = tail;
    for word in words(tail) {
        if !is_size(word) {
            rest_start = word;
            break;
        }
        size = Some(match size {
            None => (word, word),
            Some((first, _)) => (first, word),
        });
        rest_start = "";
    }
    if let Some((first, last)) = size {
        mask.size = span(tail, first, last);
    }
    if !rest_start.is_empty() {
        read_parts(rest_start, &mut mask);
    }
    mask
}

/// Reads the words of one `mask` layer that are not its size.
fn read_parts<'a>(value: &'a str, mask: &mut Mask<'a>) {
    let mut position: Option<(&str, &str)> = None;
    let mut boxes: Vec<&str> = Vec::new();
    let mut repeat: Option<(&str, &str)> = None;
    for word in words(value) {
        if is_image(word) || word.eq_ignore_ascii_case("none") {
            mask.image.get_or_insert(word);
        } else if is_repeat(word) {
            repeat = Some(match repeat {
                None => (word, word),
                Some((first, _)) => (first, word),
            });
        } else if is_composite(word) {
            mask.composite.get_or_insert(word);
        } else if is_mode(word) {
            mask.mode.get_or_insert(word);
        } else if is_box(word) {
            boxes.push(word);
        } else if is_position(word) {
            position = Some(match position {
                None => (word, word),
                Some((first, _)) => (first, word),
            });
        }
    }
    if let Some((first, last)) = position {
        mask.position = span(value, first, last);
    }
    if let Some((first, last)) = repeat {
        mask.repeat = span(value, first, last);
    }
    if let Some(last) = boxes.last().copied() {
        mask.clip = Some(last);
        mask.origin = Some(if boxes.len() >= 2 { boxes[0] } else { last });
    }
}

/// Returns the part of `value` from the start of `first` to the end of `last`.
fn span<'a>(value: &'a str, first: &'a str, last: &'a str) -> Option<&'a str> {
    let start = (first.as_ptr() as usize).checked_sub(value.as_ptr() as usize)?;
    let end = (last.as_ptr() as usize)
        .checked_sub(value.as_ptr() as usize)?
        .checked_add(last.len())?;
    value.get(start..end)
}

/// Reports whether a word repeats a mask.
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

/// Reports whether a word names a mask compositing operator.
fn is_composite(word: &str) -> bool {
    ["add", "subtract", "intersect", "exclude"]
        .iter()
        .any(|keyword| keyword.eq_ignore_ascii_case(word))
}

/// Reports whether a word names a mask mode.
fn is_mode(word: &str) -> bool {
    ["alpha", "luminance", "match-source"]
        .iter()
        .any(|keyword| keyword.eq_ignore_ascii_case(word))
}

/// Reports whether a word names a mask geometry box.
fn is_box(word: &str) -> bool {
    [
        "border-box",
        "padding-box",
        "content-box",
        "margin-box",
        "fill-box",
        "stroke-box",
        "view-box",
        "no-clip",
    ]
    .iter()
    .any(|keyword| keyword.eq_ignore_ascii_case(word))
}

/// Reports whether a word places a mask: a keyword, a length or a percentage.
fn is_position(word: &str) -> bool {
    ["left", "right", "top", "bottom", "center"]
        .iter()
        .any(|keyword| keyword.eq_ignore_ascii_case(word))
        || is_any_length(word)
        || is_non_negative_percentage(word)
}

/// Reports whether a word sizes a mask.
fn is_size(word: &str) -> bool {
    word.eq_ignore_ascii_case("auto")
        || word.eq_ignore_ascii_case("cover")
        || word.eq_ignore_ascii_case("contain")
        || is_length(word)
        || is_non_negative_percentage(word)
}
