//! Lexer of a CSS math expression.

/// One token of a math expression.
#[derive(Clone, Debug)]
pub(super) enum Token {
    /// A number with its unit, which is empty for a unitless number.
    Number(f64, String),
    /// A function or keyword name.
    Ident(String),
    /// An opening parenthesis.
    Open,
    /// A closing parenthesis.
    Close,
    /// A comma separating function arguments.
    Comma,
    /// An operator: `+`, `-`, `*` or `/`.
    Op(char),
}

/// Splits a math expression into tokens.
pub(super) fn tokens(text: &str) -> Option<Vec<Token>> {
    let bytes = text.as_bytes();
    let mut index = 0;
    let mut out = Vec::new();
    while index < bytes.len() {
        let byte = bytes[index];
        if byte.is_ascii_whitespace() {
            index += 1;
            continue;
        }
        if byte == b'(' {
            out.push(Token::Open);
            index += 1;
            continue;
        }
        if byte == b')' {
            out.push(Token::Close);
            index += 1;
            continue;
        }
        if byte == b',' {
            out.push(Token::Comma);
            index += 1;
            continue;
        }
        if matches!(byte, b'+' | b'-' | b'*' | b'/') {
            out.push(Token::Op(byte as char));
            index += 1;
            continue;
        }
        if byte.is_ascii_digit() || byte == b'.' {
            let start = index;
            while index < bytes.len() && bytes[index].is_ascii_digit() {
                index += 1;
            }
            if index < bytes.len() && bytes[index] == b'.' {
                index += 1;
                while index < bytes.len() && bytes[index].is_ascii_digit() {
                    index += 1;
                }
            }
            if index < bytes.len() && (bytes[index] == b'e' || bytes[index] == b'E') {
                let mut probe = index + 1;
                if probe < bytes.len() && (bytes[probe] == b'+' || bytes[probe] == b'-') {
                    probe += 1;
                }
                if probe < bytes.len() && bytes[probe].is_ascii_digit() {
                    index = probe;
                    while index < bytes.len() && bytes[index].is_ascii_digit() {
                        index += 1;
                    }
                }
            }
            let number: f64 = text.get(start..index)?.parse().ok()?;
            let unit_start = index;
            if index < bytes.len() && bytes[index] == b'%' {
                index += 1;
            } else {
                while index < bytes.len() && bytes[index].is_ascii_alphabetic() {
                    index += 1;
                }
            }
            let unit = text
                .get(unit_start..index)
                .unwrap_or("")
                .to_ascii_lowercase();
            out.push(Token::Number(number, unit));
            continue;
        }
        if byte.is_ascii_alphabetic() {
            let start = index;
            while index < bytes.len()
                && (bytes[index].is_ascii_alphanumeric()
                    || bytes[index] == b'_'
                    || bytes[index] == b'-')
            {
                index += 1;
            }
            let name = text.get(start..index)?.to_ascii_lowercase();
            out.push(Token::Ident(name));
            continue;
        }
        return None;
    }
    Some(out)
}
