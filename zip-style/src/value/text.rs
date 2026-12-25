//! Readers for `text-decoration`, `outline`, `border` and corner values.

use super::color::{is_color_function, looks_like_color};
use super::keywords::{DECORATION_LINES, DECORATION_STYLES, OUTLINE_STYLES};
use super::length::{is_border_width, is_percentage, is_pixel};
use crate::shorthand::{Border, sides, words};

/// The border styles that a `border` shorthand accepts.
const BORDER_STYLES: [&str; 10] = [
    "none", "hidden", "dotted", "dashed", "solid", "double", "groove", "ridge", "inset", "outset",
];

/// The longhands that a `text-decoration` shorthand fills.
#[derive(Clone, Copy, Debug, Default)]
pub(crate) struct TextDecoration<'a> {
    /// Line part: one of its keywords.
    pub(crate) line: Option<&'a str>,
    /// Style part.
    pub(crate) style: Option<&'a str>,
    /// Color part, `currentcolor` included, which the caller keeps as written.
    pub(crate) color: Option<&'a str>,
    /// Thickness part: a length, a percentage, `auto` or `from-font`.
    pub(crate) thickness: Option<&'a str>,
}

/// Reads the parts of a `text-decoration` value, in any order.
///
/// The form holds a line keyword, a style, a color and a thickness. Only the
/// first line keyword is kept, because the computed style holds one word for
/// `text-decoration-line`; `underline overline` therefore keeps `underline`.
/// A word the crate cannot place returns nothing, so a value it does not
/// understand sets no part by accident.
pub(crate) fn text_decoration(value: &str) -> TextDecoration<'_> {
    let mut decoration = TextDecoration::default();
    for word in words(value) {
        if DECORATION_STYLES
            .iter()
            .any(|style| style.eq_ignore_ascii_case(word))
        {
            decoration.style = Some(word);
        } else if DECORATION_LINES
            .iter()
            .any(|line| line.eq_ignore_ascii_case(word))
        {
            if decoration.line.is_none() {
                decoration.line = Some(word);
            }
        } else if is_thickness(word) {
            decoration.thickness = Some(word);
        } else if is_color_function(word) || looks_like_color(word) {
            decoration.color = Some(word);
        } else {
            return TextDecoration::default();
        }
    }
    decoration
}

/// Reports whether a word is a `text-decoration-thickness` value.
fn is_thickness(word: &str) -> bool {
    word.eq_ignore_ascii_case("auto")
        || word.eq_ignore_ascii_case("from-font")
        || is_pixel(word)
        || is_percentage(word)
}

/// The longhands that an `outline` shorthand fills.
#[derive(Clone, Copy, Debug, Default)]
pub(crate) struct Outline<'a> {
    /// Width part.
    pub(crate) width: Option<&'a str>,
    /// Style part.
    pub(crate) style: Option<&'a str>,
    /// Color part, `currentcolor` included, which the caller keeps as written.
    pub(crate) color: Option<&'a str>,
}

/// Reads the parts of an `outline` value, in any order: a width, a style and a
/// color. A word the crate cannot place returns nothing.
pub(crate) fn outline(value: &str) -> Outline<'_> {
    let mut outline = Outline::default();
    for word in words(value) {
        if OUTLINE_STYLES
            .iter()
            .any(|style| style.eq_ignore_ascii_case(word))
        {
            outline.style = Some(word);
        } else if is_border_width(word) {
            outline.width = Some(word);
        } else if is_color_function(word) || looks_like_color(word) {
            outline.color = Some(word);
        } else {
            return Outline::default();
        }
    }
    outline
}

/// Returns the value of one to four sides that the crate keeps: the top one.
///
/// A shape before a `/` is horizontal radii, so only the part before the slash
/// counts.
pub(crate) fn top_side(value: &str) -> Option<&str> {
    let value = value.split_once('/').map_or(value, |(first, _)| first);
    sides(value).map(|sides| sides[0])
}

/// Reads the parts of a `border` or `border-<side>` value.
///
/// The parts come in any order: one width, one style and one color. A part the
/// value omits stays `None`, and the caller applies the initial value, as CSS
/// resets it.
pub(crate) fn border(value: &str) -> Border<'_> {
    let mut border = Border::default();
    for word in words(value) {
        if BORDER_STYLES
            .iter()
            .any(|style| style.eq_ignore_ascii_case(word))
        {
            border.style = Some(word);
        } else if is_border_width(word) {
            border.width = Some(word);
        } else if is_color_function(word) || looks_like_color(word) {
            border.color = Some(word);
        }
    }
    border
}
