//! DOCTYPE internal subsets and custom entity references for the XML parser.
//!
//! It reads the internal subset of one DOCTYPE declaration, records the
//! internal general entities it declares, and expands predefined, numeric and
//! custom entity references. It does not fetch external entities and does not
//! validate markup declarations.

use std::collections::HashMap;

/// Internal general entities declared in the DOCTYPE internal subset.
pub(crate) type Entities = HashMap<String, String>;

/// The maximum depth of nested custom entity references.
const MAX_DEPTH: usize = 16;
/// The maximum length of one expanded value.
const MAX_EXPANDED: usize = 1 << 20;

/// Reads one DOCTYPE declaration starting at `start`, which points after
/// `<!DOCTYPE`. Returns the position after its closing `>`.
pub(crate) fn read_doctype(
    source: &str,
    start: usize,
    entities: &mut Entities,
) -> Result<usize, String> {
    let bytes = source.as_bytes();
    let mut position = start;
    while position < bytes.len() {
        match bytes[position] {
            b'"' | b'\'' => position = skip_quoted(source, position)?,
            b'[' => position = read_internal_subset(source, position + 1, entities)?,
            b'>' => return Ok(position + 1),
            _ => position += 1,
        }
    }
    Err("Unclosed DOCTYPE declaration.".to_owned())
}

/// Reads the internal subset after `[` and returns the position after `]`.
fn read_internal_subset(
    source: &str,
    start: usize,
    entities: &mut Entities,
) -> Result<usize, String> {
    let bytes = source.as_bytes();
    let mut position = start;
    while position < bytes.len() {
        let rest = &source[position..];
        if bytes[position] == b']' {
            return Ok(position + 1);
        }
        if rest.starts_with("<!--") {
            let Some(offset) = rest.find("-->") else {
                return Err("Unclosed XML comment.".to_owned());
            };
            position += offset + 3;
        } else if rest.starts_with("<?") {
            let Some(offset) = rest.find("?>") else {
                return Err("Unclosed processing instruction.".to_owned());
            };
            position += offset + 2;
        } else if starts_declaration(rest, "<!ENTITY") {
            position = read_entity_declaration(source, position + 8, entities)?;
        } else if rest.starts_with("<!") {
            position = skip_markup_declaration(source, position + 2)?;
        } else if bytes[position].is_ascii_whitespace() {
            position += 1;
        } else {
            return Err("Invalid content in the DOCTYPE internal subset.".to_owned());
        }
    }
    Err("Unclosed DOCTYPE internal subset.".to_owned())
}

/// Returns true when `rest` starts with `keyword` followed by whitespace.
fn starts_declaration(rest: &str, keyword: &str) -> bool {
    rest.starts_with(keyword)
        && rest
            .as_bytes()
            .get(keyword.len())
            .is_some_and(u8::is_ascii_whitespace)
}

/// Reads one `<!ENTITY` declaration and records it when it is internal.
fn read_entity_declaration(
    source: &str,
    mut position: usize,
    entities: &mut Entities,
) -> Result<usize, String> {
    let bytes = source.as_bytes();
    skip_whitespace(bytes, &mut position);
    if bytes.get(position) == Some(&b'%') {
        // Parameter entities are not used by the documents checked here.
        return skip_markup_declaration(source, position + 1);
    }
    let name_start = position;
    while position < bytes.len()
        && !bytes[position].is_ascii_whitespace()
        && bytes[position] != b'>'
    {
        position += 1;
    }
    let name = &source[name_start..position];
    if name.is_empty() || name.contains(['%', '"', '\'']) {
        return Err("Invalid entity declaration.".to_owned());
    }
    skip_whitespace(bytes, &mut position);
    let quote = match bytes.get(position) {
        Some(b'"' | b'\'') => bytes[position],
        // An external entity is not fetched; skip the declaration.
        _ => {
            let rest = &source[position..];
            if starts_declaration(rest, "SYSTEM") || starts_declaration(rest, "PUBLIC") {
                return skip_markup_declaration(source, position);
            }
            return Err(format!("Invalid entity declaration “{name}”."));
        }
    };
    position += 1;
    let value_start = position;
    while position < bytes.len() && bytes[position] != quote {
        position += 1;
    }
    if position >= bytes.len() {
        return Err(format!("Unclosed entity declaration “{name}”."));
    }
    let value = &source[value_start..position];
    position += 1;
    skip_whitespace(bytes, &mut position);
    if bytes.get(position) != Some(&b'>') {
        return Err(format!("Invalid entity declaration “{name}”."));
    }
    position += 1;
    // The first declaration binds the name.
    entities
        .entry(name.to_owned())
        .or_insert_with(|| value.to_owned());
    Ok(position)
}

