//! Orders the items of one line from left to right with the bidi algorithm.
//!
//! The Unicode bidirectional algorithm runs over a text built from the items
//! of the line. Each inline element whose `unicode-bidi` opens an explicit
//! scope adds the matching embedding or isolate control characters around its
//! items, so the crate sees the same isolating run sequences as the engine.
//! Levels come back per character; the line is then reordered from the highest
//! level down. A mirrored character of an odd level paints its mirror glyph.

use super::lines::Placed;
use super::style::{BidiKind, TextStyle, is_rtl_character};
use unicode_bidi::{BidiInfo, Level};
use unicode_bidi_mirroring::get_mirrored;

/// One open explicit scope of the line.
struct Frame {
    /// Direction of the element that opened the scope.
    rtl: bool,
    /// Kind of explicit scope.
    kind: BidiKind,
}

impl Frame {
    /// Reports whether the frame holds the scope of `style`.
    fn matches(&self, style: TextStyle) -> bool {
        if self.kind == BidiKind::Plaintext || style.bidi == BidiKind::Plaintext {
            return self.kind == style.bidi;
        }
        self.rtl == style.rtl && self.kind == style.bidi
    }
}

/// Returns the control characters that open a scope, and those that close it.
fn controls(frame: &Frame) -> (&'static str, &'static str) {
    match frame.kind {
        BidiKind::Embed => {
            if frame.rtl {
                ("\u{202B}", "\u{202C}")
            } else {
                ("\u{202A}", "\u{202C}")
            }
        }
        BidiKind::Override => {
            if frame.rtl {
                ("\u{202E}", "\u{202C}")
            } else {
                ("\u{202D}", "\u{202C}")
            }
        }
        BidiKind::Isolate => {
            if frame.rtl {
                ("\u{2067}", "\u{2069}")
            } else {
                ("\u{2066}", "\u{2069}")
            }
        }
        BidiKind::IsolateOverride => {
            if frame.rtl {
                ("\u{2067}\u{202E}", "\u{202C}\u{2069}")
            } else {
                ("\u{2066}\u{202D}", "\u{202C}\u{2069}")
            }
        }
        BidiKind::Plaintext => ("\u{2068}", "\u{2069}"),
        BidiKind::Normal => ("", ""),
    }
}

/// Reports whether a placed item is an inline edge (margin, border or
/// padding). Edges stay outside the bidi text and attach to the content next
/// to them, so physical margins keep their side whatever the element direction.
fn is_edge(placed: &Placed) -> bool {
    placed.character.is_none()
        && !placed.space
        && !placed.glue
        && placed.control.is_none()
        && placed.inline.is_none()
}

/// The character a placed item contributes to the bidi text.
fn item_character(placed: &Placed) -> char {
    if let Some(character) = placed.character {
        return character;
    }
    if placed.space || placed.glue {
        ' '
    } else {
        // An inline box or control is an object character, neutral to bidi.
        '\u{FFFC}'
    }
}

/// Returns the direction of the first strong character of one line.
///
/// `Some(true)` means right to left, `Some(false)` left to right, and `None`
/// means the line holds no strong character.
pub(super) fn line_direction(placed: &[Placed]) -> Option<bool> {
    for item in placed {
        let Some(character) = item.character else {
            continue;
        };
        if is_rtl_character(character) || character == '\u{200F}' {
            return Some(true);
        }
        if character == '\u{200E}' || character.is_alphabetic() {
            return Some(false);
        }
    }
    None
}

