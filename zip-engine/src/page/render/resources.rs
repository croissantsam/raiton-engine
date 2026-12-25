//! Image targets, CSS resource scanning and font-face descriptors.

use std::collections::HashMap;

use zip_dom::{Document, NodeId};
use zip_layout::Layout;

/// Returns a CSS pixel length in device pixels, rounded to a whole pixel.
pub(super) fn scaled_dim(length: u32, scale: f32) -> u32 {
    ((length as f32) * scale).round().max(1.0) as u32
}

/// Resolves one resource URL against the page URL when it is relative.
pub(super) fn resolve_resource(base: Option<&str>, raw: &str) -> String {
    let raw = raw.trim();
    if raw.starts_with("data:") {
        return raw.to_owned();
    }
    let Some(base) = base.filter(|base| !base.is_empty()) else {
        return raw.to_owned();
    };
    zip_net::Url::parse_with_base(Some(base), raw)
        .map_or_else(|_| raw.to_owned(), |url| url.as_str().to_owned())
}

/// Returns the painted pixel size of each SVG image URL in one layout, in
/// device pixels.
/// One SVG image rasterization target.
///
/// `url` is the source URL of the resource. `lookup` is the key the painter
/// uses in the image map: the URL itself for a block image, and a key that
/// includes the size and `preserveAspectRatio` for an SVG `<image>` shape, so
/// two shapes of the same resource with different fit settings do not share
/// one raster.
pub(super) struct ImageTarget {
    pub(super) url: String,
    pub(super) lookup: String,
    pub(super) width: u32,
    pub(super) height: u32,
    pub(super) preserve: Option<String>,
}

pub(super) fn image_targets(layout: &mut Layout, scale: f32) -> Vec<ImageTarget> {
    let urls = layout.image_urls();
    let mut blocks: HashMap<String, (u32, u32)> = HashMap::new();
    let record = |layer: Option<&zip_layout::ImageLayer>,
                  urls: &[String],
                  targets: &mut HashMap<String, (u32, u32)>| {
        let Some(layer) = layer else {
            return;
        };
        let Some(url) = urls.get(layer.resource as usize) else {
            return;
        };
        let width = (layer.width * scale).ceil().clamp(1.0, 8192.0) as u32;
        let height = (layer.height * scale).ceil().clamp(1.0, 8192.0) as u32;
        let entry = targets.entry(url.clone()).or_insert((width, height));
        if u64::from(width) * u64::from(height) > u64::from(entry.0) * u64::from(entry.1) {
            *entry = (width, height);
        }
    };
    if let Some(root) = layout.root().as_ref() {
        record(root.background_image.as_ref(), urls, &mut blocks);
        record(root.background_image2.as_ref(), urls, &mut blocks);
        record(root.content_image.as_ref(), urls, &mut blocks);
    }
    if let Some(body) = layout.body().as_ref() {
        record(body.background_image.as_ref(), urls, &mut blocks);
        record(body.background_image2.as_ref(), urls, &mut blocks);
        record(body.content_image.as_ref(), urls, &mut blocks);
    }
    for block in layout.children() {
        record(block.background_image.as_ref(), urls, &mut blocks);
        record(block.background_image2.as_ref(), urls, &mut blocks);
        record(block.content_image.as_ref(), urls, &mut blocks);
    }
    let mut out: Vec<ImageTarget> = blocks
        .into_iter()
        .map(|(url, (width, height))| ImageTarget {
            lookup: url.clone(),
            url,
            width,
            height,
            preserve: None,
        })
        .collect();
    let mut seen: HashMap<String, ()> = HashMap::new();
    let mut registered: Vec<String> = Vec::new();
    for shape in layout.svg_shapes_mut() {
        let Some(image) = &mut shape.image else {
            continue;
        };
        let mut min = [f32::INFINITY, f32::INFINITY];
        let mut max = [f32::NEG_INFINITY, f32::NEG_INFINITY];
        for corner in &image.corners {
            min[0] = min[0].min(corner[0]);
            min[1] = min[1].min(corner[1]);
            max[0] = max[0].max(corner[0]);
            max[1] = max[1].max(corner[1]);
        }
        if max[0] <= min[0] || max[1] <= min[1] {
            continue;
        }
        let width = ((max[0] - min[0]) * scale).ceil().clamp(1.0, 8192.0) as u32;
        let height = ((max[1] - min[1]) * scale).ceil().clamp(1.0, 8192.0) as u32;
        let url = image.url.clone();
        let preserve = image.preserve.clone();
        let lookup = format!("{url}#{width}x{height}@{preserve}");
        image.url = lookup.clone();
        if seen.insert(lookup.clone(), ()).is_none() {
            registered.push(lookup.clone());
            out.push(ImageTarget {
                url,
                lookup,
                width,
                height,
                preserve: Some(preserve),
            });
        }
    }
    // The painter finds an embedded image by its variant key in the image URL
    // list, so register every key that a shape now names.
    for lookup in registered {
        layout.register_image_url(&lookup);
    }
    out
}

