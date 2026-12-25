//! Generated content of the `::before` and `::after` pseudo-elements.

use zip_dom::{Document, NodeId};
use zip_style::{ComputedStyle, PropertyId};

/// Returns the text that a pseudo-element generates, if it generates any.
///
/// `normal`, `none` and values that hold only unsupported parts return `None`.
/// String values are decoded, and `attr()` reads an attribute of the element.
pub(crate) fn pseudo_content(
    document: &Document,
    node: NodeId,
    style: &ComputedStyle<'_>,
) -> Option<String> {
    let value = style.get(PropertyId::Content).trim();
    if value.is_empty()
        || value.eq_ignore_ascii_case("normal")
        || value.eq_ignore_ascii_case("none")
    {
        return None;
    }
    let mut text = String::new();
    let mut index = 0;
    let bytes = value.as_bytes();
    let mut any = false;
    while index < bytes.len() {
        while index < bytes.len() && bytes[index].is_ascii_whitespace() {
            index += 1;
        }
        if index >= bytes.len() {
            break;
        }
        if bytes[index] == b'"' || bytes[index] == b'\'' {
            let (decoded, next) = read_string(value, index)?;
            text.push_str(&decoded);
            index = next;
            any = true;
        } else if starts_with_ci(&value[index..], "attr(") {
            let start = index + 5;
            let end = value[start..].find(')').map(|offset| start + offset)?;
            let name = value[start..end].split(',').next()?.trim();
            if let Some(attribute) = attribute(document, node, name) {
                text.push_str(attribute);
            }
            index = end + 1;
            any = true;
        } else {
            return None;
        }
    }
    any.then_some(text)
}

/// Reads one CSS string at `start`, with CSS escapes decoded.
fn read_string(text: &str, start: usize) -> Option<(String, usize)> {
    let quote = text.as_bytes()[start];
    let mut out = String::new();
    let mut index = start + 1;
    while index < text.len() {
        let character = text[index..].chars().next()?;
        let size = character.len_utf8();
        if character as u32 == quote as u32 {
            return Some((out, index + size));
        }
        if character == '\\' {
            index += size;
            if index >= text.len() {
                break;
            }
            let next = text[index..].chars().next()?;
            let next_size = next.len_utf8();
            if next == '\n' || next == '\r' || next == '\u{000C}' {
                index += next_size;
                if next == '\r' && text[index..].starts_with('\n') {
                    index += 1;
                }
                continue;
            }
            if next.is_ascii_hexdigit() {
                let mut value = 0_u32;
                let mut digits = 0;
                while index < text.len() && digits < 6 {
                    let digit = text.as_bytes()[index] as char;
                    let Some(hex) = digit.to_digit(16) else {
                        break;
                    };
                    value = value * 16 + hex;
                    index += 1;
                    digits += 1;
                }
                if index < text.len()
                    && matches!(text.as_bytes()[index], b' ' | b'\t' | b'\n' | b'\r' | 0x0C)
                {
                    if text.as_bytes()[index] == b'\r' && text[index..].starts_with("\r\n") {
                        index += 1;
                    }
                    index += 1;
                }
                out.push(char::from_u32(value).unwrap_or('\u{FFFD}'));
                continue;
            }
            out.push(next);
            index += next_size;
            continue;
        }
        out.push(character);
        index += size;
    }
    None
}

/// Reports whether `text` starts with `prefix`, ignoring ASCII case.
fn starts_with_ci(text: &str, prefix: &str) -> bool {
    text.len() >= prefix.len()
        && text
            .as_bytes()
            .get(..prefix.len())
            .is_some_and(|head| head.eq_ignore_ascii_case(prefix.as_bytes()))
}

/// Reads one attribute of an element, ignoring ASCII case in HTML.
fn attribute<'a>(document: &'a Document, node: NodeId, name: &str) -> Option<&'a str> {
    let element = document.node(node)?.as_element()?;
    element
        .attributes()
        .iter()
        .find(|attribute| attribute.name().eq_ignore_ascii_case(name))
        .map(|attribute| attribute.value())
}
