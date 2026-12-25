//! Word placement and line breaking inside a word.

use super::super::collect::Token;
use super::Builder;
use super::punct::{closes, opens, wide};
use super::types::Placed;

/// Reports whether `character` is a zero width format control that paints
/// nothing and takes no room.
pub(crate) fn zero_width(character: char) -> bool {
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

/// Reports whether `character` forbids a soft wrap opportunity next to an
/// atomic inline box.
///
/// The non-breaking glue classes keep the pair together: figure and narrow
/// no-break spaces, word joiner, zero width joiner, zero width no-break space,
/// Mongolian vowel separator, combining grapheme joiner, non-breaking hyphen
/// and the Tibetan marks that glue to the following text.
pub(crate) fn forbids_atomic_break(character: char) -> bool {
    matches!(
        character as u32,
        0x034F
            | 0x0F08
            | 0x0F0C
            | 0x0F12
            | 0x180E
            | 0x2007
            | 0x200D
            | 0x2011
            | 0x202F
            | 0x2060
            | 0xFEFF
    )
}

/// Reports whether `character` extends the grapheme cluster of the character
/// before it, such as a combining mark, variation selector, skin tone or
/// keycap.
fn extends_cluster(character: char) -> bool {
    matches!(
        character as u32,
        0x0300..=0x036F
            | 0x0483..=0x0489
            | 0x0591..=0x05BD
            | 0x05BF | 0x05C1..=0x05C2
            | 0x0610..=0x061A
            | 0x064B..=0x065F
            | 0x0900..=0x0903
            | 0x093A..=0x094F
            | 0x0951..=0x0957
            | 0x0E31 | 0x0E34..=0x0E3A | 0x0E47..=0x0E4E
            | 0x1AB0..=0x1AFF
            | 0x1DC0..=0x1DFF
            | 0x20D0..=0x20FF
            | 0xFE00..=0xFE0F
            | 0xFE20..=0xFE2F
            | 0x1F3FB..=0x1F3FF
            | 0xE0020..=0xE007F
            | 0xE0100..=0xE01EF
    )
}

/// Reports whether `character` is an emoji or pictographic symbol that a zero
/// width joiner can join to another pictographic symbol.
fn pictographic(character: char) -> bool {
    matches!(
        character as u32,
        0x1F000..=0x1FAFF | 0x2600..=0x27BF | 0x2300..=0x23FF | 0x2B00..=0x2BFF
    )
}

impl Builder<'_> {
    /// Places one word, which wraps on its own white space or between glyphs.
    pub(super) fn word(
        &mut self,
        word: &[(char, super::super::style::TextStyle)],
        index: usize,
        after_glue: bool,
    ) {
        let visible =
            |(character, _): &(char, super::super::style::TextStyle)| !zero_width(*character);
        let total: f32 = word
            .iter()
            .filter(|entry| visible(entry))
            .map(|(character, style)| style.glyph_width(*character, self.fonts))
            .sum::<f32>()
            - word
                .iter()
                .rev()
                .find(|entry| visible(entry))
                .map_or(0.0, |(_, style)| style.spacing_after());
        // The boundary between two characters takes the wrap ability of the
        // nearest common ancestor, so a word that follows a wrapping glyph may
        // still wrap, and a word with a wrapping glyph may wrap after one.
        let wraps = word.iter().any(|(_, style)| style.white_space.wraps())
            || self
                .line
                .placed
                .last()
                .is_some_and(|placed| placed.glyph && placed.style.white_space.wraps());
        // A bidi control takes no room and offers no break, so a word that
        // follows it continues the word before it.
        // An out-of-flow box takes no room and offers no break, so a word that
        // follows its marker continues the word before it.
        let after_absolute = index > 0 && matches!(self.tokens[index - 1], Token::Absolute(_));
        let after_control = self.line.placed.last().is_some_and(|placed| {
            !placed.glyph && placed.width == 0.0 && placed.character.is_some_and(|character| {
                matches!(
                    character as u32,
                    0x061C | 0x180E | 0x200C..=0x200F | 0x202A..=0x202E | 0x2060..=0x206F | 0xFEFF
                )
            })
        });
        let trailing_edge = self
            .tokens
            .get(index + 1)
            .is_some_and(|next| matches!(next, Token::Edge { width, .. } if *width != 0.0));
        let has_visible = word.iter().any(&visible);
        let all_closing = has_visible
            && word
                .iter()
                .filter(|entry| visible(entry))
                .all(|(character, _)| closes(*character));
        let closing = !trailing_edge
            && ((self.indent.hang_last && all_closing) || (self.indent.allow_end && all_closing));
        let start_hang = if self.indent.hang_first {
            self.line
                .placed
                .first()
                .filter(|placed| {
                    placed.character.is_some_and(opens) && placed.style.left_border <= 0.0
                })
                .map_or(0.0, |placed| placed.width)
        } else {
            0.0
        };
        let allow_end = self.indent.allow_end && !trailing_edge;
        let end_hang = if trailing_edge {
            0.0
        } else if self.indent.hang_last && self.lines.is_empty() {
            word.iter()
                .rev()
                .find(|entry| visible(entry))
                .filter(|(character, _)| closes(*character))
                .map_or(0.0, |(character, style)| {
                    style.glyph_width(*character, self.fonts)
                })
        } else if allow_end {
            word.iter()
                .rev()
                .filter(|entry| visible(entry))
                .take_while(|(character, _)| closes(*character))
                .map(|(character, style)| style.glyph_width(*character, self.fonts))
                .sum()
        } else {
            0.0
        };
        // A leading format control forbids a break before the word that
        // follows it when it directly follows content, even an atomic inline
        // box. After a space the break opportunity stays. A non-breaking glue
        // character directly after an atomic inline does the same.
        let after_inline = self
            .line
            .placed
            .last()
            .is_some_and(|placed| placed.inline.is_some());
        let leading_joiner = word.first().is_some_and(|(character, _)| {
            zero_width(*character) || (after_inline && super::forbids_atomic_break(*character))
        }) && !self.line.placed.last().is_some_and(|placed| placed.space);
        // A word that may break between any two glyphs fills the rest of the
        // line instead of moving whole to the next line.
        let breaks_inside = word.iter().any(|(_, style)| style.break_anywhere);
        if (wraps || self.opportunity)
            && !after_glue
            && !((after_control || after_absolute || leading_joiner)
                && !word.first().is_some_and(|(_, style)| style.break_anywhere))
            && !breaks_inside
            && !self.line.placed.is_empty()
            && (self.hung || self.line.width + total - start_hang - end_hang > self.width)
            && !closing
        {
            self.close();
            self.line.width = self.indent.rest;
            self.hung = false;
            self.break_at = None;
        }
        self.opportunity = false;
        // A word that does not fit breaks between two characters only
        // when `overflow-wrap` or `word-break` asks for it, or between
        // two wide glyphs. After a glue space the first glyph stays
        // with it, and a later break needs an opportunity between the
        // two glyphs.
        let mut position = 0usize;
        while position < word.len() {
            let (character, style) = word[position];
            if zero_width(character) {
                self.place_control(character, style);
                position += 1;
                continue;
            }
            let previous = word[..position]
                .iter()
                .rev()
                .find(|entry| visible(entry))
                .map(|(character, _)| *character);
            let wide_break = previous.is_some_and(|before| style.breaks_between(before, character));
            // An unbreakable cluster stays on one line as a unit: an opening
            // punctuation mark pulls the next glyph with it, and a closing
            // mark stays with the glyph before it.
            let mut cluster = 0.0_f32;
            let mut end = position;
            let mut previous_char = character;
            let mut joined = false;
            let mut zwj = false;
            let mut emoji_join = false;
            while end < word.len() {
                let (next_character, next_style) = word[end];
                if zero_width(next_character) {
                    joined = true;
                    zwj = next_character == '\u{200D}';
                    end += 1;
                    continue;
                }
                if end > position {
                    // `line-break: anywhere` may break before a combining
                    // grapheme joiner, which overrides its glue rule.
                    let cgj = next_character == '\u{034F}' && next_style.break_anywhere;
                    let same_cluster =
                        (extends_cluster(next_character) && !cgj) || (zwj && emoji_join);
                    let boundary = !same_cluster
                        && (next_style.break_anywhere
                            || (!after_glue && next_style.break_words)
                            || (!joined
                                && next_style.breaks_between(previous_char, next_character)));
                    if boundary {
                        break;
                    }
                    // `auto-phrase` gives up suppressing a break between two
                    // wide characters when keeping the phrase together would
                    // overflow the line. A word joiner or zero width joiner
                    // keeps the pair unbreakable.
                    if next_style.auto_phrase
                        && !joined
                        && wide(previous_char)
                        && wide(next_character)
                        && cluster + next_style.glyph_body(next_character, self.fonts)
                            > (self.width - self.line.width).max(0.0)
                    {
                        break;
                    }
                }
                cluster += next_style.glyph_body(next_character, self.fonts);
                if zwj && emoji_join && pictographic(next_character) {
                    emoji_join = true;
                } else {
                    emoji_join = pictographic(previous_char);
                }
                previous_char = next_character;
                joined = false;
                zwj = false;
                end += 1;
            }
            let joined_before = position > 0 && zero_width(word[position - 1].0);
            let auto_wide = previous.is_some_and(|before| {
                style.auto_phrase && !joined_before && wide(before) && wide(character)
            });
            let may_break = if after_glue {
                wide_break || style.break_anywhere
            } else {
                style.break_words
                    || style.break_anywhere
                    || wide_break
                    || (auto_wide && self.line.width + cluster > self.width)
            };
            let hang_closing = !trailing_edge
                && ((self.indent.hang_last && closes(character))
                    || (allow_end && closes(character)));
            // Closing punctuation that does not fit may hang past the end of
            // the line, so the cluster before it stays on the line when only
            // those marks overflow.
            let hang_tail = allow_end && self.line.width + cluster > self.width && {
                let available = (self.width - self.line.width).max(0.0);
                let mut used = 0.0_f32;
                let mut over = false;
                let mut ok = true;
                for (next_character, next_style) in &word[position..end] {
                    if zero_width(*next_character) {
                        continue;
                    }
                    let advance = next_style.glyph_width(*next_character, self.fonts);
                    if over || used + advance > available + 0.001 {
                        if closes(*next_character) {
                            over = true;
                        } else {
                            ok = false;
                            break;
                        }
                    } else {
                        used += advance;
                    }
                }
                ok && over
            };
            if wraps
                && may_break
                && !self.line.placed.is_empty()
                && self.line.width + cluster > self.width
                && !hang_closing
                && !hang_tail
            {
                self.close();
                self.line.width = self.indent.rest;
                self.break_at = None;
            }
            self.hung = false;
            for (character, style) in &word[position..end] {
                if zero_width(*character) {
                    self.place_control(*character, *style);
                    continue;
                }
                let advance = style.glyph_width(*character, self.fonts);
                if allow_end
                    && closes(*character)
                    && !self.line.placed.is_empty()
                    && self.line.width + advance > self.width + 0.001
                {
                    let x = self
                        .line
                        .placed
                        .last()
                        .filter(|placed| placed.hang && placed.glyph)
                        .map_or(self.line.width, |placed| placed.x + placed.width);
                    self.line.placed.push(Placed {
                        x,
                        width: advance,
                        style: *style,
                        glyph: true,
                        character: Some(*character),
                        space: false,
                        keep: false,
                        glue: false,
                        hang: true,
                        control: None,
                        inline: None,
                        dy: 0.0,
                    });
                    self.line.height = self.line.height.max(style.line_height);
                    self.hung = true;
                    continue;
                }
                let x = self.line.width;
                self.line.placed.push(Placed {
                    x,
                    width: advance,
                    style: *style,
                    glyph: true,
                    character: Some(*character),
                    space: false,
                    keep: false,
                    glue: false,
                    hang: false,
                    control: None,
                    inline: None,
                    dy: 0.0,
                });
                self.line.width += advance;
                self.line.height = self.line.height.max(style.line_height);
            }
            position = end;
        }
    }

    /// Places one zero width format control of a word in its line.
    fn place_control(&mut self, character: char, style: super::super::style::TextStyle) {
        self.line.placed.push(Placed {
            x: self.line.width,
            width: 0.0,
            style,
            glyph: false,
            character: Some(character),
            space: false,
            keep: false,
            glue: false,
            hang: false,
            control: None,
            inline: None,
            dy: 0.0,
        });
    }
}
