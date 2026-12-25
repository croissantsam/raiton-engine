//! Reads the value of a shorthand into the longhands this crate keeps.
//!
//! The computed style holds one value per longhand, so a shorthand that names
//! four sides is reduced to one value: the top side wins, which is the rule
//! `zip-layout` states for a border whose four sides differ. A `border-<side>`
//! shorthand other than `border-top` therefore applies nothing, because the
//! uniform value it would have to set is a guess about the other three sides.
use crate::value::{is_percentage, is_pixel};

/// The positions a box can take in the flow, as `position` accepts them.
const POSITIONS: [&str; 5] = ["static", "relative", "absolute", "fixed", "sticky"];

/// The values an `overflow` declaration accepts.
const OVERFLOWS: [&str; 5] = ["visible", "hidden", "clip", "auto", "scroll"];

/// The `white-space` values the text pass can honour.
const WHITE_SPACES: [&str; 6] = [
    "normal",
    "nowrap",
    "pre",
    "pre-wrap",
    "pre-line",
    "break-spaces",
];

/// The `text-align` values, in the physical or logical form.
const TEXT_ALIGNS: [&str; 7] = [
    "start",
    "end",
    "left",
    "right",
    "center",
    "justify",
    "justify-all",
];

/// The `font-weight` keywords of the simple `font` shorthand.
const FONT_WEIGHTS: [&str; 3] = ["bold", "bolder", "lighter"];

/// The three longhands of a `border` or `border-<side>` shorthand.
#[derive(Clone, Copy, Debug, Default)]
pub(crate) struct Border<'a> {
    /// Width part, when the value names one.
    pub(crate) width: Option<&'a str>,
    /// Style part, when the value names one.
    pub(crate) style: Option<&'a str>,
    /// Color part, when the value names one.
    pub(crate) color: Option<&'a str>,
}

/// The longhands that a `background` shorthand fills.
#[derive(Clone, Copy, Debug, Default)]
pub(crate) struct Background<'a> {
    /// Color part, when the value names one.
    pub(crate) color: Option<&'a str>,
    /// Image part, from `url()` or a gradient function.
    pub(crate) image: Option<&'a str>,
    /// Repeat part: one or two of its keywords, as written.
    pub(crate) repeat: Option<&'a str>,
    /// Position part: one or two keywords, lengths or percentages.
    pub(crate) position: Option<&'a str>,
    /// Size part, after the `/`: one or two lengths, or `cover` and `contain`.
    pub(crate) size: Option<&'a str>,
    /// Clip part: `border-box`, `padding-box` or `content-box`.
    pub(crate) clip: Option<&'a str>,
    /// Origin part: `border-box`, `padding-box` or `content-box`.
    pub(crate) origin: Option<&'a str>,
    /// Attachment part: `scroll`, `fixed` or `local`.
    pub(crate) attachment: Option<&'a str>,
}

/// The longhands that a `mask` shorthand fills.
#[derive(Clone, Copy, Debug, Default)]
pub(crate) struct Mask<'a> {
    /// Image part, from `url()`, a gradient or `none`.
    pub(crate) image: Option<&'a str>,
    /// Repeat part: one or two of its keywords, as written.
    pub(crate) repeat: Option<&'a str>,
    /// Position part: keywords, lengths or percentages.
    pub(crate) position: Option<&'a str>,
    /// Size part, after the `/`.
    pub(crate) size: Option<&'a str>,
    /// Clip area part.
    pub(crate) clip: Option<&'a str>,
    /// Origin area part.
    pub(crate) origin: Option<&'a str>,
    /// Compositing operator part.
    pub(crate) composite: Option<&'a str>,
    /// Masking mode part.
    pub(crate) mode: Option<&'a str>,
}

/// Iterates the words of a value, ignoring the spaces inside a function.
///
/// A word therefore keeps a whole `rgb(255 0 0)` or `linear-gradient(...)`
/// argument list, which a plain split would cut into pieces.
pub(crate) struct Words<'a> {
    rest: &'a str,
}

impl<'a> Iterator for Words<'a> {
    type Item = &'a str;

    fn next(&mut self) -> Option<&'a str> {
        let start = self
            .rest
            .find(|character: char| !character.is_ascii_whitespace())?;
        self.rest = &self.rest[start..];
        let mut depth = 0_usize;
        let mut end = self.rest.len();
        for (index, character) in self.rest.char_indices() {
            match character {
                '(' => depth += 1,
                ')' => depth = depth.saturating_sub(1),
                other if other.is_ascii_whitespace() && depth == 0 => {
                    end = index;
                    break;
                }
                _ => {}
            }
        }
        let word = &self.rest[..end];
        self.rest = &self.rest[end..];
        Some(word)
    }
}

/// Returns the words of a value.
pub(crate) fn words(value: &str) -> Words<'_> {
    Words { rest: value }
}

