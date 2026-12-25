//! Replaced `img` content and object-fit placement.

use super::background::register_url;
use super::link_params::augment_svg_url;
use crate::*;
use zip_style::{ComputedStyle, PropertyId};

/// Reads the URL of an `img` element from its `src` attribute.
pub(crate) fn image_source(document: &Document, node: NodeId) -> Option<String> {
    document
        .node(node)
        .and_then(|current| current.as_element())
        .and_then(|element| {
            element
                .attributes()
                .iter()
                .find(|attribute| attribute.name().eq_ignore_ascii_case("src"))
                .map(|attribute| attribute.value().trim().to_owned())
        })
        .filter(|url| !url.is_empty())
}

/// The image and box of one content image layer.
pub(crate) struct ContentImage {
    /// Content box as left, top, right, bottom.
    pub(crate) content: [f32; 4],
    /// Decoded intrinsic size of the image.
    pub(crate) intrinsic: (u32, u32),
    /// URL of the image.
    pub(crate) url: String,
    /// Frame of the box, as left, top, right, bottom.
    pub(crate) frame: [f32; 4],
    /// Corner radius of the box.
    pub(crate) radius: f32,
    /// Shape of the corners of the box.
    pub(crate) corner_shape: CornerShape,
}

/// Builds the content image layer of an `img` element.
///
/// `content` is the content box, and `intrinsic` is the decoded image size in
/// image pixels. `object-fit` and `object-position` place the image inside it.
pub(crate) fn content_layer(
    style: Option<&ComputedStyle<'_>>,
    image: ContentImage,
    image_urls: &mut Vec<String>,
) -> Option<ImageLayer> {
    let ContentImage {
        content,
        intrinsic,
        url,
        frame,
        radius,
        corner_shape,
    } = image;
    if intrinsic.0 == 0 || intrinsic.1 == 0 {
        return None;
    }
    let url = augment_svg_url(style, &url, &[]);
    let resource = register_url(url, image_urls);
    let [left, top, width, height] = content;
    let width = width.max(0.0);
    let height = height.max(0.0);
    if width <= 0.0 || height <= 0.0 {
        return None;
    }
    let image_width = intrinsic.0 as f32;
    let image_height = intrinsic.1 as f32;
    let fit = object_fit(style);
    let (mut drawn_width, mut drawn_height) = (width, height);
    match fit {
        ObjectFit::Fill => {}
        ObjectFit::Contain => {
            let scale = (width / image_width).min(height / image_height);
            drawn_width = image_width * scale;
            drawn_height = image_height * scale;
        }
        ObjectFit::Cover => {
            let scale = (width / image_width).max(height / image_height);
            drawn_width = image_width * scale;
            drawn_height = image_height * scale;
        }
        ObjectFit::None => {
            drawn_width = image_width;
            drawn_height = image_height;
        }
        ObjectFit::ScaleDown => {
            let scale = (width / image_width).min(height / image_height).min(1.0);
            drawn_width = image_width * scale;
            drawn_height = image_height * scale;
        }
    }
    let (across, down) = object_position(style, width - drawn_width, height - drawn_height);
    Some(ImageLayer {
        resource,
        x: left + across,
        y: top + down,
        width: drawn_width,
        height: drawn_height,
        repeat_x: false,
        repeat_y: false,
        clip: [left, top, left + width, top + height],
        frame,
        radius,
        corner_shape,
        image_rendering: image_rendering(style),
    })
}

/// Reads `image-rendering`.
///
/// `pixelated` and `crisp-edges` ask for nearest-neighbor sampling; every
/// other value keeps the smooth default.
pub(crate) fn image_rendering(style: Option<&ComputedStyle<'_>>) -> ImageRendering {
    let Some(style) = style else {
        return ImageRendering::Auto;
    };
    let text = style.get(PropertyId::ImageRendering).trim();
    if text.eq_ignore_ascii_case("pixelated") || text.eq_ignore_ascii_case("crisp-edges") {
        ImageRendering::Pixelated
    } else {
        ImageRendering::Auto
    }
}

