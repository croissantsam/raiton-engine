//! URL fragment handling for SVG image resources.

use super::{Crop, attr, matching_paren, parse_viewbox, set_attr};
use std::collections::HashMap;
use zip_dom::{Document, NodeId};

/// The effects of one decoded URL fragment on an SVG image document.
#[derive(Default)]
pub(super) struct Effects {
    /// Media fragment spatial clipping region, when one applies.
    pub(super) crop: Option<Crop>,
    /// Element id named by a fragment identifier.
    pub(super) target: Option<String>,
    /// Link parameters of a fragment directive.
    pub(super) params: HashMap<String, String>,
    /// Temporal media fragment time in seconds, when one applies.
    pub(super) time: Option<f64>,
}

/// Applies one decoded URL fragment to the document.
pub(super) fn apply_fragment(document: &mut Document, root: NodeId, fragment: &str) -> Effects {
    let mut effects = Effects::default();
    if fragment.is_empty() {
        return effects;
    }
    let (before, directive) = fragment.split_once(":~:").unwrap_or((fragment, ""));
    for part in directive.split('&') {
        if let Some((name, value)) = parse_param(part) {
            effects.params.insert(name, value);
        }
    }
    for part in before.split('&') {
        if let Some(value) = part.strip_prefix("t=")
            && let Some(time) = parse_media_time(value)
        {
            effects.time = Some(time);
        }
    }
    if before.is_empty() {
        return effects;
    }
    if before.starts_with("svgView(") {
        let open = "svgView(".len();
        let Some(close) = matching_paren(before, open - 1) else {
            return effects;
        };
        let rest = &before[close + 1..];
        if !rest.is_empty() {
            let Some(time) = rest.strip_prefix('&') else {
                return effects;
            };
            if time.split('&').any(|part| !part.starts_with("t=")) {
                return effects;
            }
        }
        let spec = &before[open..close];
        if !has_space_outside_parens(spec) {
            apply_svg_view(document, root, spec);
        }
        return effects;
    }
    let is_media = before
        .split('&')
        .any(|part| part.starts_with("xywh=") || part.starts_with("t="));
    if is_media {
        let mut crop = None;
        for part in before.split('&') {
            if part.is_empty() {
                effects.crop = None;
                return effects;
            }
            if part.starts_with("t=") {
                continue;
            }
            let Some(value) = part.strip_prefix("xywh=") else {
                // A bare name cannot be combined with a space segment.
                effects.crop = None;
                return effects;
            };
            crop = parse_xywh(value);
        }
        effects.crop = crop;
        return effects;
    }
    // A view name may be followed by a time segment.
    let mut name = before;
    if let Some((first, rest)) = before.split_once('&') {
        if rest
            .split('&')
            .any(|part| !part.is_empty() && !part.starts_with("t="))
        {
            return effects;
        }
        if first.starts_with("t=") {
            return effects;
        }
        name = first;
    }
    effects.target = Some(name.to_owned());
    if let Some(target) = document.find_by_id_of(document.root(), name) {
        let tag = document
            .element_name(target)
            .unwrap_or_default()
            .to_ascii_lowercase();
        if tag == "view" {
            if let Some(viewbox) = attr(document, target, "viewBox")
                && parse_viewbox(&viewbox).is_some()
            {
                set_attr(document, root, "viewBox", &viewbox);
            }
            if let Some(par) = attr(document, target, "preserveAspectRatio") {
                set_attr(document, root, "preserveAspectRatio", &par);
            }
        }
    }
    effects
}

/// Parses one temporal media fragment value, such as `npt:3,3.01`.
///
/// The start of the range is the frame time. Both plain seconds and an `npt:`
/// prefix are accepted; a colon form reads hours, minutes and seconds.
fn parse_media_time(value: &str) -> Option<f64> {
    let start = value.split(',').next()?.trim();
    let start = start.strip_prefix("npt:").unwrap_or(start).trim();
    if let Some((hours, rest)) = start.split_once(':') {
        let (minutes, seconds) = rest.split_once(':').unwrap_or(("0", rest));
        let hours = hours.parse::<f64>().ok()?;
        let minutes = minutes.parse::<f64>().ok()?;
        let seconds = seconds.parse::<f64>().ok()?;
        return Some(hours * 3600.0 + minutes * 60.0 + seconds);
    }
    start
        .parse::<f64>()
        .ok()
        .filter(|time| time.is_finite() && *time >= 0.0)
}

