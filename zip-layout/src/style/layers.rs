//! Repeated background layer reads of a computed style.

use super::border;
use crate::color;
use crate::*;
use zip_style::{ComputedStyle, PropertyId};

pub(crate) fn layer(
    style: Option<&ComputedStyle<'_>>,
    x: f32,
    y: f32,
    width: f32,
    height: f32,
) -> Option<Background> {
    let style = style?;
    let clip_all = style.get(PropertyId::BackgroundClip).trim();
    if let Some(layer) = layer_from(
        style,
        LayerSource {
            image: style.get(PropertyId::BackgroundImage),
            repeat: style.get(PropertyId::BackgroundRepeat).trim(),
            position: style.get(PropertyId::BackgroundPosition).trim(),
            size: style.get(PropertyId::BackgroundSize).trim(),
            clip: clip_piece(clip_all, 0),
            origin: style.get(PropertyId::BackgroundOrigin).trim(),
            x,
            y,
            width,
            height,
        },
    ) {
        return Some(layer);
    }
    // A plain color also follows `background-clip`; it uses the value of the
    // bottom-most background image layer.
    let layers = style
        .get(PropertyId::BackgroundImage)
        .split(',')
        .filter(|part| !part.trim().is_empty())
        .count()
        .max(1);
    let clip = clip_piece(clip_all, layers - 1);
    if clip.is_empty() || clip.eq_ignore_ascii_case("border-box") {
        return None;
    }
    let (border, _) = border(Some(style));
    let clip_rect = clip_area(style, x, y, width, height, border, clip);
    Some(Background {
        x: clip_rect[0],
        y: clip_rect[1],
        width: 0.0,
        height: 0.0,
        repeat_x: false,
        repeat_y: false,
        clip: clip_rect,
    })
}

/// Reads the repeated background layer of the second gradient.
pub(crate) fn layer2(
    style: Option<&ComputedStyle<'_>>,
    x: f32,
    y: f32,
    width: f32,
    height: f32,
) -> Option<Background> {
    let style = style?;
    layer_from(
        style,
        LayerSource {
            image: style.get(PropertyId::BackgroundImage2),
            repeat: style.get(PropertyId::BackgroundRepeat2).trim(),
            position: style.get(PropertyId::BackgroundPosition2).trim(),
            size: style.get(PropertyId::BackgroundSize2).trim(),
            clip: clip_piece(style.get(PropertyId::BackgroundClip2).trim(), 0),
            origin: style.get(PropertyId::BackgroundOrigin2).trim(),
            x,
            y,
            width,
            height,
        },
    )
}

/// Returns one comma-separated value of a background layer property.
fn clip_piece(text: &str, index: usize) -> &str {
    let mut parts = text
        .split(',')
        .map(str::trim)
        .filter(|part| !part.is_empty());
    let first = parts.next().unwrap_or("");
    if index == 0 {
        return first;
    }
    let mut chosen = first;
    for (position, part) in parts.enumerate() {
        if position + 1 == index {
            chosen = part;
        }
    }
    chosen
}

/// The values and box of one repeated background layer.
struct LayerSource<'a> {
    /// The `background-image` value.
    image: &'a str,
    /// The `background-repeat` value.
    repeat: &'a str,
    /// The `background-position` value.
    position: &'a str,
    /// The `background-size` value.
    size: &'a str,
    /// The `background-clip` value.
    clip: &'a str,
    /// The `background-origin` value.
    origin: &'a str,
    /// Left edge of the box.
    x: f32,
    /// Top edge of the box.
    y: f32,
    /// Width of the box.
    width: f32,
    /// Height of the box.
    height: f32,
}

