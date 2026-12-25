//! Background image tiles of a box.

use super::link_params::augment_svg_url;
use crate::*;
use std::collections::HashMap;
use zip_style::{ComputedStyle, PropertyId};

/// Registers one URL in the layout URL list and returns its index.
pub(super) fn register_url(url: String, urls: &mut Vec<String>) -> u32 {
    if let Some(index) = urls.iter().position(|existing| existing == &url) {
        return index as u32;
    }
    urls.push(url);
    (urls.len().saturating_sub(1)) as u32
}

/// The property slots and box geometry of one background image layer.
pub(crate) struct BackgroundLayer {
    /// Property that names the image.
    pub(crate) image: PropertyId,
    /// Property that names the repeat mode.
    pub(crate) repeat: PropertyId,
    /// Property that names the position.
    pub(crate) position: PropertyId,
    /// Property that names the size.
    pub(crate) size: PropertyId,
    /// Property that names the clip area.
    pub(crate) clip: PropertyId,
    /// Property that names the positioning area.
    pub(crate) origin: PropertyId,
    /// Property that names the attachment mode; `None` for a mask layer.
    pub(crate) attachment: Option<PropertyId>,
    /// Left edge of the box.
    pub(crate) x: f32,
    /// Top edge of the box.
    pub(crate) y: f32,
    /// Width of the box.
    pub(crate) width: f32,
    /// Height of the box.
    pub(crate) height: f32,
    /// Frame of the box, as left, top, right, bottom.
    pub(crate) frame: [f32; 4],
    /// Corner radius of the box.
    pub(crate) radius: f32,
    /// Shape of the corners of the box.
    pub(crate) corner_shape: CornerShape,
}

/// Reads one background image layer of a box.
pub(crate) fn background_layer(
    style: Option<&ComputedStyle<'_>>,
    layer: BackgroundLayer,
    image_sizes: &HashMap<String, ImageSize>,
    image_urls: &mut Vec<String>,
) -> Option<ImageLayer> {
    let BackgroundLayer {
        image,
        repeat,
        position,
        size,
        clip,
        origin,
        attachment,
        x,
        y,
        width,
        height,
        frame,
        radius,
        corner_shape,
    } = layer;
    let style = style?;
    let (url, modifiers, resolution) = layer_url(style.get(image), 0)?;
    let mut intrinsic = *image_sizes.get(&url)?;
    if resolution > 0.0 && (resolution - 1.0).abs() > 1e-6 {
        intrinsic.width = (intrinsic.width as f32 / resolution).round() as u32;
        intrinsic.height = (intrinsic.height as f32 / resolution).round() as u32;
    }
    if intrinsic.width == 0 || intrinsic.height == 0 {
        return None;
    }
    let url = augment_svg_url(Some(style), &url, &modifiers);
    let resource = register_url(url, image_urls);
    let font = font_size_px(style);
    let (border, _) = border(Some(style));
    let repeat = style.get(repeat).trim();
    let position = style.get(position).trim();
    let size = style.get(size).trim();
    let clip = style.get(clip).trim();
    let attachment = attachment.map_or("", |property| style.get(property).trim());
    let origin = if attachment.eq_ignore_ascii_case("fixed") {
        "border-box"
    } else {
        style.get(origin).trim()
    };
    let area = clip_area(style, x, y, width, height, border, origin);
    let clip_rect = clip_area(style, x, y, width, height, border, clip);
    let area_width = (area[2] - area[0]).max(0.0);
    let area_height = (area[3] - area[1]).max(0.0);
    let (image_width, image_height) = intrinsic_axes(&intrinsic, area_width, area_height);
    let (tile_width, tile_height) = image_tile_size(
        image_width,
        image_height,
        intrinsic.ratio,
        size,
        area_width,
        area_height,
        font,
    );
    let mut tile_width = tile_width.min(1_000_000.0);
    let mut tile_height = tile_height.min(1_000_000.0);
    let (repeat_x, repeat_y) = repeat_axes(repeat);
    let round_x = repeat_axis(repeat, 0).eq_ignore_ascii_case("round");
    let round_y = repeat_axis(repeat, 1).eq_ignore_ascii_case("round");
    if round_x && tile_width > 0.0 && area_width > 0.0 {
        let count = (area_width / tile_width).round().max(1.0);
        tile_width = area_width / count;
    }
    if round_y && tile_height > 0.0 && area_height > 0.0 {
        let count = (area_height / tile_height).round().max(1.0);
        tile_height = area_height / count;
    }
    let free_x = if round_x {
        0.0
    } else {
        area_width - tile_width
    };
    let free_y = if round_y {
        0.0
    } else {
        area_height - tile_height
    };
    let (across, down) = tile_offset(position, free_x, free_y, font);
    Some(ImageLayer {
        resource,
        x: area[0] + across,
        y: area[1] + down,
        width: tile_width,
        height: tile_height,
        repeat_x,
        repeat_y,
        clip: clip_rect,
        frame,
        radius,
        corner_shape,
        image_rendering: super::content::image_rendering(Some(style)),
    })
}