/// Applies the parameters of one `svgView(...)` specification.
fn apply_svg_view(document: &mut Document, root: NodeId, inner: &str) {
    for item in split_arguments(inner, ';') {
        let item = item.trim();
        let Some(open) = item.find('(') else {
            continue;
        };
        let Some(close) = item.rfind(')') else {
            continue;
        };
        let name = item[..open].trim();
        let value = item[open + 1..close].trim();
        if name.eq_ignore_ascii_case("viewBox") {
            if parse_viewbox(value).is_some() {
                set_attr(document, root, "viewBox", value);
            }
        } else if name.eq_ignore_ascii_case("preserveAspectRatio") {
            if !value.is_empty() {
                set_attr(document, root, "preserveAspectRatio", value);
            }
        } else if name.eq_ignore_ascii_case("transform") && !value.is_empty() {
            set_attr(document, root, "transform", value);
            set_attr(document, root, "transform-origin", "0 0");
        }
    }
}

/// Reads one `param(...)` link parameter.
fn parse_param(text: &str) -> Option<(String, String)> {
    let text = text.trim();
    let inner = text.strip_prefix("param(")?.strip_suffix(')')?.trim();
    let split = inner.find([':', ','])?;
    let head = inner[..split].trim();
    let value = inner[split + 1..].trim();
    let name = head.split_whitespace().next()?;
    if !name.starts_with("--") || value.is_empty() {
        return None;
    }
    let typed = head[name.len()..].trim();
    let value = if typed.starts_with('<') && typed.ends_with('>') {
        typed_valid_value(typed, value)?
    } else {
        value.to_owned()
    };
    Some((name.to_owned(), value))
}

/// Validates a typed link parameter value and resolves `currentcolor`.
fn typed_valid_value(typed: &str, value: &str) -> Option<String> {
    match typed.to_ascii_lowercase().as_str() {
        "<color>" => {
            let lower = value.to_ascii_lowercase();
            if lower == "currentcolor" {
                return Some(value.to_owned());
            }
            if value.starts_with('#')
                || lower.starts_with("rgb(")
                || lower.starts_with("rgba(")
                || lower.starts_with("hsl(")
                || lower.starts_with("hsla(")
            {
                return Some(value.to_owned());
            }
            // Named colors contain only letters and are not empty.
            let named = !value.is_empty()
                && value
                    .chars()
                    .all(|character| character.is_ascii_alphabetic());
            named.then(|| value.to_owned())
        }
        _ => Some(value.to_owned()),
    }
}

/// Reports whether whitespace occurs outside the nested parentheses.
fn has_space_outside_parens(text: &str) -> bool {
    let mut depth = 0_i32;
    for character in text.chars() {
        match character {
            '(' => depth += 1,
            ')' => depth -= 1,
            _ if depth == 0 && character.is_whitespace() => return true,
            _ => {}
        }
    }
    false
}

/// Splits one argument list at a separator outside parentheses.
fn split_arguments(text: &str, separator: char) -> Vec<&str> {
    let mut parts = Vec::new();
    let mut depth = 0_i32;
    let mut start = 0;
    for (index, character) in text.char_indices() {
        match character {
            '(' => depth += 1,
            ')' => depth -= 1,
            _ if character == separator && depth == 0 => {
                parts.push(&text[start..index]);
                start = index + character.len_utf8();
            }
            _ => {}
        }
    }
    parts.push(&text[start..]);
    parts
}

/// Parses one `xywh=` media fragment spatial value.
fn parse_xywh(value: &str) -> Option<Crop> {
    let (percent, numbers_text) = if let Some(rest) = value.strip_prefix("percent:") {
        (true, rest)
    } else if let Some(rest) = value.strip_prefix("pixel:") {
        (false, rest)
    } else {
        (false, value)
    };
    let parts: Vec<&str> = numbers_text.split(',').collect();
    if parts.len() != 4 {
        return None;
    }
    let mut values = [0.0_f32; 4];
    for (index, part) in parts.iter().enumerate() {
        if part.is_empty() || !part.chars().all(|character| character.is_ascii_digit()) {
            return None;
        }
        let value = part.parse::<f32>().ok()?;
        if !value.is_finite() || value < 0.0 {
            return None;
        }
        values[index] = value;
    }
    let [x, y, width, height] = values;
    if width <= 0.0 || height <= 0.0 {
        return None;
    }
    if percent {
        if x + width > 100.0 || y + height > 100.0 {
            return None;
        }
        Some(Crop::Percent(values))
    } else {
        Some(Crop::Pixel(values))
    }
}