/// Reads one repeated background layer from its four layer properties.
fn layer_from(style: &ComputedStyle<'_>, source: LayerSource<'_>) -> Option<Background> {
    let LayerSource {
        image,
        repeat,
        position,
        size,
        clip,
        origin,
        x,
        y,
        width,
        height,
    } = source;
    let font = font_size_px(style);
    let line_height = {
        let declared = style.get(PropertyId::LineHeight).trim();
        let parsed = if declared.eq_ignore_ascii_case("normal") || declared.is_empty() {
            None
        } else if let Ok(factor) = declared.parse::<f32>() {
            Some(font * factor)
        } else if let Some(percent) = declared.strip_suffix('%') {
            percent
                .trim()
                .parse::<f32>()
                .ok()
                .map(|value| font * value / 100.0)
        } else if let Some(em) = declared.strip_suffix("em") {
            em.trim().parse::<f32>().ok().map(|value| font * value)
        } else {
            declared
                .strip_suffix("px")
                .and_then(|value| value.trim().parse::<f32>().ok())
        };
        parsed
            .filter(|value| value.is_finite() && *value > 0.0)
            .unwrap_or(font * 1.2)
    };
    let context = color::GradientContext {
        font,
        line_height,
        current: color::parse(style.get(PropertyId::Color)),
    };
    color::parse_gradient_with(image, width, height, context)?;
    if repeat.eq_ignore_ascii_case("repeat")
        && (position.is_empty() || position == "0% 0%")
        && size.eq_ignore_ascii_case("auto")
        && clip.eq_ignore_ascii_case("border-box")
    {
        return None;
    }
    let (border, _) = border(Some(style));
    let clip = if clip.is_empty() { "border-box" } else { clip };
    let origin = if origin.is_empty() {
        "padding-box"
    } else {
        origin
    };
    let area = clip_area(style, x, y, width, height, border, origin);
    let clip_rect = clip_area(style, x, y, width, height, border, clip);
    let area_width = (area[2] - area[0]).max(0.0);
    let area_height = (area[3] - area[1]).max(0.0);
    let (mut tile_width, mut tile_height) = tile_size(size, area_width, area_height, font);
    let (repeat_x, repeat_y) = repeat_axes(repeat);
    let round_x = crate::image::background::repeat_axis(repeat, 0).eq_ignore_ascii_case("round");
    let round_y = crate::image::background::repeat_axis(repeat, 1).eq_ignore_ascii_case("round");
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
    Some(Background {
        x: area[0] + across,
        y: area[1] + down,
        width: tile_width,
        height: tile_height,
        repeat_x,
        repeat_y,
        clip: clip_rect,
    })
}

/// Returns the area that `background-clip` keeps: the border box, the padding
/// box or the content box, as `left`, `top`, `right`, `bottom`.
pub(crate) fn clip_area(
    style: &ComputedStyle<'_>,
    x: f32,
    y: f32,
    width: f32,
    height: f32,
    border: f32,
    clip: &str,
) -> [f32; 4] {
    let padding = |property: PropertyId| length_px(Some(style), property, width).unwrap_or(0.0);
    let side = |property: PropertyId, fallback: f32| {
        length_px(Some(style), property, width).unwrap_or(fallback)
    };
    let borders = [
        side(PropertyId::BorderLeftWidth, border),
        side(PropertyId::BorderTopWidth, border),
        side(PropertyId::BorderRightWidth, border),
        side(PropertyId::BorderBottomWidth, border),
    ];
    let inset = if clip.eq_ignore_ascii_case("content-box") || clip.eq_ignore_ascii_case("fill-box")
    {
        [
            borders[0] + padding(PropertyId::PaddingLeft),
            borders[1] + padding(PropertyId::PaddingTop),
            borders[2] + padding(PropertyId::PaddingRight),
            borders[3] + padding(PropertyId::PaddingBottom),
        ]
    } else if clip.eq_ignore_ascii_case("padding-box") {
        borders
    } else {
        [0.0, 0.0, 0.0, 0.0]
    };
    [
        x + inset[0],
        y + inset[1],
        x + width - inset[2],
        y + height - inset[3],
    ]
}

/// Returns the size of one tile from `background-size`.
fn tile_size(size: &str, area_width: f32, area_height: f32, font: f32) -> (f32, f32) {
    let mut words = size.split_whitespace();
    let first = words.next().unwrap_or("auto");
    let second = words.next().unwrap_or("auto");
    let width = extent(first, area_width, font);
    let height = if second.eq_ignore_ascii_case("auto") && first.eq_ignore_ascii_case("auto") {
        area_height
    } else {
        extent(second, area_height, font)
    };
    (width.max(0.0), height.max(0.0))
}

/// Returns one axis of a tile size, where `auto`, `cover` and `contain` fill.
fn extent(word: &str, area: f32, font: f32) -> f32 {
    if let Some(percent) = word.strip_suffix('%') {
        return percent
            .trim()
            .parse::<f32>()
            .map_or(area, |value| area * value / 100.0);
    }
    if let Some(length) = Length::read(word, font) {
        return length.resolve(area).unwrap_or(area);
    }
    area
}

