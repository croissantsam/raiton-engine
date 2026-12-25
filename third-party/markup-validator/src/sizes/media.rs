use super::css::*;

/// Checks a media condition in a `sizes` attribute.
pub(super) fn check_media_condition(text: &str) -> bool {
    let chars: Vec<char> = text.chars().collect();
    let mut index = 0;
    parse_condition(&chars, &mut index) && chars[index..].iter().all(|c| is_whitespace(*c))
}

/// Parses a media condition with its `and`/`or` chain.
pub(super) fn parse_condition(chars: &[char], index: &mut usize) -> bool {
    skip_spaces(chars, index);
    if starts_with_word(chars, *index, "not") {
        *index += 3;
        skip_spaces(chars, index);
        if !parse_in_parens(chars, index) {
            return false;
        }
    } else if !parse_in_parens(chars, index) {
        return false;
    }
    loop {
        let save = *index;
        skip_spaces(chars, index);
        let Some(word) = take_word(chars, index) else {
            *index = save;
            break;
        };
        if word != "and" && word != "or" {
            *index = save;
            break;
        }
        skip_spaces(chars, index);
        let inner_ok = if starts_with_word(chars, *index, "not") {
            *index += 3;
            skip_spaces(chars, index);
            parse_in_parens(chars, index)
        } else {
            parse_in_parens(chars, index)
        };
        if !inner_ok {
            return false;
        }
    }
    true
}

/// Parses one parenthesized media condition.
pub(super) fn parse_in_parens(chars: &[char], index: &mut usize) -> bool {
    if chars.get(*index) != Some(&'(') {
        return false;
    }
    let start = *index + 1;
    let mut depth = 1i32;
    let mut end = start;
    while end < chars.len() {
        match chars[end] {
            '(' => depth += 1,
            ')' => {
                depth -= 1;
                if depth == 0 {
                    break;
                }
            }
            _ => {}
        }
        end += 1;
    }
    if depth != 0 {
        return false;
    }
    let content: Vec<char> = chars[start..end].to_vec();
    let mut inner = 0;
    skip_spaces(&content, &mut inner);
    let is_condition = starts_with_word(&content, inner, "not")
        || content.get(inner) == Some(&'(')
        || has_feature(&content[inner..]);
    if !is_condition {
        return false;
    }
    if starts_with_word(&content, inner, "not") || content.get(inner) == Some(&'(') {
        if !parse_condition(&content, &mut inner) {
            return false;
        }
        skip_spaces(&content, &mut inner);
        if inner != content.len() {
            return false;
        }
    } else if !has_feature(&content[inner..]) {
        return false;
    }
    *index = end + 1;
    true
}

/// Returns true when a slice holds a `feature: value` pair.
pub(super) fn has_feature(content: &[char]) -> bool {
    let mut index = 0;
    skip_spaces(content, &mut index);
    if !content
        .get(index)
        .is_some_and(|c| c.is_ascii_alphabetic() || *c == '-')
    {
        return false;
    }
    while content
        .get(index)
        .is_some_and(|c| c.is_ascii_alphanumeric() || *c == '-' || *c == '_')
    {
        index += 1;
    }
    if content.get(index) != Some(&':') {
        return false;
    }
    let value = &content[index + 1..];
    let value: String = value.iter().collect();
    let trimmed = value.trim_matches(is_whitespace);
    if trimmed.is_empty() {
        return false;
    }
    let mut depth = 0i32;
    for c in trimmed.chars() {
        match c {
            '(' => depth += 1,
            ')' => {
                depth -= 1;
                if depth < 0 {
                    return false;
                }
            }
            '}' | '{' | ';' => return false,
            _ => {}
        }
    }
    depth == 0
}

/// Skips whitespace at an index.
pub(super) fn skip_spaces(chars: &[char], index: &mut usize) {
    while chars.get(*index).is_some_and(|c| is_whitespace(*c)) {
        *index += 1;
    }
}

/// Reads a lowercase word token, or leaves the index untouched.
pub(super) fn take_word(chars: &[char], index: &mut usize) -> Option<String> {
    let start = *index;
    while chars
        .get(*index)
        .is_some_and(|c| c.is_ascii_alphabetic() || *c == '-')
    {
        *index += 1;
    }
    if *index == start {
        return None;
    }
    let word: String = chars[start..*index]
        .iter()
        .collect::<String>()
        .to_ascii_lowercase();
    Some(word)
}

/// Returns true when a word starts at an index.
pub(super) fn starts_with_word(chars: &[char], index: usize, word: &str) -> bool {
    let word_chars: Vec<char> = word.chars().collect();
    if index + word_chars.len() > chars.len() {
        return false;
    }
    if chars[index..index + word_chars.len()] != word_chars[..] {
        return false;
    }
    let after = chars.get(index + word_chars.len());
    !after.is_some_and(|c| c.is_ascii_alphanumeric() || *c == '-')
}
