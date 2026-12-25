//! `srcset` and `sizes` selection for responsive images.

use std::collections::HashMap;

use zip_dom::Document;

/// Reports whether the document has an `img` with a `srcset` attribute.
pub(super) fn uses_srcset(document: &Document) -> bool {
    let mut stack = vec![document.root()];
    while let Some(node) = stack.pop() {
        let Some(current) = document.node(node) else {
            continue;
        };
        if let Some(element) = current.as_element()
            && element.qualified_name().eq_ignore_ascii_case("img")
            && element.attributes().iter().any(|attribute| {
                attribute.name().eq_ignore_ascii_case("srcset")
                    && !attribute.value().trim().is_empty()
            })
        {
            return true;
        }
        stack.extend(current.children().iter().copied());
    }
    false
}

/// Chooses the `srcset` candidate of every `img` at the device scale, writes it
/// into the copied document's `src` attribute, and records its density.
pub(super) fn apply_srcset(
    document: &mut Document,
    scale: f32,
    viewport_width: u32,
    densities: &mut HashMap<String, f32>,
) {
    let mut images = Vec::new();
    let mut stack = vec![document.root()];
    while let Some(node) = stack.pop() {
        let Some(current) = document.node(node) else {
            continue;
        };
        if let Some(element) = current.as_element()
            && element.qualified_name().eq_ignore_ascii_case("img")
        {
            let mut src = None;
            let mut srcset = None;
            let mut sizes = None;
            for attribute in element.attributes() {
                let name = attribute.name();
                if name.eq_ignore_ascii_case("src") {
                    src = Some(attribute.value().trim().to_owned());
                } else if name.eq_ignore_ascii_case("srcset") {
                    srcset = Some(attribute.value().to_owned());
                } else if name.eq_ignore_ascii_case("sizes") {
                    sizes = Some(attribute.value().to_owned());
                }
            }
            images.push((node, src, srcset, sizes));
        }
        stack.extend(current.children().iter().copied());
    }
    for (node, src, srcset, sizes) in images {
        let Some(srcset) = srcset.as_deref() else {
            continue;
        };
        if srcset.trim().is_empty() {
            continue;
        }
        if let Some((url, density)) = choose_source(
            src.as_deref(),
            srcset,
            sizes.as_deref(),
            scale,
            viewport_width,
        ) {
            let _ = document.set_attribute_preserving_case(node, "src", &url);
            densities.insert(url, density);
        }
    }
}

/// One parsed `srcset` candidate.
struct Candidate {
    url: String,
    density: Option<f32>,
    width: Option<u32>,
}

/// Parses `srcset` entries with `x` or `w` descriptors.
fn parse_srcset(text: &str) -> Vec<Candidate> {
    let mut candidates = Vec::new();
    for entry in text.split(',') {
        let mut words = entry.split_whitespace();
        let Some(url) = words.next() else {
            continue;
        };
        let descriptor = words.next();
        let mut candidate = Candidate {
            url: url.to_owned(),
            density: None,
            width: None,
        };
        match descriptor {
            None => candidate.density = Some(1.0),
            Some(value) => {
                let lower = value.to_ascii_lowercase();
                if let Some(number) = lower.strip_suffix('x') {
                    match number.trim().parse::<f32>() {
                        Ok(density) if density > 0.0 => candidate.density = Some(density),
                        _ => continue,
                    }
                } else if let Some(number) = lower.strip_suffix('w') {
                    match number.trim().parse::<u32>() {
                        Ok(width) if width > 0 => candidate.width = Some(width),
                        _ => continue,
                    }
                } else {
                    continue;
                }
            }
        }
        candidates.push(candidate);
    }
    candidates
}

/// Picks the candidate that best fits the device scale.
fn choose_source(
    src: Option<&str>,
    srcset: &str,
    sizes: Option<&str>,
    scale: f32,
    viewport_width: u32,
) -> Option<(String, f32)> {
    let candidates = parse_srcset(srcset);
    if candidates.is_empty() {
        return src.map(|url| (url.to_owned(), 1.0));
    }
    let has_widths = candidates.iter().any(|candidate| candidate.width.is_some());
    if has_widths {
        let slot = sizes
            .and_then(|value| pick_size(value, viewport_width))
            .unwrap_or(viewport_width as f32)
            .max(1.0);
        let target = slot * scale.max(0.5);
        let mut best: Option<&Candidate> = None;
        for candidate in candidates
            .iter()
            .filter(|candidate| candidate.width.is_some())
        {
            let width = candidate.width.unwrap_or(0) as f32;
            match best {
                None => best = Some(candidate),
                Some(current) => {
                    let current_width = current.width.unwrap_or(0) as f32;
                    let better = if current_width >= target {
                        width >= target && width < current_width
                    } else {
                        width > current_width
                    };
                    if better {
                        best = Some(candidate);
                    }
                }
            }
        }
        if let Some(candidate) = best {
            let width = candidate.width.unwrap_or(1) as f32;
            return Some((candidate.url.clone(), (width / slot).max(0.01)));
        }
    }
    let mut best: Option<&Candidate> = None;
    for candidate in candidates
        .iter()
        .filter(|candidate| candidate.density.is_some())
    {
        let density = candidate.density.unwrap_or(1.0);
        match best {
            None => best = Some(candidate),
            Some(current) => {
                let current_density = current.density.unwrap_or(1.0);
                let better = if current_density >= scale {
                    density >= scale && density < current_density
                } else {
                    density > current_density
                };
                if better {
                    best = Some(candidate);
                }
            }
        }
    }
    if let Some(candidate) = best {
        return Some((candidate.url.clone(), candidate.density.unwrap_or(1.0)));
    }
    src.map(|url| (url.to_owned(), 1.0))
}

/// Picks the `sizes` slot width in CSS pixels for a viewport width.
fn pick_size(sizes: &str, viewport_width: u32) -> Option<f32> {
    let viewport = viewport_width as f32;
    let mut fallback = None;
    for entry in sizes.split(',') {
        let entry = entry.trim();
        if entry.is_empty() {
            continue;
        }
        let (condition, value) = if let Some(rest) = entry.strip_prefix('(') {
            let Some(close) = rest.find(')') else {
                continue;
            };
            let condition = &rest[..close];
            let value = rest[close + 1..].trim();
            (Some(condition), value)
        } else {
            (None, entry)
        };
        let length = value.split_whitespace().next().unwrap_or("").trim();
        let lower = length.to_ascii_lowercase();
        let slot = if let Some(px) = lower.strip_suffix("px") {
            px.trim().parse::<f32>().ok()
        } else if let Some(vw) = lower.strip_suffix("vw") {
            vw.trim()
                .parse::<f32>()
                .ok()
                .map(|value| value * viewport / 100.0)
        } else {
            None
        };
        let Some(slot) = slot else {
            continue;
        };
        match condition {
            None => {
                fallback = Some(slot);
                break;
            }
            Some(condition) if media_matches(condition, viewport) => return Some(slot),
            Some(_) => {}
        }
    }
    fallback
}

/// Evaluates the simple `(min-width: Npx)` and `(max-width: Npx)` queries.
fn media_matches(condition: &str, viewport: f32) -> bool {
    let lower = condition.to_ascii_lowercase();
    let Some((name, value)) = lower.split_once(':') else {
        return true;
    };
    let value = value.trim();
    let Some(px) = value.strip_suffix("px") else {
        return true;
    };
    let Ok(limit) = px.trim().parse::<f32>() else {
        return true;
    };
    match name.trim() {
        "min-width" => viewport >= limit,
        "max-width" => viewport <= limit,
        _ => true,
    }
}