/// Collects the image URLs and CSS texts of one document subtree.
pub(super) fn collect_resources(
    document: &Document,
    node: NodeId,
    urls: &mut Vec<String>,
    styles: &mut Vec<String>,
) {
    let Some(current) = document.node(node) else {
        return;
    };
    if let Some(element) = current.as_element() {
        let tag = element.qualified_name();
        let is_image = tag.eq_ignore_ascii_case("img");
        let is_svg_image = tag.eq_ignore_ascii_case("image");
        let is_style = tag.eq_ignore_ascii_case("style");
        for attribute in element.attributes() {
            if is_image && attribute.name().eq_ignore_ascii_case("src") {
                let value = attribute.value().trim();
                if !value.is_empty() {
                    urls.push(value.to_owned());
                }
            }
            if is_svg_image && attribute.name().eq_ignore_ascii_case("href") {
                let value = attribute.value().trim();
                if !value.is_empty() {
                    urls.push(value.to_owned());
                }
            }
            if attribute.name().eq_ignore_ascii_case("style") {
                styles.push(attribute.value().to_owned());
            }
        }
        if is_style {
            let mut text = String::new();
            for child in current.children() {
                if let Some(data) = document.node(*child).and_then(|node| node.data().as_text()) {
                    text.push_str(data);
                }
            }
            styles.push(text);
        }
    }
    let children: Vec<NodeId> = current.children().to_vec();
    for child in children {
        collect_resources(document, child, urls, styles);
    }
}

/// Returns every URL written in CSS `url()` functions, in source order.
pub(super) fn css_urls(css: &str) -> Vec<String> {
    let lower = css.to_ascii_lowercase();
    let mut urls = Vec::new();
    let mut start = 0;
    while let Some(offset) = lower.get(start..).and_then(|rest| rest.find("url(")) {
        let open = start + offset + 4;
        let Some(rest) = css.get(open..) else {
            break;
        };
        let trimmed = rest.trim_start();
        let consumed = rest.len() - trimmed.len();
        let (url, length) = match trimmed.chars().next() {
            Some(quote @ ('\'' | '"')) => {
                let inner = &trimmed[1..];
                match inner.find(quote) {
                    Some(close) => (&inner[..close], 1 + close + 1),
                    None => (inner, 1 + inner.len()),
                }
            }
            _ => match trimmed.find(')') {
                Some(close) => (&trimmed[..close], close),
                None => (trimmed, trimmed.len()),
            },
        };
        let url = url.trim();
        if !url.is_empty() {
            urls.push(url.to_owned());
        }
        start = open + consumed + length + 1;
        if start >= css.len() {
            break;
        }
    }
    urls
}

