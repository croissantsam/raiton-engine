use super::*;

/// Parses the attributes of a start tag and returns its new position.
pub(super) fn parse_attributes(
    source: &str,
    mut position: usize,
    raw_name: &str,
    entities: &Entities,
) -> Result<StartTag, String> {
    let bytes = source.as_bytes();
    let mut attributes = Vec::new();
    loop {
        skip_whitespace(bytes, &mut position);
        if position >= bytes.len() {
            return Err(format!("Unclosed start tag “{raw_name}”."));
        }
        match bytes[position] {
            b'>' => {
                position += 1;
                return Ok(StartTag {
                    attributes,
                    position,
                    self_closing: false,
                });
            }
            b'/' if bytes.get(position + 1) == Some(&b'>') => {
                position += 2;
                return Ok(StartTag {
                    attributes,
                    position,
                    self_closing: true,
                });
            }
            b'/' => {
                position += 1;
                continue;
            }
            _ => {}
        }
        let name_start = position;
        while position < bytes.len()
            && !bytes[position].is_ascii_whitespace()
            && !matches!(bytes[position], b'=' | b'/' | b'>')
        {
            position += 1;
        }
        let attribute_name = &source[name_start..position];
        skip_whitespace(bytes, &mut position);
        if attribute_name.is_empty() || bytes.get(position) != Some(&b'=') {
            return Err(format!("Bad attribute in “{raw_name}”."));
        }
        position += 1;
        skip_whitespace(bytes, &mut position);
        let quote = match bytes.get(position) {
            Some(b'"' | b'\'') => bytes[position],
            _ => return Err(format!("Unquoted attribute in “{raw_name}”.")),
        };
        position += 1;
        let value_start = position;
        while position < bytes.len() && bytes[position] != quote {
            position += 1;
        }
        if position >= bytes.len() {
            return Err(format!("Unclosed attribute in “{raw_name}”."));
        }
        let raw_value = &source[value_start..position];
        position += 1;
        let value = xml_entities::decode(raw_value, entities)
            .map_err(|message| in_context(message, &format!("“{raw_name}”")))?;
        attributes.push((attribute_name.to_owned(), value));
    }
}

/// Splits a qualified name into its optional prefix and local part.
pub(super) fn split_qname(name: &str) -> Result<(Option<&str>, &str), String> {
    let Some((prefix, local)) = name.split_once(':') else {
        if name.is_empty() {
            return Err("Invalid qualified name “”.".to_owned());
        }
        return Ok((None, name));
    };
    if prefix.is_empty() || local.is_empty() || local.contains(':') {
        return Err(format!("Invalid qualified name “{name}”."));
    }
    Ok((Some(prefix), local))
}

/// Skips ASCII whitespace at `position`.
pub(super) fn skip_whitespace(bytes: &[u8], position: &mut usize) {
    while *position < bytes.len() && bytes[*position].is_ascii_whitespace() {
        *position += 1;
    }
}

/// Returns the end of a tag or attribute name starting at `start`.
pub(super) fn name_end(source: &str, start: usize) -> usize {
    let bytes = source.as_bytes();
    let mut end = start;
    while end < bytes.len()
        && !bytes[end].is_ascii_whitespace()
        && !matches!(bytes[end], b'=' | b'/' | b'>')
    {
        end += 1;
    }
    end
}

/// Adds the place of a failed reference message, before its final period.
pub(super) fn in_context(message: String, place: &str) -> String {
    match message.strip_suffix('.') {
        Some(body) => format!("{body} in {place}."),
        None => message,
    }
}
