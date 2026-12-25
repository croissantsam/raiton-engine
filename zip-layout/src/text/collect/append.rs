//! White space collapsing and character classification of inline text.

use super::super::punctuation::is_punctuation;
use super::super::style::{FaceKind, TextStyle, TextTransform, resolve};
use super::token::{Pending, Token, Walk, flush};
use crate::font::FontSet;
use zip_dom::{Document, NodeId};
use zip_style::ComputedStyle;

/// Reports whether a character is a format control that paints nothing and
/// takes no room.
fn zero_width_format(character: char) -> bool {
    matches!(
        character as u32,
        0x034F
            | 0x061C
            | 0x180E
            | 0x200C..=0x200F
            | 0x202A..=0x202E
            | 0x2060..=0x206F
            | 0xFEFF
    )
}

/// Reports whether a character always forces a line break, as BK and NL
/// classes ask.
fn forced_break(character: char) -> bool {
    matches!(character, '\u{2028}' | '\u{2029}')
}

/// Reports whether a control character must paint a visible glyph.
fn visible_control(character: char) -> bool {
    matches!(
        character as u32,
        0x0000..=0x0008 | 0x000B | 0x000C | 0x000E..=0x001F | 0x007F..=0x009F
    )
}

/// Reports whether a character is a Unicode space separator (Zs) other than
/// the non-breaking space.
fn is_space_separator(character: char) -> bool {
    matches!(
        character,
        '\u{1680}' | '\u{2000}'..='\u{200A}' | '\u{202F}' | '\u{205F}' | '\u{3000}'
    )
}

/// Reports whether a character is white space the text pass collapses.
///
/// CSS names a fixed set: space, tab, line feed, carriage return and form
/// feed. `char::is_whitespace` is wider than that, and it includes the
/// ideographic space `U+3000`, which CSS does not collapse: a page that writes
/// it expects a glyph as wide as a glyph.
fn is_white_space(character: char) -> bool {
    matches!(character, ' ' | '\t' | '\n' | '\r')
}

/// Appends the text content of a subtree, which is what a control holds.
pub(crate) fn content(document: &Document, children: &[NodeId], text: &mut String) {
    for child in children {
        let Some(node) = document.node(*child) else {
            continue;
        };
        if let Some(value) = node.data().as_text() {
            text.push_str(value);
        } else {
            content(document, node.children(), text);
        }
    }
}

/// Remembers whether `character` belongs to a word, for `capitalize`.
///
/// A letter or a digit continues the word, and so does an apostrophe inside
/// it. White space and every other punctuation end the word, so the letter
/// after a quote starts a new one.
fn note_word(in_word: &mut bool, character: char) {
    *in_word = character.is_alphanumeric()
        || matches!(character, '\'' | '\u{2019}' | '\u{00B7}' | '\u{0387}');
}

/// Applies `text-transform` to the characters of one text node.
///
/// `in_word` carries the word state across text nodes, because a word may
/// begin in one inline element and end in another.
fn transform_text(
    text: &str,
    transform: TextTransform,
    collapse: bool,
    face: FaceKind,
    fonts: &FontSet,
    in_word: &mut bool,
) -> String {
    match transform {
        TextTransform::None => {
            for character in text.chars() {
                note_word(in_word, character);
            }
            text.to_string()
        }
        TextTransform::Uppercase => {
            let mut out = String::new();
            for character in text.chars() {
                for mapped in character.to_uppercase() {
                    note_word(in_word, mapped);
                    out.push(mapped);
                }
            }
            out
        }
        TextTransform::Lowercase => {
            let mut out = String::new();
            for character in text.chars() {
                for mapped in character.to_lowercase() {
                    note_word(in_word, mapped);
                    out.push(mapped);
                }
            }
            out
        }
        TextTransform::Capitalize => {
            let mut out = String::new();
            for character in text.chars() {
                if character.is_alphanumeric() {
                    if *in_word {
                        out.push(character);
                    } else {
                        out.extend(character.to_uppercase());
                        *in_word = true;
                    }
                } else {
                    out.push(character);
                    note_word(in_word, character);
                }
            }
            out
        }
        TextTransform::MathAuto => {
            let mut out = String::new();
            for character in text.chars() {
                let mapped = super::super::mathvariant::italic(character);
                let mapped = if mapped != character
                    && let FaceKind::Face(font) = face
                    && !fonts.has_glyph(font, mapped)
                {
                    character
                } else {
                    mapped
                };
                note_word(in_word, mapped);
                out.push(mapped);
            }
            out
        }
        TextTransform::FullWidth => {
            let mut space = false;
            let mut out = String::new();
            for character in text.chars() {
                if character == ' ' {
                    if collapse && space {
                        continue;
                    }
                    space = true;
                    out.push('\u{3000}');
                } else {
                    space = false;
                    if ('!'..='~').contains(&character) {
                        let mapped = char::from_u32(character as u32 + 0xFEE0).unwrap_or(character);
                        out.push(mapped);
                    } else {
                        out.push(character);
                    }
                }
            }
            for character in out.chars() {
                note_word(in_word, character);
            }
            out
        }
    }
}

