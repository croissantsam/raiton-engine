//! Substitution of `env()` and `:target` in SVG image documents.

use super::matching_paren;
use std::collections::HashMap;
use zip_dom::Document;

/// Replaces every `env()` function in attributes and style text.
pub(super) fn substitute_env(document: &mut Document, params: &HashMap<String, String>) {
    let mut stack = vec![document.root()];
    let mut attribute_updates = Vec::new();
    let mut text_updates = Vec::new();
    while let Some(node) = stack.pop() {
        let (children, element) = match document.node(node) {
            Some(current) => (
                current.children().to_vec(),
                current.data().as_element().map(|element| {
                    element
                        .attributes()
                        .iter()
                        .map(|attribute| {
                            (attribute.name().to_owned(), attribute.value().to_owned())
                        })
                        .collect::<Vec<_>>()
                }),
            ),
            None => continue,
        };
        if let Some(attributes) = element {
            for (name, value) in attributes {
                if value.contains("env(")
                    && let Some(replaced) = resolve_env(&value, params)
                {
                    attribute_updates.push((node, name, replaced));
                }
            }
        }
        for child in &children {
            let Some(current) = document.node(*child) else {
                continue;
            };
            let Some(text) = current.data().as_text() else {
                continue;
            };
            if !text.contains("env(") {
                continue;
            }
            let in_style = current
                .parent()
                .and_then(|parent| document.element_name(parent))
                .is_some_and(|name| name.eq_ignore_ascii_case("style"));
            if in_style && let Some(replaced) = resolve_env(text, params) {
                text_updates.push((*child, replaced));
            }
        }
        stack.extend(children);
    }
    for (node, name, value) in attribute_updates {
        let _ = document.set_attribute_preserving_case(node, &name, &value);
    }
    for (node, value) in text_updates {
        let _ = document.set_character_data(node, &value);
    }
}

/// Resolves every `env()` function of one property value.
fn resolve_env(text: &str, params: &HashMap<String, String>) -> Option<String> {
    let mut out = String::with_capacity(text.len());
    let mut pos = 0;
    let mut changed = false;
    while let Some(offset) = text[pos..].find("env(") {
        let start = pos + offset;
        let open = start + 3;
        let close = matching_paren(text, open)?;
        out.push_str(&text[pos..start]);
        let inner = &text[open + 1..close];
        let (name, fallback) = inner.split_once(',').unwrap_or((inner, ""));
        let name = name.trim();
        let value = if let Some(value) = params.get(name) {
            value.clone()
        } else {
            fallback.trim().to_owned()
        };
        out.push_str(&value);
        changed = true;
        pos = close + 1;
    }
    out.push_str(&text[pos..]);
    changed.then_some(out)
}

/// Rewrites `:target` selectors to match the named fragment element.
pub(super) fn substitute_target(document: &mut Document, target: &str) {
    let selector = format!("#{}", escape_identifier(target));
    let mut updates = Vec::new();
    let mut stack = vec![document.root()];
    while let Some(node) = stack.pop() {
        let Some(current) = document.node(node) else {
            continue;
        };
        let children = current.children().to_vec();
        if let Some(text) = current.data().as_text()
            && current
                .parent()
                .and_then(|parent| document.element_name(parent))
                .is_some_and(|name| name.eq_ignore_ascii_case("style"))
            && text.contains(":target")
        {
            updates.push((node, text.replace(":target", &selector)));
        }
        stack.extend(children);
    }
    for (node, value) in updates {
        let _ = document.set_character_data(node, &value);
    }
}

/// Escapes one id for a `#id` selector.
fn escape_identifier(id: &str) -> String {
    let mut out = String::with_capacity(id.len());
    for (index, character) in id.chars().enumerate() {
        if character.is_ascii_alphanumeric() || character == '-' || character == '_' {
            out.push(character);
        } else if index == 0 && character.is_ascii_digit() {
            out.push_str(&format!("\\3{} ", character));
        } else {
            out.push_str(&format!("\\{}", character as u32));
        }
    }
    out
}
