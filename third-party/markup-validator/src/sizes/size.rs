use super::css::*;
use super::media::*;
use super::*;

/// Checks one source size after its comments are removed.
pub(super) fn check_size(
    unparsed: &str,
    extract: &str,
    is_first: bool,
    is_last: bool,
) -> Result<(), String> {
    let mut size_text = unparsed.trim_matches(is_whitespace).to_owned();
    if size_text.is_empty() {
        return err_empty(is_first, is_last, extract);
    }
    if size_text.ends_with(')') {
        return check_function(&size_text, extract, is_last);
    }
    let start = last_space_index(&size_text);
    let size: String = size_text[start..].to_owned();
    if size.parse::<f32>().is_ok_and(|value| value == 0.0) {
        return Ok(());
    }
    let units = get_units(&size);
    let num: String = size
        .chars()
        .take(size.chars().count() - units.chars().count())
        .collect();
    let mut size_is_less_than_zero = false;
    if let Err(message) = check_css_number_token(&num) {
        return err_from_other(&format!("Bad CSS number token: {message}"), extract);
    }
    if num.parse::<f64>().is_ok_and(|value| value < 0.0) {
        size_is_less_than_zero = true;
    }
    if size_is_less_than_zero {
        return Err(format!(
            "Expected positive size value but found {} at {}.",
            code(&size),
            clip(extract)
        ));
    }
    if !LENGTH_UNITS.contains(&units.as_str()) {
        return err_not_units(&units, extract);
    }
    size_text.truncate(start);
    let rest = size_text.trim_end_matches(is_whitespace);
    if rest.is_empty() {
        if !is_last {
            return Err(format!(
                "Expected media condition before “” at {}.",
                clip(extract)
            ));
        }
        return Ok(());
    }
    if !check_media_condition(rest) {
        return err_from_other("Bad media condition: Parse Error.", extract);
    }
    Ok(())
}

/// Checks a source size written as a CSS function call.
pub(super) fn check_function(text: &str, extract: &str, is_last: bool) -> Result<(), String> {
    let chars: Vec<char> = text.chars().collect();
    let mut position = chars.len() as isize - 1;
    let mut open = 1;
    while open > 0 {
        if position == 0 {
            return Err(format!("Mismatched parentheses in {}.", clip(extract)));
        }
        position -= 1;
        let c = chars[position as usize];
        if c == '(' {
            open -= 1;
        } else if c == ')' {
            open += 1;
        }
    }
    let first_paren = position as usize;
    let before: String = chars[..first_paren].iter().collect();
    let name = function_name_from_tail(&before);
    let name_start = before.chars().count() - name.chars().count();
    if name.is_empty() {
        return err_not_function_name("", extract);
    }
    if !is_last && name_start == 0 {
        return Err(format!(
            "Expected media condition before “” at {}.",
            clip(extract)
        ));
    }
    if name_start != 0 {
        let previous = before.chars().nth(name_start - 1).unwrap_or(' ');
        if !is_whitespace(previous) {
            return Err(format!(
                "There must be a whitespace between media query and a function at {}.",
                clip(extract)
            ));
        }
    }
    if !FUNCTION_NAMES.contains(&name.to_ascii_lowercase().as_str()) {
        return err_not_function_name(&name, extract);
    }
    Ok(())
}

/// Returns the function name at the end of a slice.
pub(super) fn function_name_from_tail(text: &str) -> String {
    let chars: Vec<char> = text.chars().collect();
    for index in (0..chars.len()).rev() {
        let c = chars[index];
        if is_whitespace(c) || c == ')' {
            return chars[index + 1..].iter().collect();
        }
    }
    text.to_owned()
}

/// Reports a CSS comment that sits in a bad place.
pub(super) fn check_invalid_comments(chunk: &str, extract: &str) -> Result<(), String> {
    if chunk.contains("+/") {
        return Err(format!(
            "Expected number but found {} at {}.",
            code("+/"),
            clip(extract)
        ));
    }
    if chunk.contains("-/") {
        return Err(format!(
            "Expected number but found {} at {}.",
            code("-/"),
            clip(extract)
        ));
    }
    for unit in LENGTH_UNITS {
        let needle = format!("/{unit}");
        if chunk.contains(&needle) {
            return Err(format!(
                "Expected units (one of {VALID_UNITS}) but found {} at {}.",
                code(&needle),
                clip(extract)
            ));
        }
    }
    Ok(())
}

/// Removes CSS comments from one source size.
pub(super) fn remove_comments(text: &str, extract: &str) -> Result<String, String> {
    if !text.contains("/*") {
        return Ok(text.to_owned());
    }
    let chars: Vec<char> = text.chars().collect();
    let mut result = String::new();
    let mut state = CommentState::InSize;
    for &c in &chars {
        match state {
            CommentState::InSize => {
                if c == '/' {
                    result.push('/');
                    state = CommentState::AfterSlash;
                } else {
                    result.push(c);
                }
            }
            CommentState::AfterSlash => {
                if c == '*' {
                    result.pop();
                    state = CommentState::InComment;
                } else {
                    result.push(c);
                }
            }
            CommentState::InComment => {
                if c == '*' {
                    state = CommentState::InCommentAfterAsterisk;
                }
            }
            CommentState::InCommentAfterAsterisk => {
                if c == '/' {
                    state = CommentState::InSize;
                }
            }
        }
    }
    if state == CommentState::InComment || state == CommentState::InCommentAfterAsterisk {
        let trimmed = text.trim_matches(is_whitespace);
        return Err(format!(
            "Unclosed comment in {} at {}.",
            code(trimmed),
            clip(extract)
        ));
    }
    Ok(result)
}

/// Returns the index after the last whitespace character, or zero.
pub(super) fn last_space_index(text: &str) -> usize {
    let chars: Vec<char> = text.chars().collect();
    for index in (0..chars.len()).rev() {
        if is_whitespace(chars[index]) {
            return index + 1;
        }
    }
    0
}

/// Returns the unit suffix of a size value.
pub(super) fn get_units(value: &str) -> String {
    let chars: Vec<char> = value.chars().collect();
    for index in (0..chars.len()).rev() {
        if chars[index].is_ascii_digit() {
            return chars[index + 1..].iter().collect();
        }
    }
    String::new()
}
