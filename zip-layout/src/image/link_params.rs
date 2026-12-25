//! Link parameters and SVG URL augmentation of image resources.

use zip_style::{ComputedStyle, PropertyId};

/// One resolved layer URL, its link parameter modifiers and its resolution.
type LayerUrl = (String, Vec<(String, String)>, f32);

/// Reads the URL of one layer of an image property list.
///
/// Only a `url()` or `image-set()` layer is read here; a gradient layer
/// returns `None` and is painted by the gradient path. `layer` is the
/// zero-based index among the top-level comma separated layers.
pub(crate) fn layer_url(value: &str, layer: usize) -> Option<LayerUrl> {
    let mut depth = 0_i32;
    let mut quote: Option<char> = None;
    let mut start = 0_usize;
    let mut index = 0_usize;
    let mut found = None;
    for (offset, character) in value.char_indices() {
        if let Some(open) = quote {
            if character == open {
                quote = None;
            }
            continue;
        }
        match character {
            '\'' | '"' => quote = Some(character),
            '(' => depth += 1,
            ')' => depth -= 1,
            ',' if depth == 0 => {
                if index == layer {
                    found = value.get(start..offset);
                    break;
                }
                index += 1;
                start = offset + 1;
            }
            _ => {}
        }
    }
    if found.is_none() && index == layer {
        found = value.get(start..);
    }
    let part = found?.trim();
    let lower = part.to_ascii_lowercase();
    if lower.starts_with("image-set(") || lower.starts_with("-webkit-image-set(") {
        let (url, resolution) = super::image_set::pick(part)?;
        return Some((url, Vec::new(), resolution as f32));
    }
    let open = lower.find("url(")?;
    if open != 0 {
        return None;
    }
    let rest = part.get(4..)?;
    let trimmed = rest.trim_start();
    if let Some(quote) = trimmed.chars().next().filter(|c| *c == '\'' || *c == '"') {
        let inner = trimmed.get(1..)?;
        let close = inner.find(quote)?;
        let url = inner.get(..close)?.trim();
        if url.is_empty() {
            return None;
        }
        let after = inner.get(close + 1..)?.trim();
        let modifiers = after.strip_suffix(')').unwrap_or(after).trim();
        return Some((url.to_owned(), modifier_params(modifiers), 1.0));
    }
    let close = trimmed.rfind(')')?;
    let url = trimmed.get(..close)?.trim();
    (!url.is_empty()).then(|| (url.to_owned(), Vec::new(), 1.0))
}

/// Reads `param(...)` link parameter functions from one text.
fn parse_params_text(text: &str) -> Vec<(String, Option<String>, String)> {
    let lower = text.to_ascii_lowercase();
    let mut params = Vec::new();
    let mut start = 0;
    while let Some(offset) = lower.get(start..).and_then(|rest| rest.find("param(")) {
        let open = start + offset + 5;
        let Some(close) = matching_paren(text, open) else {
            break;
        };
        let inner = text.get(open + 1..close).unwrap_or("").trim();
        if let Some(entry) = parse_param_inner(inner) {
            params.push(entry);
        }
        start = close + 1;
    }
    params
}

/// Reads the name, optional type and value of one `param(...)` body.
fn parse_param_inner(inner: &str) -> Option<(String, Option<String>, String)> {
    let split = inner.find(':')?;
    let head = inner.get(..split)?.trim();
    let value = inner.get(split + 1..)?.trim();
    let mut words = head.split_whitespace();
    let name = words.next()?;
    if !name.starts_with("--") || name.len() <= 2 || value.is_empty() {
        return None;
    }
    let typed = words.collect::<Vec<_>>().join(" ");
    let typed = (!typed.is_empty()).then_some(typed);
    Some((name.to_owned(), typed, value.to_owned()))
}

/// Returns the index of the matching `)` for the `(` at `open`.
fn matching_paren(text: &str, open: usize) -> Option<usize> {
    let mut depth = 0_i32;
    let mut quote: Option<char> = None;
    for (offset, character) in text.get(open..)?.char_indices() {
        if let Some(active) = quote {
            if character == active {
                quote = None;
            }
            continue;
        }
        match character {
            '\'' | '"' => quote = Some(character),
            '(' => depth += 1,
            ')' => {
                depth -= 1;
                if depth == 0 {
                    return Some(open + offset);
                }
            }
            _ => {}
        }
    }
    None
}

