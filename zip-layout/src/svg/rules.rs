//! Stylesheet rule collection and the style map of one SVG element.

use super::Rule;
use super::selectors::matches_shadow;
use std::collections::HashMap;
use zip_dom::{Document, NodeId};

/// Collects the style rules of the document's `<style>` elements.
pub(super) fn collect_rules(document: &Document) -> Vec<Rule> {
    let mut rules = Vec::new();
    let mut stack = vec![document.root()];
    while let Some(node) = stack.pop() {
        let Some(current) = document.node(node) else {
            continue;
        };
        if document
            .element_name(node)
            .is_some_and(|name| name.eq_ignore_ascii_case("style"))
            && let Some(text) = document.text_content(node)
        {
            rules.extend(parse_rules(&text));
        }
        for child in current.children().iter().rev() {
            stack.push(*child);
        }
    }
    rules
}

/// Parses the qualified rules of one stylesheet text.
fn parse_rules(css: &str) -> Vec<Rule> {
    let css = strip_comments(css);
    let bytes = css.as_bytes();
    let mut rules = Vec::new();
    let mut pos = 0;
    while pos < bytes.len() {
        while pos < bytes.len() && bytes[pos].is_ascii_whitespace() {
            pos += 1;
        }
        if pos >= bytes.len() {
            break;
        }
        if bytes[pos] == b'@' {
            if let Some(semicolon) = css[pos..].find(';') {
                let before = css[pos..pos + semicolon].find('{');
                if before.is_none() {
                    pos += semicolon + 1;
                    continue;
                }
            }
        }
        let Some(open) = css[pos..].find('{').map(|offset| pos + offset) else {
            break;
        };
        let prelude = css[pos..open].trim();
        let mut depth = 1;
        let mut cursor = open + 1;
        while cursor < bytes.len() && depth > 0 {
            match bytes[cursor] {
                b'{' => depth += 1,
                b'}' => depth -= 1,
                _ => {}
            }
            cursor += 1;
        }
        let body_end = cursor.saturating_sub(1).max(open + 1);
        let body = &css[open + 1..body_end.min(css.len())];
        pos = cursor;
        if prelude.is_empty() || prelude.starts_with('@') {
            continue;
        }
        let selectors: Vec<String> = prelude
            .split(',')
            .map(|selector| selector.trim().to_owned())
            .filter(|selector| !selector.is_empty())
            .collect();
        let declarations = parse_declarations(body);
        if !selectors.is_empty() && !declarations.is_empty() {
            rules.push(Rule {
                selectors,
                declarations,
            });
        }
    }
    rules
}

/// Removes CSS comments from a stylesheet text.
fn strip_comments(css: &str) -> String {
    let mut out = String::with_capacity(css.len());
    let mut rest = css;
    while let Some(open) = rest.find("/*") {
        out.push_str(&rest[..open]);
        let Some(close) = rest[open + 2..].find("*/") else {
            return out;
        };
        rest = &rest[open + 2 + close + 2..];
    }
    out.push_str(rest);
    out
}

/// Parses one declaration block into lowercased names and trimmed values.
fn parse_declarations(body: &str) -> Vec<(String, String)> {
    let mut declarations = Vec::new();
    for part in body.split(';') {
        let Some((name, value)) = part.split_once(':') else {
            continue;
        };
        let name = name.trim().to_ascii_lowercase();
        let value = value.trim();
        if name.is_empty() || value.is_empty() {
            continue;
        }
        declarations.push((name, value.to_owned()));
    }
    declarations
}

/// Resolves the style map of one element from inheritance, attributes, sheets
/// and the `style` attribute, in that order.
pub(super) fn style_of(
    document: &Document,
    node: NodeId,
    rules: &[Rule],
    parent: Option<&HashMap<String, String>>,
    shadow_root: Option<NodeId>,
) -> HashMap<String, String> {
    const INHERITED: [&str; 27] = [
        "fill",
        "fill-opacity",
        "stroke",
        "stroke-width",
        "stroke-opacity",
        "stroke-linecap",
        "stroke-linejoin",
        "stroke-miterlimit",
        "stroke-dasharray",
        "stroke-dashoffset",
        "font-size",
        "font-size-adjust",
        "font-family",
        "letter-spacing",
        "word-spacing",
        "text-anchor",
        "dominant-baseline",
        "writing-mode",
        "text-decoration",
        "color",
        "visibility",
        "marker",
        "marker-start",
        "marker-mid",
        "marker-end",
        "white-space",
        "direction",
    ];
    let mut map = HashMap::new();
    if let Some(parent) = parent {
        for key in INHERITED {
            if let Some(value) = parent.get(key) {
                map.insert(key.to_owned(), value.clone());
            }
        }
    }
    if let Some(element) = document
        .node(node)
        .and_then(|node| node.data().as_element())
    {
        for attribute in element.attributes() {
            let name = attribute.name().to_ascii_lowercase();
            if name == "marker" {
                continue;
            }
            if name == "href"
                && attribute
                    .prefix()
                    .is_some_and(|prefix| prefix.eq_ignore_ascii_case("xlink"))
                && map.contains_key("href")
            {
                continue;
            }
            map.insert(name, attribute.value().to_owned());
        }
    }
    for rule in rules {
        let matched = rule
            .selectors
            .iter()
            .any(|selector| matches_shadow(document, node, selector, shadow_root).unwrap_or(false));
        if matched {
            for (name, value) in &rule.declarations {
                map.insert(name.clone(), value.clone());
            }
        }
    }
    if let Some(inline) = map.get("style").cloned() {
        for (name, value) in parse_declarations(&inline) {
            map.insert(name, value);
        }
    }
    apply_static_sets(document, node, &mut map);
    super::apply_animations(node, &mut map);
    resolve_custom_properties(&mut map);
    map
}