/// Splits a `margin`, `padding`, `border-width`, `border-style` or
/// `border-color` value into the four sides.
///
/// One to four words follow the CSS rule: one value for every side, two for
/// vertical and horizontal, three for top, horizontal and bottom, four for top,
/// right, bottom and left. Five words or a `/` are not a valid value.
pub(crate) fn sides(value: &str) -> Option<[&str; 4]> {
    if value.contains('/') {
        return None;
    }
    let mut parts = words(value);
    let first = parts.next()?;
    let second = parts.next();
    let third = parts.next();
    let fourth = parts.next();
    if parts.next().is_some() {
        return None;
    }
    Some(match (second, third, fourth) {
        (None, _, _) => [first, first, first, first],
        (Some(second), None, _) => [first, second, first, second],
        (Some(second), Some(third), None) => [first, second, third, second],
        (Some(second), Some(third), Some(fourth)) => [first, second, third, fourth],
    })
}

/// Returns the one word of a value, when it holds exactly one.
pub(crate) fn single(value: &str) -> Option<&str> {
    let mut parts = words(value);
    let word = parts.next()?;
    parts.next().is_none().then_some(word)
}

/// Reads a `position` value.
///
/// Returns the declared text when it is one of the five positions, so the
/// caller keeps it as written.
pub(crate) fn position(value: &str) -> Option<&str> {
    let word = single(value)?;
    POSITIONS
        .iter()
        .any(|position| position.eq_ignore_ascii_case(word))
        .then_some(word)
}

/// Reads a `top`, `right`, `bottom` or `left` value.
///
/// The forms the layout can resolve are `auto`, a pixel length and a
/// percentage. `calc()` and every other unit stay out until the layout reads
/// them, so a value it cannot use never reaches it.
pub(crate) fn offset(value: &str) -> Option<&str> {
    let word = single(value)?;
    let lower = word.to_ascii_lowercase();
    let anchor = lower.contains("anchor(") || lower.contains("anchor-size(");
    let readable =
        word.eq_ignore_ascii_case("auto") || is_pixel(word) || is_percentage(word) || anchor;
    readable.then_some(word)
}

/// Reads a `float` value, in the two physical sides the layout can place.
///
/// The logical keywords name a side of the writing mode, which is horizontal
/// here, so `inline-start` is `left` and `inline-end` is `right`.
pub(crate) fn float(value: &str) -> Option<&'static str> {
    let word = single(value)?;
    if word.eq_ignore_ascii_case("left") || word.eq_ignore_ascii_case("inline-start") {
        Some("left")
    } else if word.eq_ignore_ascii_case("right") || word.eq_ignore_ascii_case("inline-end") {
        Some("right")
    } else if word.eq_ignore_ascii_case("none") {
        Some("none")
    } else {
        None
    }
}

/// Reads an `overflow` value and returns the one value the crate keeps.
///
/// CSS takes one value for both axes, or two: horizontal then vertical. The
/// computed style holds one slot, so the horizontal value is the one kept, and
/// the vertical one must still be readable for the value to be accepted.
pub(crate) fn overflow(value: &str) -> Option<&'static str> {
    overflow_axes(value).map(|(across, _)| across)
}

/// Reads both axes of an `overflow` value: horizontal then vertical.
pub(crate) fn overflow_axes(value: &str) -> Option<(&'static str, &'static str)> {
    let mut parts = words(value);
    let first = overflow_keyword(parts.next()?)?;
    let second = parts.next();
    if parts.next().is_some() {
        return None;
    }
    let second = match second {
        Some(second) => overflow_keyword(second)?,
        None => first,
    };
    Some((first, second))
}

/// Reads a `line-height` value.
///
/// The text pass can resolve `normal`, a number without a unit (a multiple of
/// the font size), an `em` length (the same multiple, against the font size of
/// its element), a pixel length and a percentage. A negative value is not a
/// length, and a form the text pass does not read stays out.
pub(crate) fn line_height(value: &str) -> Option<&str> {
    let word = single(value)?;
    if word.eq_ignore_ascii_case("normal")
        || word.eq_ignore_ascii_case("inherit")
        || word.eq_ignore_ascii_case("unset")
        || word.eq_ignore_ascii_case("revert")
        || word.eq_ignore_ascii_case("initial")
    {
        return Some(word);
    }
    let number = word.strip_suffix("em").map_or_else(
        || length_number(word),
        |text| text.trim().parse::<f32>().ok(),
    );
    let readable = is_pixel(word) || is_percentage(word) || number.is_some();
    (readable && number.is_some_and(|number| number >= 0.0)).then_some(word)
}

