//! The MIME type microsyntax of the `type` attribute of `link`.
//!
//! The state machine is the one of the reference checker: the first bad
//! character or the state at the end of the value gives the message text.

/// Checks one MIME type value. Returns the message after `Bad MIME type: `.
pub(crate) fn check_mime_type(value: &str) -> Option<String> {
    let chars: Vec<char> = value.chars().collect();
    let mut state = State::AtStart;
    for (index, &c) in chars.iter().enumerate() {
        match state {
            State::AtStart => {
                if is_token_char(c) {
                    state = State::InSupertype;
                } else {
                    return Some(saw("Expected a token character but saw ", c));
                }
            }
            State::InSupertype => {
                if is_token_char(c) {
                } else if c == '/' {
                    state = State::AtSubtypeStart;
                } else {
                    return Some(format!(
                        "Expected a token character or “/” but saw “{c}” instead."
                    ));
                }
            }
            State::AtSubtypeStart => {
                if is_token_char(c) {
                    state = State::InSubtype;
                } else {
                    return Some(saw("Expected a token character but saw ", c));
                }
            }
            State::InSubtype => {
                if is_token_char(c) {
                } else if c == ';' {
                    state = State::SemicolonSeen;
                } else if is_whitespace(c) {
                    state = State::WsBeforeSemicolon;
                } else {
                    return Some(saw(
                        "Expected a token character, whitespace or a semicolon but saw ",
                        c,
                    ));
                }
            }
            State::WsBeforeSemicolon => {
                if is_whitespace(c) {
                } else if c == ';' {
                    state = State::SemicolonSeen;
                } else {
                    return Some(saw("Expected whitespace or a semicolon but saw ", c));
                }
            }
            State::SemicolonSeen => {
                if is_whitespace(c) {
                } else if is_token_char(c) {
                    state = State::InParamName;
                } else {
                    return Some(saw("Expected whitespace or a token character but saw ", c));
                }
            }
            State::InParamName => {
                if is_token_char(c) {
                } else if c == '=' {
                    state = State::EqualsSeen;
                }
            }
            State::EqualsSeen => {
                if c == '"' {
                    state = State::InQuotedString;
                } else if is_token_char(c) {
                    state = State::InUnquotedString;
                } else {
                    return Some(saw(
                        "Expected a double quote or a token character but saw ",
                        c,
                    ));
                }
            }
            State::InQuotedString => {
                if c == '\\' {
                    state = State::InQuotedPair;
                } else if c == '"' {
                    state = State::CloseQuoteSeen;
                } else if is_qdtext_char(c) {
                } else {
                    return Some(saw("Expected a non-control ASCII character but saw ", c));
                }
            }
            State::InQuotedPair => {
                if (c as u32) <= 127 {
                    state = State::InQuotedString;
                } else {
                    return Some(saw("Expected an ASCII character but saw ", c));
                }
            }
            State::CloseQuoteSeen => {
                if c == ';' {
                    state = State::SemicolonSeen;
                } else if is_whitespace(c) {
                    state = State::WsBeforeSemicolon;
                } else {
                    return Some(saw("Expected an ASCII character but saw ", c));
                }
            }
            State::InUnquotedString => {
                if is_token_char(c) {
                } else if c == ';' {
                    state = State::SemicolonSeen;
                } else if is_whitespace(c) {
                    state = State::WsBeforeSemicolon;
                } else {
                    return Some(saw(
                        "Expected a token character, whitespace or a semicolon but saw ",
                        c,
                    ));
                }
            }
        }
        let _ = index;
    }
    match state {
        State::InSubtype | State::InUnquotedString | State::CloseQuoteSeen => None,
        State::AtStart => Some("Expected a MIME type but saw the empty string.".to_owned()),
        State::InSupertype | State::AtSubtypeStart => Some("Subtype missing.".to_owned()),
        State::EqualsSeen | State::InParamName => Some("Parameter value missing.".to_owned()),
        State::InQuotedPair | State::InQuotedString => Some("Unfinished quoted string.".to_owned()),
        State::SemicolonSeen => {
            Some("Semicolon seen but there was no parameter following it.".to_owned())
        }
        State::WsBeforeSemicolon => Some("Extraneous trailing whitespace.".to_owned()),
    }
}

/// The states of the MIME type parser.
#[derive(Clone, Copy)]
enum State {
    AtStart,
    InSupertype,
    AtSubtypeStart,
    InSubtype,
    SemicolonSeen,
    WsBeforeSemicolon,
    InParamName,
    EqualsSeen,
    InQuotedString,
    InUnquotedString,
    InQuotedPair,
    CloseQuoteSeen,
}

/// Formats a message that names one bad character.
fn saw(head: &str, c: char) -> String {
    format!("{head}“{c}” instead.")
}

/// Returns true for an HTML whitespace character.
fn is_whitespace(c: char) -> bool {
    matches!(c, ' ' | '\t' | '\x0C' | '\n' | '\r')
}

/// Returns true for a quoted-string text character.
fn is_qdtext_char(c: char) -> bool {
    ((' '..='~').contains(&c)) || matches!(c, '\n' | '\r' | '\t')
}

/// Returns true for an HTTP token character.
fn is_token_char(c: char) -> bool {
    (('!'..='~').contains(&c))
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
