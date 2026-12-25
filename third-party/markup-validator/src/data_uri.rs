//! Syntax checks of the scheme data of a `data:` URI.
//!
//! The state machine follows the data URI reader of the reference checker:
//! the media type and its parameters are read from the percent-decoded scheme
//! data until the comma that starts the payload.

/// The state of the media type reader.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum State {
    AtStart,
    InSupertype,
    AtSubtypeStart,
    InSubtype,
    SemicolonSeen,
    WhitespaceBeforeSemicolon,
    InParamName,
    EqualsSeen,
    InQuotedString,
    InUnquotedString,
    InQuotedPair,
    CloseQuoteSeen,
}

/// Checks the scheme data of a `data:` URI.
///
/// Returns the first diagnostic message, which already ends with a period, or
/// `Ok(())` when the media type is syntactically valid.
pub(crate) fn check(scheme_data: &str) -> Result<(), String> {
    let bytes = percent_decode(scheme_data);
    let mut state = State::AtStart;
    let mut seen: Vec<char> = Vec::new();
    for byte in bytes {
        if byte >= 0x80 {
            return Err("Non-ASCII character in MIME type part of the data URI.".to_owned());
        }
        let c = char::from(byte);
        seen.push(c);
        match state {
            State::AtStart => {
                if is_token(c) {
                    state = State::InSupertype;
                } else if c == ';' {
                    seen.clear();
                    seen.extend("text/plain;".chars());
                    state = State::SemicolonSeen;
                } else if c == ',' {
                    return Ok(());
                } else {
                    return Err(format!(
                        "Expected a token character or a semicolon but saw “{c}” instead."
                    ));
                }
            }
            State::InSupertype => {
                if is_token(c) {
                    // Stay in the supertype.
                } else if c == '/' {
                    state = State::AtSubtypeStart;
                } else {
                    return Err(format!(
                        "Expected a token character or “/” but saw “{c}” instead."
                    ));
                }
            }
            State::AtSubtypeStart => {
                if is_token(c) {
                    state = State::InSubtype;
                } else {
                    return Err(format!("Expected a token character but saw “{c}” instead."));
                }
            }
            State::InSubtype => {
                if is_token(c) {
                    // Stay in the subtype.
                } else if c == ';' {
                    state = State::SemicolonSeen;
                } else if is_whitespace(c) {
                    state = State::WhitespaceBeforeSemicolon;
                } else if c == ',' {
                    return Ok(());
                } else {
                    return Err(format!(
                        "Expected a token character, whitespace, a semicolon or a comma but saw “{c}” instead."
                    ));
                }
            }
            State::WhitespaceBeforeSemicolon => {
                if is_whitespace(c) {
                    // Stay before the semicolon.
                } else if c == ';' {
                    state = State::SemicolonSeen;
                } else {
                    return Err(format!(
                        "Expected whitespace or a semicolon but saw “{c}” instead."
                    ));
                }
            }
            State::SemicolonSeen => {
                if is_whitespace(c) {
                    // Stay after the semicolon.
                } else if is_token(c) {
                    state = State::InParamName;
                } else {
                    return Err(format!(
                        "Expected whitespace or a token character but saw “{c}” instead."
                    ));
                }
            }
            State::InParamName => {
                if is_token(c) {
                    // Stay in the parameter name.
                } else if c == '=' {
                    state = State::EqualsSeen;
                } else if c == ',' {
                    let n = seen.len();
                    if n >= 8 && seen[n - 8..].iter().collect::<String>() == ";base64," {
                        return Ok(());
                    }
                } else {
                    return Err(format!(
                        "Expected an equals sign, a comma or a token character but saw “{c}” instead."
                    ));
                }
            }
            State::EqualsSeen => {
                if c == '"' {
                    state = State::InQuotedString;
                } else if is_token(c) {
                    state = State::InUnquotedString;
                } else {
                    return Err(format!(
                        "Expected a double quote or a token character but saw “{c}” instead."
                    ));
                }
            }
            State::InQuotedString => {
                if c == '\\' {
                    state = State::InQuotedPair;
                } else if c == '"' {
                    state = State::CloseQuoteSeen;
                } else if !is_qdtext(c) {
                    return Err(format!(
                        "Expected a non-control ASCII character but saw “{c}” instead."
                    ));
                }
            }
            State::InQuotedPair => {
                if u32::from(c) <= 127 {
                    state = State::InQuotedString;
                } else {
                    return Err(format!(
                        "Expected an ASCII character but saw “{c}” instead."
                    ));
                }
            }
            State::CloseQuoteSeen => {
                if c == ';' {
                    state = State::SemicolonSeen;
                } else if is_whitespace(c) {
                    state = State::WhitespaceBeforeSemicolon;
                } else if c == ',' {
                    return Ok(());
                } else {
                    return Err(format!(
                        "Expected an ASCII character but saw “{c}” instead."
                    ));
                }
            }
            State::InUnquotedString => {
                if is_token(c) {
                    // Stay in the parameter value.
                } else if c == ';' {
                    state = State::SemicolonSeen;
                } else if is_whitespace(c) {
                    state = State::WhitespaceBeforeSemicolon;
                } else if c == ',' {
                    return Ok(());
                } else {
                    return Err(format!(
                        "Expected a token character, whitespace, a semicolon, or a comma but saw “{c}” instead."
                    ));
                }
            }
        }
    }
    Err("Premature end of URI.".to_owned())
}

/// Percent-decodes the bytes of the media type part.
fn percent_decode(input: &str) -> Vec<u8> {
    let bytes = input.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut index = 0;
    while index < bytes.len() {
        if bytes[index] == b'%'
            && index + 2 < bytes.len()
            && bytes[index + 1].is_ascii_hexdigit()
            && bytes[index + 2].is_ascii_hexdigit()
        {
            let high = hex_value(bytes[index + 1]);
            let low = hex_value(bytes[index + 2]);
            out.push((high << 4) | low);
            index += 3;
        } else {
            out.push(bytes[index]);
            index += 1;
        }
    }
    out
}

/// Returns the value of one ASCII hex digit.
fn hex_value(byte: u8) -> u8 {
    match byte {
        b'0'..=b'9' => byte - b'0',
        b'a'..=b'f' => byte - b'a' + 10,
        _ => byte - b'A' + 10,
    }
}

/// Returns true when `c` is a MIME token character.
fn is_token(c: char) -> bool {
    ('!'..='~').contains(&c)
        && !matches!(
            c,
            '(' | ')'
                | '<'
                | '>'
                | '@'
                | ','
                | ';'
                | ':'
                | '\\'
                | '"'
                | '/'
                | '['
                | ']'
                | '?'
                | '='
                | '{'
                | '}'
        )
}

/// Returns true when `c` is whitespace of the media type grammar.
fn is_whitespace(c: char) -> bool {
    matches!(c, ' ' | '\t' | '\n' | '\r')
}

/// Returns true when `c` is a quoted-string text character.
fn is_qdtext(c: char) -> bool {
    (' '..='~').contains(&c) || matches!(c, '\n' | '\r' | '\t')
}
