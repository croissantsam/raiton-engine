//! CSS string, function-call and attribute scanning.

use zip_dom::{Document, NodeId};

pub(super) fn read_string(text: &str, start: usize) -> Option<(String, usize)> {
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

/// Reads a whole CSS string value, or returns `None` when it is not one.
pub(super) fn read_whole_string(value: &str) -> Option<String> {
    if !value.starts_with(['"', '\'']) {
        return None;
    }
    let (decoded, end) = read_string(value, 0)?;
    (end == value.len()).then_some(decoded)
}

/// Reads a function call `name(...)` at `start` and returns its inside text.
pub(super) fn read_call(text: &str, start: usize, name: &str) -> Option<(String, usize)> {
    let mut index = start + name.len();
    let mut depth = 1_i32;
    let mut quote = None;
    let body_start = index;
    while index < text.len() {
        let character = text[index..].chars().next()?;
        let size = character.len_utf8();
        if let Some(active) = quote {
            if character == '\\' {
                index += size;
                if index < text.len() {
                    index += text[index..].chars().next()?.len_utf8();
                }
                continue;
            }
            if character == active {
                quote = None;
            }
            index += size;
            continue;
        }
        match character {
            '"' | '\'' => quote = Some(character),
            '(' => depth += 1,
            ')' => {
                depth -= 1;
                if depth == 0 {
                    return Some((text[body_start..index].to_owned(), index + size));
                }
            }
            _ => {}
        }
        index += size;
    }
    None
}

/// Splits function arguments at top-level commas.
pub(super) fn split_arguments(text: &str) -> Vec<String> {
    let mut out = Vec::new();
    let mut start = 0;
    let mut depth = 0_i32;
    let mut quote = None;
    let mut index = 0;
    while index < text.len() {
        let Some(character) = text[index..].chars().next() else {
            break;
        };
        let size = character.len_utf8();
        if let Some(active) = quote {
            if character == '\\' {
                index += size;
                if index < text.len() && text[index..].chars().next().is_some() {
                    index += text[index..].chars().next().map_or(0, char::len_utf8);
                }
                continue;
            }
            if character == active {
                quote = None;
            }
            index += size;
            continue;
        }
        match character {
            '"' | '\'' => quote = Some(character),
            '(' => depth += 1,
            ')' => depth -= 1,
            ',' if depth == 0 => {
                out.push(text[start..index].to_owned());
                start = index + size;
            }
            _ => {}
        }
        index += size;
    }
    out.push(text[start..].to_owned());
    out
}

/// Reports whether `text` starts with `prefix`, ignoring ASCII case.
pub(super) fn starts_with_ci(text: &str, prefix: &str) -> bool {
    text.len() >= prefix.len()
        && text
            .as_bytes()
            .get(..prefix.len())
            .is_some_and(|head| head.eq_ignore_ascii_case(prefix.as_bytes()))
}

/// Reads one attribute of an element, ignoring ASCII case.
pub(super) fn attribute<'a>(document: &'a Document, node: NodeId, name: &str) -> Option<&'a str> {
    let element = document.node(node)?.as_element()?;
    let ignore_case = document.root_of(node).is_some_and(|root| {
        document.is_html_document(root) && !xhtml_serialization(document, root)
    });
    element
        .attributes()
        .iter()
        .find(|attribute| {
            if ignore_case {
                attribute.name().eq_ignore_ascii_case(name)
            } else {
                attribute.name() == name
            }
        })
        .map(|attribute| attribute.value())
}

/// Reports whether a document root carries the XHTML namespace declaration, so
/// attribute names in `attr()` compare case sensitively.
fn xhtml_serialization(document: &Document, root: NodeId) -> bool {
    let Some(root) = document.node(root) else {
        return false;
    };
    root.children().iter().any(|child| {
        document.node(*child).is_some_and(|node| {
            node.data().as_element().is_some_and(|element| {
                element.attributes().iter().any(|attribute| {
                    attribute.name().eq_ignore_ascii_case("xmlns")
                        && attribute.value() == "http://www.w3.org/1999/xhtml"
                })
            })
        })
    })
}
