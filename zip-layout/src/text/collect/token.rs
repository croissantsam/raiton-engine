//! The token, walk and white space state of inline content collection.

use super::super::control::Control;
use super::super::inline_box::InlineBox;
use super::super::style::TextStyle;
use crate::font::FontSet;
use zip_dom::Document;
use zip_style::ComputedStyles;

/// One piece of the inline content, after white space collapsing.
#[derive(Clone, Debug)]
pub(crate) enum Token {
    /// A run of characters without a space, the unit a line breaks between.
    Word(Vec<(char, TextStyle)>),
    /// One space.
    Space {
        /// Style of the space.
        style: TextStyle,
        /// True when the space survives the start of a line.
        keep: bool,
        /// True when the space offers a soft wrap.
        wraps: bool,
    },
    /// A no-break space, which advances but paints nothing and never breaks.
    NoBreakSpace {
        /// Style of the space.
        style: TextStyle,
    },
    /// A glue space (U+2007, U+202F), which advances but paints nothing and
    /// forbids a break on both sides.
    GlueSpace {
        /// Style of the space.
        style: TextStyle,
    },
    /// One tab, which advances to the next tab stop of its line.
    Tab {
        /// Style of the tab.
        style: TextStyle,
    },
    /// A line feed that starts a new line.
    Break,
    /// A block child splits the inline content here into anonymous blocks.
    BlockBoundary,
    /// Horizontal padding of an inline element edge, which takes room.
    Edge {
        /// Style of the inline element.
        style: TextStyle,
        /// Width of the edge, in CSS pixels.
        width: f32,
    },
    /// A zero width space, which offers a break point without taking room.
    ZeroWidth {
        /// True when the white space of the break offers a soft wrap.
        wraps: bool,
    },
    /// A soft hyphen, which shows a hyphen only when the line breaks there.
    SoftHyphen {
        /// Style of the hyphen.
        style: TextStyle,
    },
    /// A format control character of the bidi algorithm: it paints nothing
    /// and takes no room, but it orders the items around it.
    BidiControl {
        /// The control character, such as LRE or PDF.
        character: char,
        /// Style of the control.
        style: TextStyle,
    },
    /// A group of inline content with `wrap-inside: avoid`.
    Avoid(Vec<Token>),
    /// A `textarea` control, which takes its own box.
    Control(Box<Control>),
    /// An element whose `display` is `inline-block`, which takes a box of its
    /// own around the inline content of the element.
    Inline(Box<InlineBox>),
    /// An inline-level absolutely positioned box: it paints out of the flow,
    /// and the marker records where its static position would be.
    Absolute(zip_dom::NodeId),
}

/// The page inputs of one inline content walk.
#[derive(Clone, Copy)]
pub(crate) struct Walk<'a, 'b, 'c> {
    /// The document whose nodes are walked.
    pub(crate) document: &'a Document,
    /// The computed styles of the page nodes.
    pub(crate) styles: &'a ComputedStyles<'b>,
    /// Maximum width that resolves percentage sizes.
    pub(crate) base: f32,
    /// The fonts of the page.
    pub(crate) fonts: &'c FontSet,
    /// Decoded size of every image, by URL.
    pub(crate) images: Option<&'c std::collections::HashMap<String, crate::ImageSize>>,
}

/// The white space state carried across the nodes of one block.
///
/// A collapsed white space waits until the next glyph is known, because a
/// collapsible segment break between two East Asian wide characters or beside
/// a zero width space disappears instead of becoming a space.
#[derive(Clone, Copy, Debug, Default)]
pub(crate) struct Pending {
    /// A collapsed white space waits for the next glyph.
    pub(crate) space: bool,
    /// The waiting white space holds a collapsible segment break.
    pub(crate) segment: bool,
    /// The last character written before the waiting white space.
    last: Option<char>,
    /// True when one of the spaces in the waiting run wraps.
    pub(crate) wraps: bool,
    /// Style of the node that wrote the waiting white space, so the space
    /// keeps the direction of that node rather than of the next glyph.
    style: Option<TextStyle>,
    /// True when the last character written was part of a word, so
    /// `text-transform: capitalize` does not uppercase the next letter.
    in_word: bool,
    /// True when a block child splits the inline content here. The next
    /// content starts a new line, and white space around the block collapses
    /// away.
    boundary: bool,
}