/// Applies the `<set>` animations that are active at time zero.
///
/// A `<set>` without a `begin` starts at zero. A host that runs the SMIL engine
/// sends the final animated values already; this fallback covers trees that the
/// engine never sees as page DOM, such as an external SVG resource copied into
/// the document for `<use>`.
fn apply_static_sets(document: &Document, node: NodeId, map: &mut HashMap<String, String>) {
    let Some(current) = document.node(node) else {
        return;
    };
    let id = current.data().as_element().and_then(|element| {
        element
            .attributes()
            .iter()
            .find(|attribute| attribute.name().eq_ignore_ascii_case("id"))
            .map(|attribute| attribute.value().to_owned())
    });
    let mut candidates: Vec<(NodeId, bool)> = current
        .children()
        .iter()
        .map(|child| (*child, true))
        .collect();
    if let Some(parent) = current.parent()
        && let Some(element) = document.node(parent)
    {
        for sibling in element.children() {
            if *sibling != node {
                candidates.push((*sibling, false));
            }
        }
    }
    for (candidate, direct) in candidates {
        let Some(element) = document
            .node(candidate)
            .and_then(|current| current.data().as_element())
        else {
            continue;
        };
        if !element.name().eq_ignore_ascii_case("set") {
            continue;
        }
        let attribute = |name: &str| {
            element
                .attributes()
                .iter()
                .find(|attribute| {
                    attribute.name().eq_ignore_ascii_case(name)
                        && (name != "href"
                            || attribute
                                .prefix()
                                .is_none_or(|prefix| !prefix.eq_ignore_ascii_case("xlink")))
                })
                .map(|attribute| attribute.value())
        };
        let href = attribute("href").or_else(|| {
            element
                .attributes()
                .iter()
                .find(|attribute| {
                    attribute.name().eq_ignore_ascii_case("href")
                        && attribute
                            .prefix()
                            .is_some_and(|prefix| prefix.eq_ignore_ascii_case("xlink"))
                })
                .map(|attribute| attribute.value())
        });
        let target_ok = match href.map(str::trim) {
            Some(href) => {
                let Some(fragment) = href.strip_prefix('#') else {
                    continue;
                };
                let Some(id) = id.as_deref() else {
                    continue;
                };
                fragment == id
            }
            None => direct,
        };
        if !target_ok {
            continue;
        }
        let begins_at_zero = match attribute("begin").map(str::trim) {
            None | Some("") => true,
            Some(begin) => begin
                .trim_end_matches('s')
                .parse::<f32>()
                .is_ok_and(|value| value == 0.0),
        };
        if !begins_at_zero {
            continue;
        }
        let Some(name) = attribute("attributeName").map(str::trim) else {
            continue;
        };
        let Some(value) = attribute("to") else {
            continue;
        };
        if !name.is_empty() {
            map.insert(name.to_ascii_lowercase(), value.to_owned());
        }
    }
}

/// Replaces `var(--name)` references in style values with custom properties.
fn resolve_custom_properties(map: &mut HashMap<String, String>) {
    for _ in 0..4 {
        let snapshot = map.clone();
        let mut changed = false;
        for (key, value) in map.iter_mut() {
            if let Some(resolved) = resolve_var(value, &snapshot) {
                let invalid_geometry = matches!(
                    key.as_str(),
                    "x" | "y"
                        | "width"
                        | "height"
                        | "rx"
                        | "ry"
                        | "cx"
                        | "cy"
                        | "x1"
                        | "y1"
                        | "x2"
                        | "y2"
                        | "stroke-width"
                        | "font-size"
                ) && {
                    let trimmed = resolved.trim();
                    trimmed.parse::<f32>().is_ok_and(|number| number != 0.0)
                };
                *value = if invalid_geometry {
                    String::new()
                } else {
                    resolved
                };
                changed = true;
            }
        }
        if !changed {
            break;
        }
    }
}

/// Resolves every `var()` function of one value.
fn resolve_var(text: &str, map: &HashMap<String, String>) -> Option<String> {
    let mut out = String::with_capacity(text.len());
    let mut pos = 0;
    let mut changed = false;
    while let Some(offset) = text[pos..].find("var(") {
        let start = pos + offset;
        let open = start + 3;
        let mut depth = 0_i32;
        let mut close = None;
        for (offset, character) in text[open..].char_indices() {
            match character {
                '(' => depth += 1,
                ')' => {
                    depth -= 1;
                    if depth == 0 {
                        close = Some(open + offset);
                        break;
                    }
                }
                _ => {}
            }
        }
        let close = close?;
        out.push_str(&text[pos..start]);
        let inner = &text[open + 1..close];
        let (name, fallback) = inner.split_once(',').unwrap_or((inner, ""));
        let name = name.trim();
        let value = map
            .get(name)
            .cloned()
            .unwrap_or_else(|| fallback.trim().to_owned());
        out.push_str(&value);
        changed = true;
        pos = close + 1;
    }
    out.push_str(&text[pos..]);
    changed.then_some(out)
}
