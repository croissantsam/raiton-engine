//! Splitting helpers shared by the color and gradient readers.

/// Splits one whitespace separated word from the front of the text.
pub(super) fn split_word(text: &str) -> Option<(&str, &str)> {
    let text = text.trim_start();
    if text.is_empty() {
        return None;
    }
    let split = text.find(char::is_whitespace).unwrap_or(text.len());
    Some((text.get(..split)?, text.get(split..)?))
}

/// Returns the image of an `image-set()` argument, without its resolution or
/// its type: `linear-gradient(a, b) 2x` gives `linear-gradient(a, b)`.
pub(super) fn image_part(text: &str) -> Option<&str> {
    let text = text.trim();
    let mut depth = 0_usize;
    for (index, character) in text.char_indices() {
        match character {
            '(' => depth += 1,
            ')' => {
                depth = depth.saturating_sub(1);
                if depth == 0 {
                    return text.get(..index + 1);
                }
            }
            _ => {}
        }
    }
    None
}

/// Splits a value list on whitespace that is outside parentheses.
///
/// A math function such as `calc(45deg + 12.5%)` stays one token, so a stop
/// position list and a radial prelude keep their functions whole.
pub(super) fn split_values(text: &str) -> Vec<&str> {
    let mut values = Vec::new();
    let mut depth = 0_usize;
    let mut start = None;
    for (index, character) in text.char_indices() {
        match character {
            '(' => depth += 1,
            ')' => depth = depth.saturating_sub(1),
            c if c.is_whitespace() && depth == 0 => {
                if let Some(begin) = start.take() {
                    if let Some(value) = text.get(begin..index) {
                        values.push(value);
                    }
                }
                continue;
            }
            _ => {}
        }
        start.get_or_insert(index);
    }
    if let Some(begin) = start
        && let Some(value) = text.get(begin..)
    {
        values.push(value);
    }
    values
}

/// Splits a prelude at one keyword, when the keyword starts a later word.
pub(super) fn split_once_keyword<'a>(text: &'a str, keyword: &str) -> Option<(&'a str, &'a str)> {
    let lower = text.to_ascii_lowercase();
    let bytes = lower.as_bytes();
    let needle = keyword.as_bytes();
    if needle.is_empty() || bytes.len() < needle.len() {
        return None;
    }
    let mut index = 0;
    while index + needle.len() <= bytes.len() {
        let window = bytes.get(index..index + needle.len())?;
        let boundary_before =
            index == 0 || bytes.get(index - 1).is_some_and(u8::is_ascii_whitespace);
        let boundary_after = bytes
            .get(index + needle.len())
            .is_none_or(u8::is_ascii_whitespace);
        if window == needle && boundary_before && boundary_after {
            let shape = text.get(..index)?.trim();
            let position = text.get(index + needle.len()..)?.trim();
            return Some((shape, position));
        }
        index += 1;
    }
    None
}

/// Splits an argument list on the commas that are not inside parentheses.
pub(super) fn top_level_parts(text: &str) -> Vec<&str> {
    let mut parts = Vec::new();
    let mut depth = 0_usize;
    let mut start = 0_usize;
    for (index, character) in text.char_indices() {
        match character {
            '(' => depth += 1,
            ')' => depth = depth.saturating_sub(1),
            ',' if depth == 0 => {
                if let Some(part) = text.get(start..index) {
                    parts.push(part.trim());
                }
                start = index + 1;
            }
            _ => {}
        }
    }
    if let Some(part) = text.get(start..) {
        parts.push(part.trim());
    }
    parts
}

/// Splits `name(args)` into the name and the argument list.
pub(super) fn function_call(text: &str) -> Option<(&str, &str)> {
    let text = text.trim();
    let open = text.find('(')?;
    let name = text.get(..open)?.trim();
    let args = text.get(open + 1..)?.strip_suffix(')')?;
    Some((name, args))
}