/// Skips one declaration, respecting quoted literals, and returns the position
/// after its closing `>`.
fn skip_markup_declaration(source: &str, mut position: usize) -> Result<usize, String> {
    let bytes = source.as_bytes();
    while position < bytes.len() {
        match bytes[position] {
            b'"' | b'\'' => position = skip_quoted(source, position)?,
            b'>' => return Ok(position + 1),
            _ => position += 1,
        }
    }
    Err("Unclosed declaration.".to_owned())
}

/// Skips one quoted literal and returns the position after its closing quote.
fn skip_quoted(source: &str, start: usize) -> Result<usize, String> {
    let bytes = source.as_bytes();
    let quote = bytes[start];
    let mut position = start + 1;
    while position < bytes.len() && bytes[position] != quote {
        position += 1;
    }
    if position >= bytes.len() {
        return Err("Unclosed literal.".to_owned());
    }
    Ok(position + 1)
}

/// Skips ASCII whitespace at `position`.
fn skip_whitespace(bytes: &[u8], position: &mut usize) {
    while *position < bytes.len() && bytes[*position].is_ascii_whitespace() {
        *position += 1;
    }
}

/// Decodes the predefined, numeric and custom entity references in `value`.
pub(crate) fn decode(value: &str, entities: &Entities) -> Result<String, String> {
    decode_with(value, entities, 0)
}

/// Decodes `value` at `depth` nested custom entity references.
fn decode_with(value: &str, entities: &Entities, depth: usize) -> Result<String, String> {
    if depth > MAX_DEPTH {
        return Err("Entity references are nested too deeply.".to_owned());
    }
    if !value.contains('&') {
        return Ok(value.to_owned());
    }
    let mut out = String::with_capacity(value.len());
    let mut rest = value;
    while let Some(index) = rest.find('&') {
        out.push_str(&rest[..index]);
        let after = &rest[index + 1..];
        let Some(semicolon) = after.find(';') else {
            return Err("Bad character reference.".to_owned());
        };
        let name = &after[..semicolon];
        match one_reference(name)? {
            Some(decoded) => out.push(decoded),
            None => {
                let Some(replacement) = entities.get(name) else {
                    return Err(format!("Undeclared entity “{name}”."));
                };
                let expanded = decode_with(replacement, entities, depth + 1)?;
                if out.len() + expanded.len() > MAX_EXPANDED {
                    return Err("Entity expansion is too large.".to_owned());
                }
                out.push_str(&expanded);
            }
        }
        rest = &after[semicolon + 1..];
    }
    out.push_str(rest);
    Ok(out)
}

/// Decodes one predefined or numeric character reference.
///
/// It returns `None` for a name that can be a custom entity reference.
fn one_reference(name: &str) -> Result<Option<char>, String> {
    let decoded = match name {
        "amp" => '&',
        "lt" => '<',
        "gt" => '>',
        "quot" => '"',
        "apos" => '\'',
        _ => {
            if is_custom_name(name) {
                return Ok(None);
            }
            let number = if let Some(hex) = name.strip_prefix("#x") {
                u32::from_str_radix(hex, 16).ok()
            } else if let Some(decimal) = name.strip_prefix('#') {
                decimal.parse::<u32>().ok()
            } else {
                None
            };
            number
                .and_then(char::from_u32)
                .ok_or_else(|| "Bad character reference.".to_owned())?
        }
    };
    Ok(Some(decoded))
}

/// Returns true when `name` has the form of a custom entity name.
fn is_custom_name(name: &str) -> bool {
    let mut chars = name.chars();
    let Some(first) = chars.next() else {
        return false;
    };
    (first.is_ascii_alphabetic() || first == '_')
        && chars.all(|c| c.is_ascii_alphanumeric() || matches!(c, '_' | '.' | '-'))
}