/// Returns the repeat keyword of one axis: across (`0`) or down (`1`).
///
/// One keyword applies to both axes; two keywords give the across word and
/// then the down word.
pub(crate) fn repeat_axis(repeat: &str, axis: usize) -> &str {
    let mut words = repeat.split_whitespace();
    let first = words.next().unwrap_or("repeat");
    match (words.next(), axis) {
        (Some(second), 1) => second,
        _ => first,
    }
}

/// Resolves the intrinsic axes of an image against the positioning area.
///
/// An SVG axis without a pixel dimension uses the positioning area size, or
/// the intrinsic ratio when the other axis is present.
fn intrinsic_axes(intrinsic: &ImageSize, area_width: f32, area_height: f32) -> (f32, f32) {
    let width = (!intrinsic.width_auto).then_some(intrinsic.width as f32);
    let height = (!intrinsic.height_auto).then_some(intrinsic.height as f32);
    let ratio = intrinsic.ratio;
    match (width, height) {
        (Some(width), Some(height)) => (width, height),
        (Some(width), None) => (
            width,
            ratio.map_or(area_height.max(1.0), |ratio| width / ratio),
        ),
        (None, Some(height)) => (
            ratio.map_or(area_width.max(1.0), |ratio| height * ratio),
            height,
        ),
        (None, None) => match ratio {
            Some(ratio) => {
                let across = area_width / ratio;
                if across <= area_height {
                    (area_width.max(1.0), across.max(1.0))
                } else {
                    (area_height * ratio, area_height.max(1.0))
                }
            }
            None => (area_width.max(1.0), area_height.max(1.0)),
        },
    }
}

/// Returns the tile size of a background image from `background-size`.
fn image_tile_size(
    image_width: f32,
    image_height: f32,
    ratio: Option<f32>,
    size: &str,
    area_width: f32,
    area_height: f32,
    font: f32,
) -> (f32, f32) {
    let words: Vec<&str> = size.split_whitespace().collect();
    let first = words.first().copied().unwrap_or("auto");
    let second = words.get(1).copied().unwrap_or("auto");
    if first.eq_ignore_ascii_case("cover") || first.eq_ignore_ascii_case("contain") {
        let Some(ratio) = ratio.filter(|ratio| *ratio > 0.0) else {
            return (area_width.max(0.0), area_height.max(0.0));
        };
        let area_ratio = area_width / area_height.max(f32::EPSILON);
        let wider = area_ratio > ratio;
        let fit_height = if first.eq_ignore_ascii_case("cover") {
            !wider
        } else {
            wider
        };
        if fit_height {
            return (area_height * ratio, area_height);
        }
        return (area_width, area_width / ratio);
    }
    let width = image_extent(first, area_width, font);
    let height = image_extent(second, area_height, font);
    match (width, height) {
        (None, None) => (image_width, image_height),
        (Some(width), None) => (
            width,
            ratio.map_or(image_height, |ratio| width / ratio.max(f32::EPSILON)),
        ),
        (None, Some(height)) => (ratio.map_or(image_width, |ratio| height * ratio), height),
        (Some(width), Some(height)) => (width, height),
    }
}

/// Reads one side of `background-size`; `None` is `auto`.
fn image_extent(word: &str, area: f32, font: f32) -> Option<f32> {
    if word.eq_ignore_ascii_case("auto") {
        return None;
    }
    if let Some(percent) = word.strip_suffix('%') {
        return percent
            .trim()
            .parse::<f32>()
            .ok()
            .map(|value| area * value / 100.0);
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
