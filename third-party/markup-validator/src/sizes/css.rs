use super::*;

/// Checks a CSS number token.
pub(super) fn check_css_number_token(value: &str) -> Result<(), String> {
    if value.is_empty() {
        return Err("The empty string is not a valid CSS number token.".to_owned());
    }
    let chars: Vec<char> = value.chars().collect();
    let mut state = CssState::AtStart;
    for &c in &chars {
        match state {
            CssState::AtStart => {
                if c == '-' {
                    state = CssState::MinusSeen;
                } else if c == '+' {
                    state = CssState::PlusSeen;
                } else if c == '.' {
                    state = CssState::DotSeen;
                } else if c.is_ascii_digit() {
                    state = CssState::IntegerDigits;
                } else {
                    return Err(saw("Expected a minus sign or a digit but saw ", c));
                }
            }
            CssState::MinusSeen | CssState::PlusSeen => {
                if c.is_ascii_digit() {
                    state = CssState::IntegerDigits;
                } else {
                    return Err(saw("Expected a digit but saw ", c));
                }
            }
            CssState::IntegerDigits => {
                if c == '.' {
                    state = CssState::DotSeen;
                } else if c == 'e' || c == 'E' {
                    state = CssState::ESeen;
                } else if !c.is_ascii_digit() {
                    return Err(saw(
                        "Expected a decimal point, “e”, “E” or a digit but saw ",
                        c,
                    ));
                }
            }
            CssState::DotSeen => {
                if c.is_ascii_digit() {
                    state = CssState::DecimalDigits;
                } else {
                    return Err(saw("Expected a digit after the decimal point but saw ", c));
                }
            }
            CssState::DecimalDigits => {
                if c.is_ascii_digit() {
                } else if c == 'e' || c == 'E' {
                    state = CssState::ESeen;
                } else {
                    return Err(saw("Expected “e”, “E” or a digit but saw ", c));
                }
            }
            CssState::ESeen => {
                if c == '-' || c == '+' {
                    state = CssState::ExponentSignSeen;
                } else if c.is_ascii_digit() {
                    state = CssState::ExponentDigits;
                } else {
                    return Err(saw(
                        "Expected a minus sign, a plus sign or a digit but saw ",
                        c,
                    ));
                }
            }
            CssState::ExponentSignSeen | CssState::ExponentDigits => {
                if !c.is_ascii_digit() {
                    return Err(saw("Expected a digit but saw ", c));
                }
                state = CssState::ExponentDigits;
            }
        }
    }
    match state {
        CssState::IntegerDigits | CssState::DecimalDigits | CssState::ExponentDigits => Ok(()),
        CssState::AtStart => Err("The empty string is not a valid CSS number token.".to_owned()),
        CssState::MinusSeen => {
            Err("The minus sign alone is not a valid CSS number token.".to_owned())
        }
        CssState::PlusSeen => {
            Err("The plus sign alone is not a valid CSS number token.".to_owned())
        }
        CssState::DotSeen => {
            Err("A CSS number token must not end with the decimal point.".to_owned())
        }
        CssState::ESeen => Err("A CSS number token must not end with the exponent “e”.".to_owned()),
        CssState::ExponentSignSeen => {
            Err("A CSS number token must not end with only a sign in the exponent.".to_owned())
        }
    }
}

/// The states of the CSS number token parser.
#[derive(Clone, Copy, PartialEq, Eq)]
pub(super) enum CssState {
    AtStart,
    MinusSeen,
    PlusSeen,
    IntegerDigits,
    DotSeen,
    DecimalDigits,
    ESeen,
    ExponentSignSeen,
    ExponentDigits,
}

/// Builds a bad character message.
pub(super) fn saw(head: &str, c: char) -> String {
    format!("{head}“{c}” instead.")
}

/// Builds an error whose message comes from another datatype.
pub(super) fn err_from_other(message: &str, extract: &str) -> Result<(), String> {
    let stripped = message.strip_suffix('.').unwrap_or(message);
    Err(format!("{stripped} at {}.", clip(extract)))
}

/// Builds the empty source size error.
pub(super) fn err_empty(is_first: bool, is_last: bool, extract: &str) -> Result<(), String> {
    if is_first {
        if is_last {
            Err("Must contain one or more source sizes.".to_owned())
        } else {
            Err("Starts with empty source size.".to_owned())
        }
    } else {
        Err(format!("Empty source size at {}.", clip(extract)))
    }
}

/// Builds the bad length units error.
pub(super) fn err_not_units(units: &str, extract: &str) -> Result<(), String> {
    let mut message = format!("Expected units (one of {VALID_UNITS}) but found ");
    if units.is_empty() {
        message.push_str("no units");
    } else {
        message.push_str(&code(units));
    }
    message.push_str(&format!(" at {}.", clip(extract)));
    Err(message)
}

/// Builds the bad function name error.
pub(super) fn err_not_function_name(name: &str, extract: &str) -> Result<(), String> {
    let names = FUNCTION_NAMES
        .iter()
        .map(|name| format!("“{name}”"))
        .collect::<Vec<_>>()
        .join(", ");
    let shown = if name.is_empty() {
        "no name".to_owned()
    } else {
        code(name)
    };
    Err(format!(
        "Expected function (one of {names}) but found {shown} at {}.",
        clip(extract)
    ))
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