/// The reordered indices and the level of every item of one line.
///
/// `rtl` is the paragraph direction; `plaintext` lets the first strong
/// character of the line decide it instead. `base_kind` and `base_rtl` are the
/// explicit scope of the block, which stays open for the whole line.
pub(super) fn visual_order(
    placed: &[Placed],
    rtl: bool,
    plaintext: bool,
    base_kind: BidiKind,
    base_rtl: bool,
) -> Vec<(usize, bool)> {
    if placed.is_empty() {
        return Vec::new();
    }
    let mut text = String::new();
    let mut bytes = Vec::new();
    let mut content: Vec<usize> = Vec::new();
    let mut edges: Vec<Vec<usize>> = vec![Vec::new()];
    let mut stack: Vec<Frame> = Vec::new();
    let has_base = !matches!(base_kind, BidiKind::Normal);
    if has_base {
        let frame = Frame {
            rtl: base_rtl,
            kind: base_kind,
        };
        let (opening, _) = controls(&frame);
        text.push_str(opening);
        stack.push(frame);
    }
    let floor = usize::from(has_base);
    for (index, item) in placed.iter().enumerate() {
        if is_edge(item) {
            if let Some(last) = edges.last_mut() {
                last.push(index);
            }
            continue;
        }
        let style = item.style;
        let kind = style.bidi;
        if matches!(kind, BidiKind::Normal) {
            while stack.len() > floor {
                if let Some(frame) = stack.pop() {
                    let (_, closing) = controls(&frame);
                    text.push_str(closing);
                }
            }
        } else {
            let frame = Frame {
                rtl: style.rtl,
                kind,
            };
            if stack.last().is_none_or(|top| !top.matches(style)) {
                if let Some(position) = stack.iter().rposition(|open| open.matches(style)) {
                    while stack.len() > position + 1 {
                        if let Some(closed) = stack.pop() {
                            let (_, closing) = controls(&closed);
                            text.push_str(closing);
                        }
                    }
                } else {
                    let (opening, _) = controls(&frame);
                    text.push_str(opening);
                    stack.push(frame);
                }
            }
        }
        bytes.push(text.len());
        content.push(index);
        text.push(item_character(item));
        edges.push(Vec::new());
    }
    while let Some(frame) = stack.pop() {
        let (_, closing) = controls(&frame);
        text.push_str(closing);
    }
    if content.is_empty() {
        let mut out = Vec::new();
        for &edge in edges.first().into_iter().flatten() {
            out.push((edge, false));
        }
        return out;
    }
    let default = if plaintext {
        None
    } else if rtl {
        Some(Level::rtl())
    } else {
        Some(Level::ltr())
    };
    let info = BidiInfo::new(&text, default);
    let levels: Vec<Level> = bytes
        .iter()
        .map(|index| info.levels.get(*index).copied().unwrap_or(Level::ltr()))
        .collect();
    let order = BidiInfo::reorder_visual(&levels);
    let mut out = Vec::with_capacity(placed.len());
    // Edges attached to the logical start of an RTL-level run must stay on
    // the physical left of that run. `order` lists the run's characters
    // right-to-left, so those edges move to the run start in visual order.
    let mut leading: Vec<Option<usize>> = vec![None; order.len()];
    let mut visual = 0;
    while visual < order.len() {
        let Some(&position) = order.get(visual) else {
            break;
        };
        let Some(level) = levels.get(position).copied() else {
            visual += 1;
            continue;
        };
        if !level.is_rtl() {
            visual += 1;
            continue;
        }
        let mut end = visual + 1;
        while let Some(&next) = order.get(end) {
            if levels.get(next).copied() != Some(level) {
                break;
            }
            end += 1;
        }
        if let Some(first) = order[visual..end].iter().copied().min()
            && edges.get(first).is_some_and(|group| !group.is_empty())
        {
            leading[visual] = Some(first);
        }
        visual = end;
    }
    for (visual, position) in order.iter().enumerate() {
        let level_rtl = levels.get(*position).is_some_and(|level| level.is_rtl());
        if let Some(first) = leading[visual] {
            for &edge in &edges[first] {
                out.push((edge, true));
            }
        }
        let moved = leading.iter().flatten().any(|first| *first == *position);
        if !moved && let Some(group) = edges.get(*position) {
            for &edge in group {
                out.push((edge, level_rtl));
            }
        }
        if let Some(&item) = content.get(*position) {
            out.push((item, level_rtl));
        }
    }
    if let Some(group) = edges.get(content.len()) {
        for &edge in group {
            out.push((edge, false));
        }
    }
    out
}

/// Returns the character of the first strong direction of a token stream.
///
/// `Some(true)` means right to left, `Some(false)` left to right, and `None`
/// means the stream holds no strong character.
pub(super) fn first_strong(tokens: &[super::collect::Token]) -> Option<bool> {
    for token in tokens {
        match token {
            super::collect::Token::Word(word) => {
                for (character, _) in word {
                    if is_rtl_character(*character)
                        || *character == '\u{200F}'
                        || *character == '\u{061C}'
                    {
                        return Some(true);
                    }
                    if *character == '\u{200E}' {
                        return Some(false);
                    }
                    if character.is_alphabetic() {
                        return Some(false);
                    }
                }
            }
            super::collect::Token::BidiControl { character, .. } => {
                if is_rtl_character(*character) || *character == '\u{200F}' {
                    return Some(true);
                }
                if *character == '\u{200E}' {
                    return Some(false);
                }
            }
            super::collect::Token::Avoid(inner) => {
                if let Some(direction) = first_strong(inner) {
                    return Some(direction);
                }
            }
            _ => {}
        }
    }
    None
}

/// Returns the glyph of `character` for the visual direction `rtl`.
pub(super) fn mirror(character: char, rtl: bool) -> char {
    if rtl {
        get_mirrored(character).unwrap_or(character)
    } else {
        character
    }
}
