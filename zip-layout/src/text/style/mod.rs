//! The text style of one element, in Ahem metrics.
//!
//! A style holds what the text pass needs: the font size, which is also the
//! width and the height of a glyph, the line height, the two spacing values,
//! the color and the `white-space` mode.
//!
//! `font-size` inherits as computed text, so a child whose text equals its
//! parent's inherits the parent size. Resolving the same declaration a second
//! time would multiply a relative size, as `body { font-size: 2em }` shows.

mod align;
mod rtl;
mod value;

pub(super) use align::{Alignment, alignment, justifies_all, last_alignment, match_parent};
pub(super) use rtl::{is_rtl, is_rtl_character};

use crate::font::FontSet;
use value::{MEDIUM, breaks, font_size};
use zip_dom::{Document, NodeId};
use zip_style::{ComputedStyle, ComputedStyles, PropertyId};

/// How `white-space` treats spaces, line feeds and wrapping.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum WhiteSpace {
    /// Collapse white space, wrap at a space.
    Normal,
    /// Collapse white space, never wrap.
    NoWrap,
    /// Keep spaces and line feeds, never wrap.
    Pre,
    /// Keep spaces and line feeds, wrap at a space.
    PreWrap,
    /// Collapse spaces, keep line feeds, wrap at a space.
    PreLine,
    /// Keep everything, wrap at a space.
    BreakSpaces,
}

impl WhiteSpace {
    /// Reads a `white-space` value; an unknown one is `normal`.
    fn read(text: &str) -> Self {
        let text = text.trim();
        if text.eq_ignore_ascii_case("nowrap") {
            Self::NoWrap
        } else if text.eq_ignore_ascii_case("pre") {
            Self::Pre
        } else if text.eq_ignore_ascii_case("pre-wrap") {
            Self::PreWrap
        } else if text.eq_ignore_ascii_case("pre-line") {
            Self::PreLine
        } else if text.eq_ignore_ascii_case("break-spaces") {
            Self::BreakSpaces
        } else {
            Self::Normal
        }
    }

    /// True when a space keeps its place, even at the start of a line.
    pub(super) fn keeps_spaces(self) -> bool {
        matches!(self, Self::Pre | Self::PreWrap | Self::BreakSpaces)
    }

    /// True when a line feed starts a new line.
    pub(super) fn keeps_newlines(self) -> bool {
        !matches!(self, Self::Normal | Self::NoWrap)
    }

    /// True when a line breaks at the content width.
    pub(super) fn wraps(self) -> bool {
        !matches!(self, Self::Pre | Self::NoWrap)
    }
}

/// One `text-decoration-inset` value: a pixel length or a share of the line.
#[derive(Clone, Copy, Debug, PartialEq)]
pub(crate) enum Inset {
    /// A length in CSS pixels.
    Px(f32),
    /// A fraction of the line width.
    Percent(f32),
}

/// How `text-transform` changes the characters of a text run.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum TextTransform {
    /// No change.
    None,
    /// Uppercase every letter.
    Uppercase,
    /// Lowercase every letter.
    Lowercase,
    /// Uppercase the first letter of every word.
    Capitalize,
    /// Map ASCII spaces and printable characters to their full-width forms.
    FullWidth,
    /// Map a single MathML identifier character to Mathematical Italic.
    MathAuto,
}

/// How `unicode-bidi` opens an explicit bidi scope around an inline box.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub(crate) enum BidiKind {
    /// `normal`: no explicit scope of its own.
    #[default]
    Normal,
    /// `embed`: an additional embedding level.
    Embed,
    /// `isolate`: a new isolated sequence, neutral to its neighbours.
    Isolate,
    /// `bidi-override`: an embedding level that forces the direction.
    Override,
    /// `isolate-override`: an isolated sequence that forces the direction.
    IsolateOverride,
    /// `plaintext`: the direction comes from the first strong character.
    Plaintext,
}

impl BidiKind {
    /// Reads a `unicode-bidi` value; an unknown one is `normal`.
    fn read(text: &str) -> Self {
        let text = text.trim();
        if text.eq_ignore_ascii_case("embed") {
            Self::Embed
        } else if text.eq_ignore_ascii_case("isolate") {
            Self::Isolate
        } else if text.eq_ignore_ascii_case("bidi-override") {
            Self::Override
        } else if text.eq_ignore_ascii_case("isolate-override") {
            Self::IsolateOverride
        } else if text.eq_ignore_ascii_case("plaintext") {
            Self::Plaintext
        } else {
            Self::Normal
        }
    }
}

/// Which font a stretch of text draws with.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum FaceKind {
    /// Ahem, the test font of WPT: a square of the font size per glyph.
    Ahem,
    /// A real face registered on the page, by its index.
    Face(u16),
}

mod read;

pub(crate) use read::{LineBreakMode, TextStyle, VerticalAlign, effective_alignment};

