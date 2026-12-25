//! XML pseudo-attribute parsing for processing instructions.

/// Parses XML pseudo-attributes from the data of a processing instruction.
///
/// Returns `None` on any violation of the `PseudoAtts` grammar, including a
/// duplicate name. An empty data gives an empty list.
pub(crate) fn parse_pseudo_attributes(data: &str) -> Option<Vec<(String, String)>> {
    fn is_space(character: char) -> bool {
        matches!(character, ' ' | '\t' | '\n' | '\r')
    }
    fn is_name_start(character: char) -> bool {
        let code = character as u32;
        character == ':'
            || character == '_'
            || character.is_ascii_alphabetic()
            || (0xC0..=0xD6).contains(&code)
            || (0xD8..=0xF6).contains(&code)
            || (0xF8..=0x2FF).contains(&code)
            || (0x370..=0x37D).contains(&code)
            || (0x37F..=0x1FFF).contains(&code)
            || (0x200C..=0x200D).contains(&code)
            || (0x2070..=0x218F).contains(&code)
            || (0x2C00..=0x2FEF).contains(&code)
            || (0x3001..=0xD7FF).contains(&code)
            || (0xF900..=0xFDCF).contains(&code)
            || (0xFDF0..=0xFFFD).contains(&code)
            || (0x10000..=0xEFFFF).contains(&code)
    }
    fn is_name_char(character: char) -> bool {
        let code = character as u32;
        is_name_start(character)
            || character == '-'
            || character == '.'
            || character.is_ascii_digit()
            || code == 0xB7
            || (0x300..=0x36F).contains(&code)
            || (0x203F..=0x2040).contains(&code)
    }
    fn is_char(character: char) -> bool {
        let code = character as u32;
        matches!(code, 0x9 | 0xA | 0xD)
            || (0x20..=0xD7FF).contains(&code)
            || (0xE000..=0xFFFD).contains(&code)
            || (0x10000..=0x10FFFF).contains(&code)
    }

    let mut attributes = Vec::new();
    let mut seen = Vec::new();
    let bytes = data.as_bytes();
    let mut index = 0usize;
    loop {
        while index < bytes.len() && is_space(data[index..].chars().next()?) {
            index += data[index..].chars().next()?.len_utf8();
        }
        if index >= bytes.len() {
            return Some(attributes);
        }
        let mut chars = data[index..].chars();
        let first = chars.next()?;
        if !is_name_start(first) {
            return None;
        }
        let start = index;
        index += first.len_utf8();
        while index < bytes.len() {
            let next = data[index..].chars().next()?;
            if !is_name_char(next) {
                break;
            }
            index += next.len_utf8();
        }
        let name = data[start..index].to_owned();
        if seen.contains(&name) {
            return None;
        }
        while index < bytes.len() {
            let next = data[index..].chars().next()?;
            if !is_space(next) {
                break;
            }
            index += next.len_utf8();
        }
        if !data[index..].starts_with('=') {
            return None;
        }
        index += 1;
        while index < bytes.len() {
            let next = data[index..].chars().next()?;
            if !is_space(next) {
                break;
            }
            index += next.len_utf8();
        }
        let quote = data[index..].chars().next()?;
        if quote != '"' && quote != '\'' {
            return None;
        }
        index += quote.len_utf8();
        let mut value = String::new();
        loop {
            if index >= bytes.len() {
                return None;
            }
            let character = data[index..].chars().next()?;
            if character == quote {
                index += character.len_utf8();
                break;
            }
            if character == '<' {
                return None;
            }
            if character == '&' {
                let end = data[index..].find(';')?;
                let body = &data[index + 1..index + end];
                let decoded = match body {
                    "amp" => '&',
                    "lt" => '<',
                    "gt" => '>',
                    "quot" => '"',
                    "apos" => '\'',
                    _ => {
                        let (digits, radix) = if let Some(digits) = body.strip_prefix("#x") {
                            (digits, 16)
                        } else {
                            (body.strip_prefix('#')?, 10)
                        };
                        if digits.is_empty() {
                            return None;
                        }
                        let code = u32::from_str_radix(digits, radix).ok()?;
                        char::from_u32(code).filter(|item| is_char(*item))?
                    }
                };
                value.push(decoded);
                index += end + 1;
                continue;
            }
            if !is_char(character) {
                return None;
            }
            value.push(character);
            index += character.len_utf8();
        }
        seen.push(name.clone());
        attributes.push((name, value));
        if index < bytes.len() {
            let next = data[index..].chars().next()?;
            if !is_space(next) {
                return None;
            }
        }
    }
}

/// Reads the `name` pseudo-attribute of a marker instruction.
pub(crate) fn marker_name(data: &str) -> Option<String> {
    parse_pseudo_attributes(data)?
        .into_iter()
        .find(|(name, _)| name == "name")
        .map(|(_, value)| value)
}