/// Returns the byte length of the `::first-letter` prefix of `text`.
///
/// The prefix holds the leading punctuation, the first non-punctuation
/// character, and the punctuation that follows it. Leading white space is part
/// of the prefix. `None` means the text holds no character to select.
fn first_letter_end(text: &str, keeps_spaces: bool, keeps_newlines: bool) -> Option<usize> {
    let mut characters = text.char_indices().peekable();
    let mut end = 0;
    let mut selected = false;
    while let Some(&(index, character)) = characters.peek() {
        if character.is_whitespace() {
            if !is_white_space(character) {
                return None;
            }
            let newline = matches!(character, '\n' | '\r' | '\u{000C}');
            if keeps_spaces || (newline && keeps_newlines) {
                return None;
            }
            characters.next();
            continue;
        }
        if is_punctuation(character) {
            selected = true;
            end = index + character.len_utf8();
            characters.next();
            continue;
        }
        selected = true;
        end = index + character.len_utf8();
        characters.next();
        while let Some(&(index, character)) = characters.peek() {
            if is_punctuation(character) {
                end = index + character.len_utf8();
                characters.next();
            } else {
                break;
            }
        }
        break;
    }
    (selected && end > 0).then_some(end)
}

/// Appends text, with the pending `::first-letter` style on its first cluster.
pub(crate) fn append_with_first(
    text: &str,
    style: &TextStyle,
    first: &mut Option<TextStyle>,
    fonts: &FontSet,
    tokens: &mut Vec<Token>,
    pending: &mut Pending,
) {
    if let Some(first_style) = first.take() {
        let white_space = style.white_space;
        if let Some(end) = first_letter_end(
            text,
            white_space.keeps_spaces(),
            white_space.keeps_newlines(),
        ) {
            let (prefix, rest) = text.split_at(end);
            append(prefix, &first_style, fonts, tokens, pending);
            if !rest.is_empty() {
                append(rest, style, fonts, tokens, pending);
            }
        } else {
            *first = Some(first_style);
            append(text, style, fonts, tokens, pending);
        }
    } else {
        append(text, style, fonts, tokens, pending);
    }
}

/// Appends the generated content of one pseudo-element to the tokens.
#[allow(clippy::too_many_arguments)]
pub(crate) fn append_pseudo(
    walk: &Walk<'_, '_, '_>,
    parent: &TextStyle,
    parent_text: &str,
    pseudo: Option<&ComputedStyle<'_>>,
    content: Option<&str>,
    first: &mut Option<TextStyle>,
    tokens: &mut Vec<Token>,
    pending: &mut Pending,
) {
    let (Some(pseudo), Some(content)) = (pseudo, content) else {
        return;
    };
    if content.is_empty() {
        return;
    }
    let (style, _) = resolve(Some(pseudo), parent, parent_text, walk.fonts);
    append_with_first(content, &style, first, walk.fonts, tokens, pending);
}