/// Returns the text style of a block, with its font size resolved.
///
/// The chain of ancestors is walked from the root, because a `font-size` in
/// `em` or `%` needs the size of its parent.
pub(super) fn block_style(
    document: &Document,
    styles: &ComputedStyles<'_>,
    node: NodeId,
    fonts: &FontSet,
) -> (TextStyle, String) {
    let mut chain = Vec::new();
    let mut current = Some(node);
    while let Some(node) = current {
        chain.push(node);
        current = document.node(node).and_then(|node| node.parent());
    }
    chain.reverse();
    let mut size = MEDIUM;
    let mut text = String::from("medium");
    let mut line = MEDIUM * value::NORMAL_LINE_HEIGHT;
    let last = chain.len().saturating_sub(1);
    for (index, &node) in chain.iter().enumerate() {
        let resolved = styles.get(node);
        let (next, next_text) = resolve_size(resolved, size, &text);
        size = next;
        text = next_text;
        if index == last {
            break;
        }
        if let Some(resolved) = resolved {
            let declared = resolved.get(PropertyId::LineHeight).trim();
            line = if declared.eq_ignore_ascii_case("inherit")
                || declared.eq_ignore_ascii_case("unset")
                || declared.eq_ignore_ascii_case("revert")
            {
                line
            } else if declared.eq_ignore_ascii_case("initial") || declared.is_empty() {
                size
            } else {
                value::line_height(declared, size)
            };
        }
    }
    // The box of a block paints its own background and border, so its text
    // runs must not paint a second fragment around themselves.
    let mut style = TextStyle::read(styles.get(node), size, fonts, line, size);
    style.owner_node = node.get();
    // `vertical-align` applies to inline-level boxes, never to the text of the
    // block container itself.
    style.vertical = 0.0;
    style.paint = None;
    style.left_padding = 0.0;
    style.right_padding = 0.0;
    style.left_margin = 0.0;
    style.right_margin = 0.0;
    style.left_border = 0.0;
    style.right_border = 0.0;
    (style, text)
}

/// Resolves the text style of one inline element against its parent.
pub(super) fn resolve(
    style: Option<&ComputedStyle<'_>>,
    parent: &TextStyle,
    parent_text: &str,
    fonts: &FontSet,
) -> (TextStyle, String) {
    let (size, text) = resolve_size(style, parent.font_size, parent_text);
    (
        TextStyle::read(style, size, fonts, parent.line_height, parent.font_size),
        text,
    )
}

/// Resolves a `font-size` against the size of the parent, with its text.
fn resolve_size(
    style: Option<&ComputedStyle<'_>>,
    parent: f32,
    parent_text: &str,
) -> (f32, String) {
    let Some(style) = style else {
        return (parent, parent_text.to_owned());
    };
    let text = style.get(PropertyId::FontSize).trim().to_owned();
    if text == parent_text {
        return (parent, text);
    }
    (font_size(&text, parent), text)
}

/// How far `text-indent` moves the first line and the lines after it.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub(super) struct Indent {
    /// Indent of the first line of the block, in CSS pixels.
    pub(super) first: f32,
    /// Indent of a line after a soft wrap, in CSS pixels.
    pub(super) rest: f32,
    /// Indent of a line after a forced break, in CSS pixels.
    pub(super) after_break: f32,
    /// True when `hanging-punctuation: first` is set.
    pub(super) hang_first: bool,
    /// True when `hanging-punctuation: last` is set.
    pub(super) hang_last: bool,
    /// True when `hanging-punctuation: allow-end` or `force-end` is set.
    pub(super) allow_end: bool,
}

impl Indent {
    /// No indent, for the content of a control or a nested box.
    pub(super) fn none() -> Self {
        Self {
            first: 0.0,
            rest: 0.0,
            after_break: 0.0,
            hang_first: false,
            hang_last: false,
            allow_end: false,
        }
    }
}

/// Reads `text-indent` of a block of the given width.
///
/// A pixel length, a percentage of the content width and an `em` length are
/// read, and a negative value moves the line to the left, as CSS allows. The
/// `hanging` keyword moves the value to every line but the first, and
/// `each-line` is read but has no effect until the pass knows where a forced
/// break starts a new block of lines.
pub(super) fn text_indent(style: Option<&ComputedStyle<'_>>, width: f32, font_size: f32) -> Indent {
    let Some(style) = style else {
        return Indent::default();
    };
    let text = style.get(PropertyId::TextIndent);
    let mut value = 0.0;
    let mut hanging = false;
    let mut each_line = false;
    for word in text.split_whitespace() {
        if word.eq_ignore_ascii_case("hanging") {
            hanging = true;
        } else if word.eq_ignore_ascii_case("each-line") {
            each_line = true;
        } else {
            value = indent_value(word, width, font_size);
        }
    }
    let first = if hanging { 0.0 } else { value };
    let rest = if hanging { value } else { 0.0 };
    let after_break = if hanging && each_line {
        0.0
    } else if hanging || each_line {
        value
    } else {
        0.0
    };
    let hanging = style.get(PropertyId::HangingPunctuation);
    let hang_first = hanging
        .split_whitespace()
        .any(|word| word.eq_ignore_ascii_case("first"));
    let hang_last = hanging
        .split_whitespace()
        .any(|word| word.eq_ignore_ascii_case("last"));
    let allow_end = hanging.split_whitespace().any(|word| {
        word.eq_ignore_ascii_case("allow-end") || word.eq_ignore_ascii_case("force-end")
    });
    Indent {
        first,
        rest,
        after_break,
        hang_first,
        hang_last,
        allow_end,
    }
}

/// Reads one `text-indent` length against the content width and the font size.
fn indent_value(word: &str, width: f32, font_size: f32) -> f32 {
    crate::Length::read(word, font_size)
        .and_then(|length| length.resolve(width))
        .unwrap_or(0.0)
}

/// Reads `text-box-trim`: which end of the block drops its half-leading.
///
/// The reader keeps the two keywords it draws. `none`, an empty value and a
/// word it does not know trim nothing, so a page never loses its leading by
/// accident.
pub(super) fn text_box_trim(style: Option<&ComputedStyle<'_>>) -> (bool, bool) {
    let Some(style) = style else {
        return (false, false);
    };
    let text = style.get(PropertyId::TextBoxTrim);
    let start = breaks(text, &["trim-start", "trim-both"]);
    let end = breaks(text, &["trim-end", "trim-both"]);
    (start, end)
}
