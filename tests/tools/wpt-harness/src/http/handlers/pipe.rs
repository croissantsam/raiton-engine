//! The `?pipe=` query parser of the static file handler.

/// Splits a `?pipe=` value into its function calls and arguments, as the WPT
/// `PipeTokenizer` does: `|` separates calls, `,` separates arguments inside
/// the parentheses, and a backslash escapes the next character.
pub(super) fn parse_pipe(text: &str) -> Vec<(String, Vec<String>)> {
    let characters: Vec<char> = text.chars().collect();
    let mut functions = Vec::new();
    let mut index = 0;
    while index < characters.len() {
        while index < characters.len() && characters[index] == '|' {
            index += 1;
        }
        if index >= characters.len() {
            break;
        }
        let start = index;
        while index < characters.len() && characters[index] != '(' && characters[index] != '|' {
            index += 1;
        }
        let name: String = characters[start..index].iter().collect();
        let name = name.trim().to_owned();
        if index < characters.len() && characters[index] == '(' {
            index += 1;
            let mut arguments = Vec::new();
            let mut current = String::new();
            while index < characters.len() {
                match characters[index] {
                    '\\' => {
                        index += 1;
                        if let Some(escaped) = characters.get(index) {
                            current.push(match escaped {
                                'n' => '\n',
                                'r' => '\r',
                                't' => '\t',
                                other => *other,
                            });
                            index += 1;
                        }
                    }
                    ',' => {
                        arguments.push(std::mem::take(&mut current));
                        index += 1;
                    }
                    ')' => {
                        arguments.push(std::mem::take(&mut current));
                        index += 1;
                        break;
                    }
                    character => {
                        current.push(character);
                        index += 1;
                    }
                }
            }
            if !name.is_empty() {
                functions.push((name, arguments));
            }
        } else {
            if !name.is_empty() {
                functions.push((name, Vec::new()));
            }
            if index < characters.len() && characters[index] == '|' {
                index += 1;
            }
        }
    }
    functions
}

/// Returns the delay in milliseconds of a `trickle(...)` pipe, when it has
/// one. `trickle(d1)` names one second and `trickle(100:d2)` names 100 ms.
pub(super) fn trickle_millis(pipe: &str) -> Option<u64> {
    for part in pipe.split('|') {
        let Some(argument) = part
            .trim()
            .strip_prefix("trickle(")
            .and_then(|rest| rest.strip_suffix(')'))
        else {
            continue;
        };
        let first = argument.split(':').next().unwrap_or("").trim();
        if let Some(digits) = first.strip_prefix('d') {
            if let Ok(seconds) = digits.parse::<f64>() {
                if seconds.is_finite() && seconds >= 0.0 {
                    return Some((seconds * 1000.0).round() as u64);
                }
            }
        } else if let Ok(millis) = first.parse::<u64>() {
            return Some(millis);
        }
    }
    None
}
