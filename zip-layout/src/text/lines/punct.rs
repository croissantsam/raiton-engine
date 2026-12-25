//! Line breaking and hanging punctuation rules.

use super::super::style::LineBreakMode;
use super::types::Line;

/// Code points of opening punctuation classes that must not end a line.
const OPENING: &[u32] = &[
    0x0028, 0x005B, 0x007B, 0x0F3A, 0x0F3C, 0x169B, 0x201A, 0x201E, 0x2045, 0x207D, 0x208D, 0x2329,
    0x2768, 0x276A, 0x276C, 0x276E, 0x2770, 0x2772, 0x2774, 0x27E6, 0x27E8, 0x27EA, 0x2983, 0x2985,
    0x2987, 0x2989, 0x298B, 0x298D, 0x298F, 0x2991, 0x2993, 0x2995, 0x2997, 0x29D8, 0x29DA, 0x29FC,
    0x3008, 0x300A, 0x300C, 0x300E, 0x3010, 0x3014, 0x3016, 0x3018, 0x301A, 0x301D, 0xFE35, 0xFE37,
    0xFE39, 0xFE3B, 0xFE3D, 0xFE3F, 0xFE41, 0xFE43, 0xFE47, 0xFE59, 0xFE5B, 0xFE5D, 0xFF08, 0xFF3B,
    0xFF5B, 0xFF5F, 0xFF62,
];

/// Code points of closing punctuation and separator classes that must not
/// start a line.
const CLOSING: &[(u32, u32)] = &[
    (0x0029, 0x0029),
    (0x005D, 0x005D),
    (0x007D, 0x007D),
    (0x0E5A, 0x0E5B),
    (0x0F3B, 0x0F3B),
    (0x0F3D, 0x0F3D),
    (0x169C, 0x169C),
    (0x17D4, 0x17D4),
    (0x17D6, 0x17D6),
    (0x17DA, 0x17DA),
    (0x203C, 0x203C),
    (0x2046, 0x2046),
    (0x207E, 0x207E),
    (0x208E, 0x208E),
    (0x232A, 0x232A),
    (0x2769, 0x2769),
    (0x276B, 0x276B),
    (0x276D, 0x276D),
    (0x276F, 0x276F),
    (0x2771, 0x2771),
    (0x2773, 0x2773),
    (0x2775, 0x2775),
    (0x27E7, 0x27E7),
    (0x27E9, 0x27E9),
    (0x27EB, 0x27EB),
    (0x2984, 0x2984),
    (0x2986, 0x2986),
    (0x2988, 0x2988),
    (0x298A, 0x298A),
    (0x298C, 0x298C),
    (0x298E, 0x298E),
    (0x2990, 0x2990),
    (0x2992, 0x2992),
    (0x2994, 0x2994),
    (0x2996, 0x2996),
    (0x2998, 0x2998),
    (0x29D9, 0x29D9),
    (0x29DB, 0x29DB),
    (0x29FD, 0x29FD),
    (0x3001, 0x3002),
    (0x3005, 0x3005),
    (0x3009, 0x3009),
    (0x300B, 0x300B),
    (0x300D, 0x300D),
    (0x300F, 0x300F),
    (0x3011, 0x3011),
    (0x3015, 0x3015),
    (0x3017, 0x3017),
    (0x3019, 0x3019),
    (0x301B, 0x301C),
    (0x301E, 0x301F),
    (0x303B, 0x303C),
    (0x309B, 0x309E),
    (0x30A0, 0x30A0),
    (0x30FB, 0x30FB),
    (0x30FD, 0x30FE),
    (0xFE36, 0xFE36),
    (0xFE38, 0xFE38),
    (0xFE3A, 0xFE3A),
    (0xFE3C, 0xFE3C),
    (0xFE3E, 0xFE3E),
    (0xFE40, 0xFE40),
    (0xFE42, 0xFE42),
    (0xFE44, 0xFE44),
    (0xFE48, 0xFE48),
    (0xFE50, 0xFE50),
    (0xFE52, 0xFE52),
    (0xFE54, 0xFE55),
    (0xFE5A, 0xFE5A),
    (0xFE5C, 0xFE5C),
    (0xFE5E, 0xFE5E),
    (0xFF09, 0xFF09),
    (0xFF0C, 0xFF0C),
    (0xFF0E, 0xFF0E),
    (0xFF1A, 0xFF1B),
    (0xFF3D, 0xFF3D),
    (0xFF5D, 0xFF5D),
    (0xFF60, 0xFF61),
    (0xFF63, 0xFF65),
    (0xFF9E, 0xFF9F),
];

/// Reports whether `character` is opening punctuation that pulls the next
/// character onto its line.
pub(crate) fn break_opening(character: char) -> bool {
    OPENING.contains(&(character as u32))
}

/// Reports whether `character` is closing punctuation that stays with the
/// character before it.
pub(crate) fn break_closing(character: char) -> bool {
    let code = character as u32;
    CLOSING
        .iter()
        .any(|&(start, end)| (start..=end).contains(&code))
}

/// Reports whether a character is an East Asian wide or fullwidth glyph.
pub(crate) fn wide(character: char) -> bool {
    let code = character as u32;
    !matches!(code, 0x1100..=0x11FF | 0x3130..=0x318F | 0xAC00..=0xD7AF)
        && matches!(
            code,
            0x2E80..=0xA4CF | 0xF900..=0xFAFF | 0xFE30..=0xFE4F | 0xFF00..=0xFFEF | 0x20000..=0x3FFFD
        )
}