/// Reports whether a URL names an SVG image resource.
fn is_svg_url(url: &str) -> bool {
    let path = url.split(['?', '#']).next().unwrap_or(url).trim();
    let lower = path.to_ascii_lowercase();
    lower.ends_with(".svg") || lower.starts_with("data:image/svg+xml")
}

/// Validates and resolves one typed parameter for one linking style.
fn resolve_typed(style: &ComputedStyle<'_>, typed: Option<&str>, value: &str) -> Option<String> {
    let Some(typed) = typed else {
        return Some(value.to_owned());
    };
    if !typed.eq_ignore_ascii_case("<color>") {
        return Some(value.to_owned());
    }
    if !zip_style::is_color(value) {
        return None;
    }
    if value.eq_ignore_ascii_case("currentcolor") {
        let resolved = style.get(PropertyId::Color).trim();
        if !resolved.is_empty() {
            return Some(resolved.to_owned());
        }
    }
    Some(value.to_owned())
}

/// Resolves the valid link parameters of one style for an SVG resource.
fn style_params(style: Option<&ComputedStyle<'_>>) -> Vec<(String, String)> {
    let Some(style) = style else {
        return Vec::new();
    };
    let value = style.get(PropertyId::LinkParameters).trim();
    if value.is_empty() || value.eq_ignore_ascii_case("none") {
        return Vec::new();
    }
    let mut params: Vec<(String, String)> = Vec::new();
    for (name, typed, raw) in parse_params_text(value) {
        let Some(resolved) = resolve_typed(style, typed.as_deref(), &raw) else {
            continue;
        };
        params.retain(|(existing, _)| existing != &name);
        params.push((name, resolved));
    }
    params
}

/// Converts URL function modifiers into untyped parameters.
fn modifier_params(text: &str) -> Vec<(String, String)> {
    let mut params: Vec<(String, String)> = Vec::new();
    for (name, typed, raw) in parse_params_text(text) {
        if typed.is_some() && !resolve_typed_dummy(typed.as_deref(), &raw) {
            continue;
        }
        params.retain(|(existing, _)| existing != &name);
        params.push((name, raw));
    }
    params
}

/// Reports whether a typed modifier value is valid without a linking style.
fn resolve_typed_dummy(typed: Option<&str>, value: &str) -> bool {
    match typed {
        Some(typed) if typed.eq_ignore_ascii_case("<color>") => zip_style::is_color(value),
        _ => true,
    }
}

/// Adds link parameter functions from the style and URL modifiers to one
/// SVG URL, leaving parameters already in the URL fragment in front.
pub(crate) fn augment_svg_url(
    style: Option<&ComputedStyle<'_>>,
    url: &str,
    modifiers: &[(String, String)],
) -> String {
    if !is_svg_url(url) {
        return url.to_owned();
    }
    let existing_directive = url
        .split_once(":~:")
        .map(|(_, directive)| directive)
        .unwrap_or("");
    let mut existing_names = Vec::new();
    for part in existing_directive.split('&') {
        let part = part.trim();
        if let Some(inner) = part.strip_prefix("param(") {
            let inner = inner.strip_suffix(')').unwrap_or(inner);
            if let Some(head) = inner.split(':').next()
                && let Some(name) = head.split_whitespace().next()
            {
                existing_names.push(name.to_owned());
            }
        }
    }
    let modifier_names: Vec<String> = modifiers.iter().map(|(name, _)| name.clone()).collect();
    let mut params = style_params(style);
    params.retain(|(name, _)| !existing_names.contains(name) && !modifier_names.contains(name));
    for (name, value) in modifiers {
        params.retain(|(existing, _)| existing != name);
        params.push((name.clone(), value.clone()));
    }
    if params.is_empty() {
        return url.to_owned();
    }
    let directive = params
        .iter()
        .map(|(name, value)| format!("param({name}: {value})"))
        .collect::<Vec<_>>()
        .join("&");
    if url.contains(":~:") {
        if url.ends_with('&') || url.ends_with(":~:") {
            format!("{url}{directive}")
        } else {
            format!("{url}&{directive}")
        }
    } else {
        format!("{url}#:~:{directive}")
    }
}
