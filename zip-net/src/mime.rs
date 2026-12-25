//! MIME type parsing and serialization of the MIME Sniffing standard.
//!
//! The `data:` URL processor of Fetch uses both algorithms: it parses the
//! media type of the URL and writes the result into the `Content-Type` field
//! of the response. Essence and parameter names are lowercase, parameter
//! values keep their case, and a value that is not made of token code points
//! is quoted when it is written.

/// A parsed MIME type: a lowercase essence and ordered parameters.
#[derive(Clone, Debug, PartialEq, Eq)]
pub(crate) struct MimeType {
    essence: String,
    parameters: Vec<(String, String)>,
}

impl MimeType {
    /// Parses a MIME type string, as "parse a MIME type" does.
    ///
    /// Returns `None` when the input has no `type/subtype` with valid token
    /// code points. A malformed parameter is skipped, and the first value of a
    /// repeated parameter wins.
    pub(crate) fn parse(input: &str) -> Option<Self> {
        let trimmed = input.trim_matches(is_http_whitespace);
        let chars: Vec<char> = trimmed.chars().collect();
        let mut position = 0;
        let start = position;
        while position < chars.len() && chars[position] != '/' {
            position += 1;
        }
        if position == start || position >= chars.len() {
            return None;
        }
        let kind: String = chars[start..position].iter().collect();
        if !kind.chars().all(is_http_token) {
            return None;
        }
        position += 1;
        let start = position;
        while position < chars.len() && chars[position] != ';' {
            position += 1;
        }
        let mut subtype: String = chars[start..position].iter().collect();
        trim_end_http_whitespace(&mut subtype);
        if subtype.is_empty() || !subtype.chars().all(is_http_token) {
            return None;
        }
        let mut parameters: Vec<(String, String)> = Vec::new();
        while position < chars.len() {
            // 1. Advance past the `;` that ended the subtype or parameter.
            position += 1;
            // 2. Skip HTTP whitespace.
            while position < chars.len() && is_http_whitespace(chars[position]) {
                position += 1;
            }
            // 3. Collect the parameter name up to `;` or `=`.
            let start = position;
            while position < chars.len() && chars[position] != ';' && chars[position] != '=' {
                position += 1;
            }
            let name: String = chars[start..position].iter().collect();
            let name = name.to_ascii_lowercase();
            if position >= chars.len() {
                break;
            }
            if chars[position] == ';' {
                continue;
            }
            position += 1;
            let value = if position < chars.len() && chars[position] == '"' {
                // 8. Collect an HTTP quoted string and drop the rest up to `;`.
                position += 1;
                let mut collected = String::new();
                loop {
                    if position >= chars.len() {
                        break;
                    }
                    let character = chars[position];
                    if character == '"' {
                        position += 1;
                        break;
                    }
                    if character == '\\' {
                        position += 1;
                        if position < chars.len() {
                            collected.push(chars[position]);
                            position += 1;
                        } else {
                            collected.push('\\');
                            break;
                        }
                        continue;
                    }
                    collected.push(character);
                    position += 1;
                }
                while position < chars.len() && chars[position] != ';' {
                    position += 1;
                }
                collected
            } else {
                // 9. Collect up to `;`, trim trailing whitespace and drop an
                // empty value.
                let start = position;
                while position < chars.len() && chars[position] != ';' {
                    position += 1;
                }
                let mut collected: String = chars[start..position].iter().collect();
                trim_end_http_whitespace(&mut collected);
                if collected.is_empty() {
                    continue;
                }
                collected
            };
            // 10. Keep a valid parameter whose name is not yet present.
            if !name.is_empty()
                && name.chars().all(is_http_token)
                && value.chars().all(is_http_quoted_string_token)
                && !parameters.iter().any(|(key, _)| key == &name)
            {
                parameters.push((name, value));
            }
        }
        let mut essence = kind.to_ascii_lowercase();
        essence.push('/');
        essence.push_str(&subtype.to_ascii_lowercase());
        Some(Self {
            essence,
            parameters,
        })
    }

    /// Returns the `type/subtype` essence.
    pub(crate) fn essence(&self) -> &str {
        &self.essence
    }