/// Returns the offset of the first tile inside its area, from
/// `background-position`, where a percentage places the free space.
pub(crate) fn tile_offset(position: &str, free_x: f32, free_y: f32, font: f32) -> (f32, f32) {
    let words: Vec<&str> = position.split_whitespace().collect();
    if let Some(offset) = edge_offset(&words, free_x, free_y, font) {
        return offset;
    }
    let first = words.first().copied().unwrap_or("0%");
    let second = words.get(1).copied();
    let vertical = first.eq_ignore_ascii_case("top") || first.eq_ignore_ascii_case("bottom");
    match second {
        Some(second) if vertical => (
            place(second, free_x, font).unwrap_or(0.0),
            place(first, free_y, font).unwrap_or(0.0),
        ),
        Some(second) => (
            place(first, free_x, font).unwrap_or(0.0),
            place(second, free_y, font).unwrap_or(0.0),
        ),
        None if vertical => (free_x / 2.0, place(first, free_y, font).unwrap_or(0.0)),
        None => (place(first, free_x, font).unwrap_or(0.0), free_y / 2.0),
    }
}

/// Reads the three- and four-word form of a position such as
/// `right 20% bottom 70%`, where an edge keyword carries an offset.
fn edge_offset(words: &[&str], free_x: f32, free_y: f32, font: f32) -> Option<(f32, f32)> {
    if words.len() < 3 || words.len() > 4 {
        return None;
    }
    let edge = |word: &str| -> Option<(bool, bool)> {
        if word.eq_ignore_ascii_case("left") {
            Some((false, false))
        } else if word.eq_ignore_ascii_case("right") {
            Some((false, true))
        } else if word.eq_ignore_ascii_case("top") {
            Some((true, false))
        } else if word.eq_ignore_ascii_case("bottom") {
            Some((true, true))
        } else {
            None
        }
    };
    let value = |word: &str, free: f32| -> Option<f32> {
        if let Some(percent) = word.strip_suffix('%') {
            return percent
                .trim()
                .parse::<f32>()
                .ok()
                .map(|value| free * value / 100.0);
        }
        Length::read(word, font).and_then(|length| length.resolve(free))
    };
    let mut horizontal: Option<f32> = None;
    let mut vertical: Option<f32> = None;
    let mut index = 0;
    while index < words.len() {
        if words[index].eq_ignore_ascii_case("center") {
            // `center` gives the middle free space on the axis that is still
            // open: `left 50px center` centres vertically.
            if horizontal.is_none() {
                horizontal = Some(free_x / 2.0);
            } else if vertical.is_none() {
                vertical = Some(free_y / 2.0);
            } else {
                return None;
            }
            index += 1;
            continue;
        }
        let (is_vertical, from_end) = edge(words[index])?;
        let offset = if let Some(next) = words.get(index + 1).filter(|next| edge(next).is_none()) {
            index += 2;
            value(next, if is_vertical { free_y } else { free_x })?
        } else {
            index += 1;
            0.0
        };
        let placed = if from_end {
            (if is_vertical { free_y } else { free_x }) - offset
        } else {
            offset
        };
        if is_vertical {
            vertical = Some(placed);
        } else {
            horizontal = Some(placed);
        }
    }
    Some((
        horizontal.unwrap_or(free_x / 2.0),
        vertical.unwrap_or(free_y / 2.0),
    ))
}

/// Returns one offset of a tile from one `background-position` word.
fn place(word: &str, free: f32, font: f32) -> Option<f32> {
    if word.eq_ignore_ascii_case("left") || word.eq_ignore_ascii_case("top") {
        return Some(0.0);
    }
    if word.eq_ignore_ascii_case("center") {
        return Some(free / 2.0);
    }
    if word.eq_ignore_ascii_case("right") || word.eq_ignore_ascii_case("bottom") {
        return Some(free);
    }
    if let Some(percent) = word.strip_suffix('%') {
        return percent
            .trim()
            .parse::<f32>()
            .ok()
            .map(|value| free * value / 100.0);
    }
    Length::read(word, font).and_then(|length| length.resolve(free))
}

/// Returns whether a tile repeats across and down, from `background-repeat`.
///
/// `space` and `round` repeat like `repeat`: this slice puts the tiles edge to
/// edge and does not spread the leftover space.
pub(crate) fn repeat_axes(repeat: &str) -> (bool, bool) {
    let mut words = repeat.split_whitespace();
    let first = words.next().unwrap_or("repeat");
    let second = words.next();
    if let Some(second) = second {
        return (repeats(first), repeats(second));
    }
    if first.eq_ignore_ascii_case("no-repeat") {
        (false, false)
    } else if first.eq_ignore_ascii_case("repeat-x") {
        (true, false)
    } else if first.eq_ignore_ascii_case("repeat-y") {
        (false, true)
    } else {
        (true, true)
    }
}

/// Reports whether one word of `background-repeat` repeats its axis.
fn repeats(word: &str) -> bool {
    !word.eq_ignore_ascii_case("no-repeat")
}
