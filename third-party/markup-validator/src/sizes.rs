//! The `sizes` microsyntax of `img`, `source` and `link`.
//!
//! This is a port of `SourceSizeList` of the reference checker, with the
//! length units and the media condition checks that the pinned WPT messages
//! describe.
mod css;
mod media;
mod size;

use self::size::*;

const CLIP_LIMIT: usize = 25;

/// The length units accepted by the reference checker at the pin.
const LENGTH_UNITS: &[&str] = &[
    "em", "ex", "ch", "rem", "vw", "vh", "vmin", "vmax", "cm", "mm", "q", "in", "pc", "pt", "px",
];

/// The CSS function names accepted in a source size value.
const FUNCTION_NAMES: &[&str] = &[
    "calc", "min", "max", "clamp", "sin", "cos", "tan", "asin", "acos", "atan", "atan2", "pow",
    "sqrt", "hypot", "log", "exp", "abs", "sign",
];

/// The text that lists the valid length units.
const VALID_UNITS: &str =
    "“em”, “ex”, “ch”, “rem”, “vw”, “vh”, “vmin”, “vmax”, “cm”, “mm”, “q”, “in”, “pc”, “pt”, “px”";

/// The states of the CSS comment remover.
#[derive(Clone, Copy, PartialEq, Eq)]
enum CommentState {
    InSize,
    AfterSlash,
    InComment,
    InCommentAfterAsterisk,
}

/// Checks one `sizes` value. Returns the text after `Bad source size list: `.
pub(crate) fn check_sizes(value: &str) -> Option<String> {
    if value.is_empty() {
        return Some("Must not be empty.".to_owned());
    }
    let chars: Vec<char> = value.chars().collect();
    let mut offset = 0usize;
    let mut is_first = true;
    let mut unparsed = String::new();
    let mut extract = String::new();
    let mut paren_depth = 0i32;
    for (index, &c) in chars.iter().enumerate() {
        extract.push(c);
        if c == '(' {
            paren_depth += 1;
        } else if c == ')' {
            paren_depth -= 1;
        } else if c == ',' && paren_depth == 0 {
            let chunk: String = chars[offset..index].iter().collect();
            if let Err(message) = check_invalid_comments(&chunk, &extract) {
                return Some(message);
            }
            unparsed.push_str(&chunk);
            unparsed = match remove_comments(&unparsed, &extract) {
                Ok(cleaned) => cleaned,
                Err(message) => return Some(message),
            };
            if let Err(message) = check_size(&unparsed, &extract, is_first, false) {
                return Some(message);
            }
            is_first = false;
            unparsed.clear();
            offset = index + 1;
        }
    }
    let chunk: String = chars[offset..].iter().collect();
    if let Err(message) = check_invalid_comments(&chunk, &extract) {
        return Some(message);
    }
    unparsed.push_str(&chunk);
    unparsed = match remove_comments(&unparsed, &extract) {
        Ok(cleaned) => cleaned,
        Err(message) => return Some(message),
    };
    check_size(&unparsed, &extract, is_first, true).err()
}