    /// Returns the value of the first parameter named `name`.
    pub(crate) fn parameter(&self, name: &str) -> Option<&str> {
        self.parameters
            .iter()
            .find(|(key, _)| key == name)
            .map(|(_, value)| value.as_str())
    }

    /// Serializes the MIME type, as "serialize a MIME type" does.
    pub(crate) fn serialize(&self) -> String {
        let mut out = self.essence.clone();
        for (name, value) in &self.parameters {
            out.push(';');
            out.push_str(name);
            out.push('=');
            if value.is_empty() || !value.chars().all(is_http_token) {
                out.push('"');
                for character in value.chars() {
                    if character == '"' || character == '\\' {
                        out.push('\\');
                    }
                    out.push(character);
                }
                out.push('"');
            } else {
                out.push_str(value);
            }
        }
        out
    }

    /// Returns the default type of a `data:` URL:
    /// `text/plain;charset=US-ASCII`.
    pub(crate) fn data_default() -> Self {
        Self {
            essence: "text/plain".to_owned(),
            parameters: vec![("charset".to_owned(), "US-ASCII".to_owned())],
        }
    }
}

/// Extracts the MIME type of a `Content-Type` header value, as the Fetch
/// standard does.
///
/// The value may hold several comma-separated MIME types. The last valid one
/// wins, `*/*` is skipped, and a value without a `charset` inherits the
/// charset of the value before it with the same essence. Returns the
/// serialized MIME type, or `None` when no value is a MIME type.
pub fn extract_mime_type(value: &str) -> Option<String> {
    let mut charset: Option<String> = None;
    let mut essence: Option<String> = None;
    let mut mime: Option<MimeType> = None;
    for part in split_header_values(value) {
        let Some(mut candidate) = MimeType::parse(part) else {
            continue;
        };
        if candidate.essence() == "*/*" {
            continue;
        }
        let candidate_essence = candidate.essence().to_owned();
        if essence.as_deref() != Some(candidate_essence.as_str()) {
            charset = candidate.parameter("charset").map(str::to_owned);
            essence = Some(candidate_essence);
        } else if candidate.parameter("charset").is_none()
            && let Some(inherited) = &charset
        {
            candidate
                .parameters
                .push(("charset".to_owned(), inherited.clone()));
        }
        mime = Some(candidate);
    }
    mime.map(|mime| mime.serialize())
}

/// Splits a header value at commas outside a quoted string.
fn split_header_values(value: &str) -> Vec<&str> {
    let mut parts = Vec::new();
    let mut start = 0;
    let mut quoted = false;
    let mut escaped = false;
    for (index, character) in value.char_indices() {
        if escaped {
            escaped = false;
            continue;
        }
        if quoted && character == '\\' {
            escaped = true;
            continue;
        }
        if character == '"' {
            quoted = !quoted;
            continue;
        }
        if character == ',' && !quoted {
            parts.push(&value[start..index]);
            start = index + 1;
        }
    }
    parts.push(&value[start..]);
    parts
}

/// Reports whether `character` is HTTP whitespace: tab, LF, CR or space.
fn is_http_whitespace(character: char) -> bool {
    matches!(character, '\t' | '\n' | '\r' | ' ')
}

/// Reports whether `character` is an HTTP token code point.
fn is_http_token(character: char) -> bool {
    character.is_ascii_alphanumeric()
        || matches!(
            character,
            '!' | '#'
                | '$'
                | '%'
                | '&'
                | '\''
                | '*'
                | '+'
                | '-'
                | '.'
                | '^'
                | '_'
                | '`'
                | '|'
                | '~'
        )
}

/// Reports whether `character` may appear in a quoted parameter value.
fn is_http_quoted_string_token(character: char) -> bool {
    character == '\t'
        || ('\u{20}'..='\u{7e}').contains(&character)
        || ('\u{80}'..='\u{ff}').contains(&character)
}

/// Removes trailing HTTP whitespace from `text`.
fn trim_end_http_whitespace(text: &mut String) {
    while text.chars().next_back().is_some_and(is_http_whitespace) {
        text.pop();
    }
}