/// Reads a `letter-spacing` or `word-spacing` value.
///
/// `normal`, a pixel length and an `em` length are read, and a negative length
/// is legal: it moves the glyphs closer together. Layout resolves the `em`
/// against the font size of its element, which the cascade does not know.
pub(crate) fn spacing(value: &str) -> Option<&str> {
    let word = single(value)?;
    if word.eq_ignore_ascii_case("normal") {
        return Some(word);
    }
    // A negative length is legal here, and every unit layout reads is accepted,
    // `calc()` and percentages included, because the text pass resolves them
    // the same way.
    (is_pixel(word) || is_percentage(word)).then_some(word)
}

/// Reads a `white-space` value: the six keywords the text pass knows.
pub(crate) fn white_space(value: &str) -> Option<&'static str> {
    let word = single(value)?;
    WHITE_SPACES
        .iter()
        .find(|keyword| keyword.eq_ignore_ascii_case(word))
        .copied()
}

/// Reads a `text-align` value.
///
/// `start` and `end` need the writing mode, which is horizontal left to right
/// here, so the layout maps them to `left` and `right`.
pub(crate) fn text_align(value: &str) -> Option<&'static str> {
    let word = single(value)?;
    TEXT_ALIGNS
        .iter()
        .find(|keyword| keyword.eq_ignore_ascii_case(word))
        .copied()
}

/// The longhands that a simple `font` shorthand fills.
#[derive(Clone, Copy, Debug, Default)]
pub(crate) struct Font<'a> {
    /// Size part, in a form the text pass can resolve.
    pub(crate) size: Option<&'a str>,
    /// Line height part, after the `/`.
    pub(crate) line_height: Option<&'a str>,
    /// Weight part, from a keyword.
    pub(crate) weight: Option<&'a str>,
    /// Style part, from `italic` or `oblique`.
    pub(crate) style: Option<&'a str>,
    /// Family part, after the size and the optional line height.
    pub(crate) family: Option<&'a str>,
}

/// Reads the parts of a `font` value in its simple form.
///
/// The form is `[style] [weight] size[/line-height] family`, which is what a
/// reftest writes when it names the Ahem font. The family part is returned as
/// written, so the text pass can pick the face it names. A value that starts
/// with a system font keyword, or that names no size, returns nothing, so an
/// unreadable value never sets a part by accident.
pub(crate) fn font(value: &str) -> Font<'_> {
    let (head, tail) = value
        .split_once('/')
        .map_or((value, None), |(head, tail)| (head, Some(tail)));
    let mut font = Font::default();
    let mut family_start = None;
    let mut offset = 0;
    for word in head.split_whitespace() {
        let at = head[offset..]
            .find(word)
            .map_or(offset, |found| offset + found);
        offset = at + word.len();
        if word.eq_ignore_ascii_case("italic") || word.eq_ignore_ascii_case("oblique") {
            font.style = Some(word);
        } else if word.eq_ignore_ascii_case("normal") || word.eq_ignore_ascii_case("small-caps") {
            // `font-variant` has no longhand in this crate, so the keyword is
            // accepted and dropped: a value that names it stays valid.
        } else if is_font_weight(word) {
            font.weight = Some(word);
        } else if font.size.is_none() && (is_pixel(word) || is_percentage(word)) {
            font.size = Some(word);
        } else if font.size.is_some() {
            family_start = Some(at);
            break;
        } else {
            return Font::default();
        }
    }
    if font.size.is_none() {
        return Font::default();
    }
    if let Some(tail) = tail {
        let mut rest = tail.trim_start();
        let Some(line) = rest.split_whitespace().next().and_then(line_height) else {
            return Font::default();
        };
        font.line_height = Some(line);
        rest = rest.get(line.len()..).unwrap_or_default().trim_start();
        if !rest.is_empty() {
            font.family = Some(rest.trim_end());
        }
    } else if let Some(at) = family_start {
        let family = head[at..].trim();
        if !family.is_empty() {
            font.family = Some(family);
        }
    }
    font
}

/// Reports whether a word of a `font` value is a weight.
fn is_font_weight(word: &str) -> bool {
    FONT_WEIGHTS
        .iter()
        .any(|weight| weight.eq_ignore_ascii_case(word))
        || word
            .parse::<u16>()
            .is_ok_and(|weight| (1..=1000).contains(&weight))
}

/// Returns the number of a length, with its unit or `%` suffix removed.
fn length_number(word: &str) -> Option<f32> {
    let number = [
        "%", "px", "pt", "in", "cm", "mm", "pc", "rem", "em", "ex", "ch", "q",
    ]
    .iter()
    .find_map(|unit| {
        word.strip_suffix(unit)
            .filter(|number| !number.trim().is_empty())
    })
    .unwrap_or(word);
    number
        .trim()
        .parse::<f32>()
        .ok()
        .filter(|value| value.is_finite())
}

/// Returns the keyword an `overflow` value names, in its written form.
fn overflow_keyword(word: &str) -> Option<&'static str> {
    OVERFLOWS
        .iter()
        .find(|keyword| keyword.eq_ignore_ascii_case(word))
        .copied()
}
