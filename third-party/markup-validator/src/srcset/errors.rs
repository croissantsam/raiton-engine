use super::*;

/// Builds the empty candidate error.
pub(super) fn err_empty(extract: &str) -> Result<(), String> {
    Err(format!(
        "Empty image-candidate string at {}.",
        clip(extract)
    ))
}

/// Builds an error whose message comes from another datatype.
pub(super) fn err_from_other(message: &str, extract: &str) -> Result<(), String> {
    let stripped = message.strip_suffix('.').unwrap_or(message);
    Err(format!("{stripped} at {}.", clip(extract)))
}

/// Builds the number greater than zero error.
pub(super) fn err_not_gt_zero(num: &str, extract: &str) -> Result<(), String> {
    Err(format!(
        "Expected number greater than zero but found {} at {}.",
        code(num),
        clip(extract)
    ))
}

/// Builds the duplicate width error.
pub(super) fn err_same_width(url1: &str, url2: &str) -> Result<(), String> {
    Err(format!(
        "Width for image {} is identical to width for image {}.",
        elide(url1),
        elide(url2)
    ))
}

/// Builds the duplicate density error.
pub(super) fn err_same_density(url1: &str, url2: &str) -> Result<(), String> {
    Err(format!(
        "Density for image {} is identical to density for image {}.",
        elide(url1),
        elide(url2)
    ))
}

/// Builds the missing width error.
pub(super) fn err_no_width(url1: &str, url2: Option<&str>) -> Result<(), String> {
    let mut message = format!("No width specified for image {}.", elide(url1));
    if let Some(url2) = url2 {
        message.push_str(&format!(
            " (Because one or more image candidate strings specify a width (e.g., the string for image {})",
            elide(url2)
        ));
    } else {
        message.push_str(" (When the “sizes” attribute is present");
    }
    message.push_str(", all image candidate strings must specify a width.)");
    Err(message)
}

/// Checks a positive floating point number with exponent.
pub(super) fn check_positive_float(value: &str) -> Result<(), String> {
    let chars: Vec<char> = value.chars().collect();
    let mut state = FloatState::AtStart;
    let mut zero = true;
    for (index, &c) in chars.iter().enumerate() {
        match state {
            FloatState::AtStart => {
                if c == '-' {
                    return Err(format_pos_error(
                        index,
                        "A positive floating point number cannot start with the minus sign.",
                    ));
                } else if c == '.' {
                    state = FloatState::DotSeen;
                } else if c.is_ascii_digit() {
                    if c != '0' {
                        zero = false;
                    }
                    state = FloatState::IntegerDigits;
                } else {
                    return Err(format_pos_error_ch(index, "Expected a digit but saw ", c));
                }
            }
            FloatState::ExponentSignSeen => {
                if c.is_ascii_digit() {
                    state = if state == FloatState::ExponentSignSeen {
                        FloatState::ExponentDigits
                    } else {
                        FloatState::IntegerDigits
                    };
                } else {
                    return Err(format_pos_error_ch(index, "Expected a digit but saw ", c));
                }
            }
            FloatState::IntegerDigits => {
                if c == '.' {
                    state = FloatState::DotSeen;
                } else if c == 'e' || c == 'E' {
                    state = FloatState::ESeen;
                } else if c.is_ascii_digit() {
                    if c != '0' {
                        zero = false;
                    }
                } else {
                    return Err(format_pos_error_ch(
                        index,
                        "Expected a decimal point, “e”, “E” or a digit but saw ",
                        c,
                    ));
                }
            }
            FloatState::DotSeen => {
                if c.is_ascii_digit() {
                    if c != '0' {
                        zero = false;
                    }
                    state = FloatState::DecimalDigits;
                } else {
                    return Err(format_pos_error_ch(
                        index,
                        "Expected a digit after the decimal point but saw ",
                        c,
                    ));
                }
            }
            FloatState::DecimalDigits => {
                if c.is_ascii_digit() {
                    if c != '0' {
                        zero = false;
                    }
                } else if c == 'e' || c == 'E' {
                    state = FloatState::ESeen;
                } else {
                    return Err(format_pos_error_ch(
                        index,
                        "Expected “e”, “E” or a digit but saw ",
                        c,
                    ));
                }
            }
            FloatState::ESeen => {
                if c == '-' || c == '+' {
                    state = FloatState::ExponentSignSeen;
                } else if c.is_ascii_digit() {
                    state = FloatState::ExponentDigits;
                } else {
                    return Err(format_pos_error_ch(
                        index,
                        "Expected a minus sign, a plus sign or a digit but saw ",
                        c,
                    ));
                }
            }
            FloatState::ExponentDigits => {
                if !c.is_ascii_digit() {
                    return Err(format_pos_error_ch(index, "Expected a digit but saw ", c));
                }
            }
        }
    }
    match state {
        FloatState::IntegerDigits | FloatState::DecimalDigits | FloatState::ExponentDigits => {
            if zero {
                return Err("Zero is not a valid positive floating point number.".to_owned());
            }
            Ok(())
        }
        FloatState::AtStart => {
            Err("The empty string is not a valid positive floating point number.".to_owned())
        }
        FloatState::DotSeen => {
            Err("A positive floating point number must not end with the decimal point.".to_owned())
        }
        FloatState::ESeen => {
            Err("A positive floating point number must not end with the exponent “e”.".to_owned())
        }
        FloatState::ExponentSignSeen => Err(
            "A positive floating point number must not end with only a sign in the exponent."
                .to_owned(),
        ),
    }
}

/// The states of the positive floating point number parser.
#[derive(Clone, Copy, PartialEq, Eq)]
pub(super) enum FloatState {
    AtStart,
    IntegerDigits,
    DotSeen,
    DecimalDigits,
    ESeen,
    ExponentSignSeen,
    ExponentDigits,
}

/// Formats an error with a character without a position prefix.
pub(super) fn format_pos_error(index: usize, message: &str) -> String {
    let _ = index;
    message.to_owned()
}

/// Formats an error with a quoted bad character.
pub(super) fn format_pos_error_ch(index: usize, head: &str, c: char) -> String {
    let _ = index;
    format!("{head}“{c}” instead.")
}

/// Returns true for an HTML whitespace character.
pub(super) fn is_whitespace(c: char) -> bool {
    matches!(c, ' ' | '\t' | '\x0C' | '\n' | '\r')
}

/// Wraps a string in curly quotes.
pub(super) fn code(text: &str) -> String {
    format!("“{text}”")
}

/// Clips the end of a value to the clip limit.
pub(super) fn clip(text: &str) -> String {
    let chars: Vec<char> = text.chars().collect();
    if chars.len() > CLIP_LIMIT {
        let start = chars.len() - CLIP_LIMIT;
        let tail: String = chars[start..].iter().collect();
        code(&format!("…{tail}"))
    } else {
        code(text)
    }
}

/// Elides the middle of a URL when it is long.
pub(super) fn elide(text: &str) -> String {
    let chars: Vec<char> = text.chars().collect();
    if chars.len() < ELIDE_LIMIT {
        return code(text);
    }
    let half = ELIDE_LIMIT / 2;
    let head: String = chars[..half].iter().collect();
    let tail: String = chars[chars.len() - half..].iter().collect();
    code(&format!("{head}…{tail}"))
}