/// Reports whether `character` is a non-starter that `line-break: normal`
/// relaxes for break-before, such as wave dash and double hyphen.
fn normal_relaxed(character: char) -> bool {
    matches!(character as u32, 0x301C | 0x30A0)
}

/// Reports whether `character` is a non-starter that only `line-break:
/// loose` allows breaking before: iteration marks, centered punctuation and
/// inseparable marks.
fn loose_relaxed(character: char) -> bool {
    matches!(
        character as u32,
        0x203C | 0x2047..=0x2049 | 0x3005 | 0x303B | 0x309B..=0x309E | 0x30FB | 0x30FD..=0x30FE
            | 0xFF01 | 0xFF1A..=0xFF1B | 0xFF65 | 0xFF9E..=0xFF9F
    )
}

/// Reports whether a break is allowed before `after` under `mode`.
fn break_before(after: char, mode: LineBreakMode) -> bool {
    if !break_closing(after) {
        return false;
    }
    if normal_relaxed(after) {
        return matches!(mode, LineBreakMode::Normal | LineBreakMode::Loose);
    }
    if loose_relaxed(after) {
        return matches!(mode, LineBreakMode::Loose);
    }
    false
}

/// Reports whether a line may break between two adjacent glyphs, following the
/// UAX14 rules for opening and closing punctuation, `line-break` modes and
/// East Asian wide glyphs.
pub(crate) fn breaks_between(before: char, after: char, mode: LineBreakMode) -> bool {
    if break_closing(after) {
        if !break_before(after, mode) {
            return false;
        }
        return wide(before) || break_closing(before) || break_opening(before);
    }
    if break_opening(before) {
        return false;
    }
    if break_opening(after) {
        return wide(before) || break_closing(before);
    }
    if break_closing(before) {
        return wide(after) || break_opening(after);
    }
    wide(before) && wide(after)
}

/// Reports whether a break is allowed after `before` before `after` as a
/// Japanese phrase boundary for `word-break: auto-phrase`.
pub(crate) fn phrase_break(before: char, after: char) -> bool {
    matches!(before, |'\u{306F}'| '\u{304C}'
        | '\u{3092}'
        | '\u{306B}'
        | '\u{3067}'
        | '\u{3068}'
        | '\u{3082}'
        | '\u{306E}'
        | '\u{3084}'
        | '\u{304B}'
        | '\u{306D}'
        | '\u{3088}'
        | '\u{3078}')
        && wide(after)
}

/// Reports whether a character is opening punctuation for `hanging-punctuation`.
pub(super) fn opens(character: char) -> bool {
    matches!(
        character,
        '(' | '['
            | '{'
            | '\u{2018}'
            | '\u{201C}'
            | '\u{00AB}'
            | '\u{2039}'
            | '\u{3008}'
            | '\u{300A}'
            | '\u{300C}'
            | '\u{300E}'
            | '\u{3010}'
            | '\u{3014}'
            | '\u{3016}'
            | '\u{3018}'
            | '\u{FF08}'
            | '\u{FF3B}'
            | '\u{FF5B}'
    )
}

/// Reports whether a character is closing punctuation for `hanging-punctuation`.
pub(super) fn closes(character: char) -> bool {
    matches!(
        character,
        ')' | ']'
            | '}'
            | '.'
            | ','
            | ':'
            | ';'
            | '!'
            | '?'
            | '"'
            | '\''
            | '\u{2019}'
            | '\u{201D}'
            | '\u{00BB}'
            | '\u{203A}'
            | '\u{3001}'
            | '\u{3002}'
            | '\u{3009}'
            | '\u{300B}'
            | '\u{300D}'
            | '\u{300F}'
            | '\u{3011}'
            | '\u{3015}'
            | '\u{3017}'
            | '\u{3019}'
            | '\u{FF09}'
            | '\u{FF3D}'
            | '\u{FF5D}'
    )
}

/// Hangs opening punctuation at the start of the first line into the margin.
pub(super) fn hang_first(line: &mut Line) {
    let Some(first) = line.placed.first() else {
        return;
    };
    if !first.character.is_some_and(opens) || first.style.left_border > 0.0 {
        return;
    }
    if line
        .placed
        .iter()
        .take_while(|placed| placed.character.is_none())
        .any(|placed| {
            !placed.glyph
                && placed.control.is_none()
                && placed.inline.is_none()
                && !placed.space
                && placed.width != 0.0
        })
    {
        return;
    }
    let width = first.width;
    for placed in &mut line.placed {
        placed.x -= width;
    }
    line.width = (line.width - width).max(0.0);
}

/// Hangs closing punctuation at the end of the last line into the margin.
pub(super) fn hang_last(line: &mut Line) {
    let Some(last) = line.placed.iter_mut().rev().find(|placed| placed.glyph) else {
        return;
    };
    if !last.character.is_some_and(closes) || last.style.right_border > 0.0 {
        return;
    }
    let index = line
        .placed
        .iter()
        .rposition(|placed| placed.character.is_some_and(closes));
    if let Some(index) = index {
        let blocked = line.placed[index + 1..].iter().any(|placed| {
            !placed.glyph
                && placed.control.is_none()
                && placed.inline.is_none()
                && !placed.space
                && placed.width != 0.0
        });
        if blocked {
            return;
        }
        let width = line.placed[index].width;
        line.width = (line.width - width).max(0.0);
    }
}