/// Returns the family name, URL and descriptors of each `@font-face` rule.
#[allow(clippy::type_complexity)]
pub(super) fn font_faces(
    css: &str,
) -> Vec<(String, String, Option<u16>, Option<bool>, Option<bool>)> {
    let lower = css.to_ascii_lowercase();
    let mut faces = Vec::new();
    let mut start = 0;
    while let Some(offset) = lower.get(start..).and_then(|rest| rest.find("@font-face")) {
        let at = start + offset;
        let Some(open) = lower
            .get(at..)
            .and_then(|rest| rest.find('{'))
            .map(|i| at + i)
        else {
            break;
        };
        let mut depth = 0_i32;
        let mut end = None;
        for (index, character) in lower[open..].char_indices() {
            match character {
                '{' => depth += 1,
                '}' => {
                    depth -= 1;
                    if depth == 0 {
                        end = Some(open + index);
                        break;
                    }
                }
                _ => {}
            }
        }
        let Some(end) = end else {
            break;
        };
        let body = css.get(open + 1..end).unwrap_or("");
        let body_lower = body.to_ascii_lowercase();
        if let Some(family_at) = body_lower.find("font-family") {
            let rest = body.get(family_at + "font-family".len()..).unwrap_or("");
            if let Some((_, value)) = rest.split_once(':') {
                let family = value
                    .split([';', '}'])
                    .next()
                    .unwrap_or("")
                    .trim()
                    .trim_matches(['"', '\''])
                    .trim()
                    .to_owned();
                if let Some(url) = css_urls(body).into_iter().next() {
                    let weight = parse_font_weight_descriptor(body);
                    let (italic, oblique) = parse_font_style_descriptor(body);
                    faces.push((family, url, weight, italic, oblique));
                }
            }
        }
        start = end + 1;
        if start >= css.len() {
            break;
        }
    }
    faces
}

/// Parses a `font-weight` descriptor from an `@font-face` body.
fn parse_font_weight_descriptor(body: &str) -> Option<u16> {
    let lower = body.to_ascii_lowercase();
    let at = lower.find("font-weight")?;
    let rest = body.get(at + "font-weight".len()..)?;
    let value = rest.split_once(':')?.1;
    let value = value.split([';', '}']).next()?.trim();
    if value.eq_ignore_ascii_case("bold") {
        return Some(700);
    }
    if value.eq_ignore_ascii_case("normal") {
        return Some(400);
    }
    value.split_whitespace().next()?.parse::<u16>().ok()
}

/// Parses a `font-style` descriptor from an `@font-face` body.
fn parse_font_style_descriptor(body: &str) -> (Option<bool>, Option<bool>) {
    let lower = body.to_ascii_lowercase();
    let Some(at) = lower.find("font-style") else {
        return (None, None);
    };
    let Some(rest) = body.get(at + "font-style".len()..) else {
        return (None, None);
    };
    let Some((_, value)) = rest.split_once(':') else {
        return (None, None);
    };
    let value = value
        .split([';', '}'])
        .next()
        .unwrap_or("")
        .trim()
        .to_ascii_lowercase();
    if value.starts_with("italic") {
        (Some(true), Some(false))
    } else if value.starts_with("oblique") {
        (Some(false), Some(true))
    } else if value.starts_with("normal") {
        (Some(false), Some(false))
    } else {
        (None, None)
    }
}

/// Converts a decoded pixel size to CSS pixels for a density.
pub(super) fn css_size(pixels: u32, density: f32) -> u32 {
    let scaled = (pixels as f32 / density).round();
    if scaled.is_finite() && scaled >= 1.0 {
        scaled as u32
    } else {
        pixels.max(1)
    }
}

/// A 64-bit content hash (FNV-1a) used as the shared image cache key.
pub(super) fn content_hash(bytes: &[u8]) -> u64 {
    let mut hash = 0xcbf2_9ce4_8422_2325_u64;
    for byte in bytes {
        hash ^= u64::from(*byte);
        hash = hash.wrapping_mul(0x0000_0100_0000_01b3);
    }
    hash
}