impl Pending {
    /// Writes the waiting white space before the glyph `next`, unless the
    /// segment break transformation removes it.
    pub(crate) fn emit(&mut self, next: char, style: &TextStyle, tokens: &mut Vec<Token>) {
        self.flush_boundary(tokens);
        if !self.space && !self.segment {
            return;
        }
        let removable = self.segment && removable(self.last, next);
        self.space = false;
        self.segment = false;
        let wraps = self.wraps;
        self.wraps = false;
        let space_style = self.style.take().unwrap_or(*style);
        if removable {
            return;
        }
        flush(tokens);
        tokens.push(Token::Space {
            style: space_style,
            keep: false,
            wraps,
        });
    }

    /// Writes a waiting collapsible space before a grouped inline box, so the
    /// space stays outside the group and a break may occur before it.
    pub(crate) fn flush_space(&mut self, style: &TextStyle, tokens: &mut Vec<Token>) {
        self.flush_boundary(tokens);
        if self.space || self.segment {
            let removable = false;
            self.space = false;
            self.segment = false;
            let wraps = self.wraps;
            self.wraps = false;
            let space_style = self.style.take().unwrap_or(*style);
            if !removable {
                flush(tokens);
                tokens.push(Token::Space {
                    style: space_style,
                    keep: false,
                    wraps,
                });
            }
        }
    }

    /// True when a block boundary waits for the next content.
    pub(crate) fn at_boundary(&self) -> bool {
        self.boundary
    }

    /// Starts a new line at a waiting block boundary.
    pub(crate) fn flush_boundary(&mut self, tokens: &mut Vec<Token>) {
        if !self.boundary {
            return;
        }
        self.boundary = false;
        flush(tokens);
        if !matches!(tokens.last(), Some(Token::Break)) {
            tokens.push(Token::Break);
        }
    }

    /// Remembers the style of the node whose white space waits.
    pub(crate) fn set_style(&mut self, style: &TextStyle) {
        if self.style.is_none() {
            self.style = Some(*style);
        }
    }

    /// Remembers the last character written, for the next segment break.
    pub(crate) fn written(&mut self, character: char) {
        self.last = Some(character);
    }

    /// True when the next letter starts a word for `capitalize`.
    pub(crate) fn word_start(&self) -> bool {
        !self.in_word
    }

    /// Remembers whether the last character written was part of a word.
    pub(crate) fn set_in_word(&mut self, in_word: bool) {
        self.in_word = in_word;
    }
}

/// Reports whether a token list holds a forced line break.
pub(crate) fn has_break(tokens: &[Token]) -> bool {
    tokens.iter().any(|token| match token {
        Token::Break => true,
        Token::Avoid(inner) => has_break(inner),
        _ => false,
    })
}

/// Reports whether a collapsible segment break between `before` and `after` disappears.
///
/// A break next to a zero width space goes, and so does one between two East
/// Asian wide characters that are neither Hangul.
fn removable(before: Option<char>, after: char) -> bool {
    let Some(before) = before else {
        return false;
    };
    before == '\u{200B}'
        || after == '\u{200B}'
        || (wide(before) && wide(after))
        || (wide(before) && punct_or_space(before))
        || (wide(after) && punct_or_space(after))
}

/// Reports whether a character is punctuation, a symbol or a space separator:
/// Unicode categories P*, S* or Zs.
///
/// The segment break rules name these classes next to a space-discarding
/// character so CJK punctuation glues to the text around it without a space.
fn punct_or_space(character: char) -> bool {
    matches!(
        character as u32,
        0x2010..=0x2027
            | 0x2030..=0x205E
            | 0x20A0..=0x20CF
            | 0x2100..=0x2BFF
            | 0x3000..=0x303F
            | 0x3099..=0x309F
            | 0x30A0
            | 0x30FB..=0x30FF
            | 0xFE10..=0xFE19
            | 0xFE30..=0xFE6F
            | 0xFF01..=0xFF0F
            | 0xFF1A..=0xFF20
            | 0xFF3B..=0xFF40
            | 0xFF5B..=0xFF65
            | 0xFFE0..=0xFFEE
    )
}

/// Reports whether a character is East Asian wide or fullwidth, never Hangul.
fn wide(character: char) -> bool {
    let code = character as u32;
    if matches!(code, 0x1100..=0x11FF | 0x3130..=0x318F | 0xAC00..=0xD7AF) {
        return false;
    }
    matches!(
        code,
        0x2E80..=0xA4CF | 0xF900..=0xFAFF | 0xFE30..=0xFE4F | 0xFF00..=0xFFEF | 0x20000..=0x3FFFD
    )
}

/// Closes the word being written, so the next piece starts its own token.
pub(crate) fn flush(tokens: &mut Vec<Token>) {
    if let Some(Token::Word(word)) = tokens.last() {
        if word.is_empty() {
            tokens.pop();
        }
    }
}