/// Reads `object-fit`.
fn object_fit(style: Option<&ComputedStyle<'_>>) -> ObjectFit {
    let Some(style) = style else {
        return ObjectFit::Fill;
    };
    let text = style.get(PropertyId::ObjectFit).trim();
    if text.eq_ignore_ascii_case("contain") {
        ObjectFit::Contain
    } else if text.eq_ignore_ascii_case("cover") {
        ObjectFit::Cover
    } else if text.eq_ignore_ascii_case("none") {
        ObjectFit::None
    } else if text.eq_ignore_ascii_case("scale-down") {
        ObjectFit::ScaleDown
    } else {
        ObjectFit::Fill
    }
}

/// One axis of `object-position`: a fraction of the free space and an offset.
#[derive(Clone, Copy, Debug)]
struct Placement {
    fraction: f32,
    offset: f32,
}

impl Placement {
    fn resolve(self, free: f32) -> f32 {
        self.fraction * free + self.offset
    }
}

/// Reads `object-position` for free space `free_x` and `free_y`.
fn object_position(style: Option<&ComputedStyle<'_>>, free_x: f32, free_y: f32) -> (f32, f32) {
    let Some(style) = style else {
        return (free_x / 2.0, free_y / 2.0);
    };
    let text = style.get(PropertyId::ObjectPosition).trim();
    let font = font_size_px(style);
    let mut across: Option<Placement> = None;
    let mut down: Option<Placement> = None;
    let mut pending: Option<(bool, f32)> = None;
    for word in text.split_whitespace() {
        let lower = word.to_ascii_lowercase();
        if lower == "left" || lower == "right" {
            across = Some(Placement {
                fraction: if lower == "left" { 0.0 } else { 1.0 },
                offset: 0.0,
            });
            pending = Some((true, if lower == "left" { 1.0 } else { -1.0 }));
        } else if lower == "top" || lower == "bottom" {
            down = Some(Placement {
                fraction: if lower == "top" { 0.0 } else { 1.0 },
                offset: 0.0,
            });
            pending = Some((false, if lower == "top" { 1.0 } else { -1.0 }));
        } else if lower == "center" {
            if across.is_none() {
                across = Some(Placement {
                    fraction: 0.5,
                    offset: 0.0,
                });
            } else if down.is_none() {
                down = Some(Placement {
                    fraction: 0.5,
                    offset: 0.0,
                });
            }
            pending = None;
        } else if let Some(offset) = {
            let horizontal_slot = pending.map_or(across.is_none(), |(horizontal, _)| horizontal);
            let base = if horizontal_slot { free_x } else { free_y };
            if let Some(percent) = word.strip_suffix('%') {
                percent
                    .trim()
                    .parse::<f32>()
                    .ok()
                    .map(|value| base * value / 100.0)
            } else {
                position_length(word, base, font)
            }
        } {
            if let Some((horizontal, sign)) = pending.take() {
                let placement = if horizontal {
                    across.as_mut()
                } else {
                    down.as_mut()
                };
                if let Some(placement) = placement {
                    placement.offset = offset * sign;
                }
            } else if across.is_none() {
                across = Some(Placement {
                    fraction: 0.0,
                    offset,
                });
            } else if down.is_none() {
                down = Some(Placement {
                    fraction: 0.0,
                    offset,
                });
            }
        }
    }
    let across = across.unwrap_or(Placement {
        fraction: 0.5,
        offset: 0.0,
    });
    let down = down.unwrap_or(Placement {
        fraction: 0.5,
        offset: 0.0,
    });
    (across.resolve(free_x), down.resolve(free_y))
}

/// Reads one length or percentage of `object-position`.
fn position_length(word: &str, base: f32, font: f32) -> Option<f32> {
    if let Some(percent) = word.strip_suffix('%') {
        return percent
            .trim()
            .parse::<f32>()
            .ok()
            .map(|value| base * value / 100.0);
    }
    if let Some(pixels) = pixel(word) {
        return Some(pixels);
    }
    for (suffix, unit) in [("em", font), ("ch", font), ("rem", 16.0)] {
        if let Some(number) = word.strip_suffix(suffix) {
            return number.trim().parse::<f32>().ok().map(|value| value * unit);
        }
    }
    None
}