/// Appends the characters of one text node, applying white space rules.
pub(crate) fn append(
    text: &str,
    style: &TextStyle,
    fonts: &FontSet,
    tokens: &mut Vec<Token>,
    pending: &mut Pending,
) {
    let white_space = style.white_space;
    let transformed;
    let mut in_word = !pending.word_start();
    let text = match style.transform {
        TextTransform::None => {
            let mut state = in_word;
            transform_text(
                text,
                TextTransform::None,
                !white_space.keeps_spaces(),
                style.face,
                fonts,
                &mut state,
            );
            in_word = state;
            text
        }
        transform => {
            transformed = transform_text(
                text,
                transform,
                !white_space.keeps_spaces(),
                style.face,
                fonts,
                &mut in_word,
            );
            &transformed
        }
    };
    pending.set_in_word(in_word);
    let mut characters = text.chars().peekable();
    while let Some(mut character) = characters.next() {
        // A carriage return acts as a space in every white space mode.
        if character == '\r' {
            if characters.peek() == Some(&'\n') {
                characters.next();
            }
            character = ' ';
        }
        // Line-breaking classes BK and NL always force a break.
        if forced_break(character) {
            flush(tokens);
            *pending = Pending::default();
            tokens.push(Token::Break);
            continue;
        }
        // Other control characters paint a visible glyph.
        let character = if visible_control(character) {
            '\u{25A1}'
        } else {
            character
        };
        // A no-break space is blank in Ahem and never offers a break point.
        // It does not collapse, so it keeps its advance in the middle of a
        // line.
        if character == '\u{00A0}' {
            pending.emit(character, style, tokens);
            flush(tokens);
            tokens.push(Token::NoBreakSpace { style: *style });
            pending.written(character);
            continue;
        }
        // Figure space and narrow no-break space are glue (U+2007, U+202F):
        // they advance like a space but offer no break on either side.
        if matches!(character, '\u{2007}' | '\u{202F}') {
            pending.emit(character, style, tokens);
            flush(tokens);
            tokens.push(Token::GlueSpace { style: *style });
            pending.written(character);
            continue;
        }
        // A Unicode space separator other than no-break space is a space, not
        // a glyph: it advances one font size and paints nothing, and Ahem
        // draws nothing for it. It never collapses.
        if is_space_separator(character) {
            pending.emit(character, style, tokens);
            flush(tokens);
            tokens.push(Token::Space {
                style: *style,
                keep: true,
                wraps: white_space.wraps(),
            });
            pending.written(character);
            continue;
        }
        // Zero width characters paint nothing and take no room. A zero width
        // space is also a break opportunity, so it closes the word before it:
        // the next word starts a new token and a line may break there.
        if character == '\u{200B}' {
            pending.emit(character, style, tokens);
            flush(tokens);
            tokens.push(Token::ZeroWidth {
                wraps: white_space.wraps(),
            });
            pending.written(character);
            continue;
        }
        if character == '\u{00AD}' {
            // With `hyphens: none` a soft hyphen is invisible and offers no
            // break, so it does not split the word around it.
            if !style.hyphenate {
                continue;
            }
            pending.emit(character, style, tokens);
            flush(tokens);
            tokens.push(Token::SoftHyphen { style: *style });
            pending.written(character);
            continue;
        }
        if matches!(
            character,
            '\u{061C}' | '\u{200E}' | '\u{200F}' | '\u{202A}'..='\u{202E}' | '\u{2066}'..='\u{2069}'
        ) {
            // A bidi format control paints nothing and takes no room, but it
            // orders the items around it.
            pending.emit(character, style, tokens);
            flush(tokens);
            tokens.push(Token::BidiControl {
                character,
                style: *style,
            });
            continue;
        }
        if zero_width_format(character) {
            // A format control stays inside its word: it paints nothing and
            // takes no room, but it joins the characters around it.
            pending.emit(character, style, tokens);
            push_word(character, *style, tokens);
            continue;
        }
        if is_white_space(character) {
            if character == '\n' && white_space.keeps_newlines() {
                flush(tokens);
                *pending = Pending::default();
                tokens.push(Token::Break);
            } else if white_space.keeps_spaces() {
                // A collapsible space before a preserved one stays: the two
                // are not one run of collapsible white space.
                pending.emit(character, style, tokens);
                flush(tokens);
                // A tab reaches the next tab stop of its line, which the line
                // builder measures, so its width depends on where it starts.
                if character == '\t' {
                    tokens.push(Token::Tab { style: *style });
                } else {
                    tokens.push(Token::Space {
                        style: *style,
                        keep: true,
                        wraps: white_space.wraps(),
                    });
                }
                *pending = Pending::default();
            } else {
                // White space at the start of an anonymous block collapses
                // away, like white space at the start of a line.
                if pending.at_boundary() {
                    continue;
                }
                pending.space = true;
                pending.wraps |= white_space.wraps();
                pending.set_style(style);
                if character == '\n' {
                    pending.segment = true;
                }
            }
            continue;
        }
        pending.emit(character, style, tokens);
        push_word(character, *style, tokens);
        pending.written(character);
    }
}

/// Appends one glyph to the word of the line, starting a new word when the
/// wrap ability changes.
///
/// The boundary between a `white-space: pre` run and a wrapping run is a soft
/// wrap opportunity, because the nearest common ancestor of the two characters
/// controls breaking there, not either character's own style.
fn push_word(character: char, style: TextStyle, tokens: &mut Vec<Token>) {
    match tokens.last_mut() {
        Some(Token::Word(word))
            if word
                .last()
                .is_none_or(|(_, last)| last.white_space.wraps() == style.white_space.wraps()) =>
        {
            word.push((character, style));
        }
        _ => tokens.push(Token::Word(vec![(character, style)])),
    }
}
