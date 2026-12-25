//! The style reads that turn a computed style into a box or a border.
//!
//! These helpers only read `zip-style`: a color, a gradient, a border, a corner
//! radius or the positioning scheme.

use crate::color;
use crate::offset::Place;
use crate::*;
use zip_style::{ComputedStyle, PropertyId};

mod borders;
mod contain;
mod layers;

pub(crate) use borders::{border, border_kind, border_sides, border_width, radius, uniform_border};
pub(crate) use contain::{contain_inline_width, contain_intrinsic_size};
pub(crate) use layers::{clip_area, layer, layer2, repeat_axes, tile_offset};

/// How one box takes part in the flow of its containing block.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum Scheme {
    /// In the flow, at its static position.
    Flow,
    /// In the flow, then shifted by its offsets.
    Relative,
    /// Out of the flow, placed against its containing block.
    Absolute,
}

/// Reads the `z-index` of a box. `auto` and an unreadable value give zero,
/// which paints in document order.
pub(crate) fn z_index(style: Option<&ComputedStyle<'_>>) -> i32 {
    style
        .and_then(|style| style.get(PropertyId::ZIndex).trim().parse().ok())
        .unwrap_or(0)
}

/// Reads the positioning scheme of a box.
///
/// `fixed` is absolute against the viewport, and `sticky` behaves as `static`
/// until a scroll moves it, which this slice does not have.
pub(crate) fn scheme(style: Option<&ComputedStyle<'_>>) -> Scheme {
    let Some(style) = style else {
        return Scheme::Flow;
    };
    let position = style.get(PropertyId::Position);
    if position.eq_ignore_ascii_case("relative") {
        Scheme::Relative
    } else if position.eq_ignore_ascii_case("absolute") || position.eq_ignore_ascii_case("fixed") {
        Scheme::Absolute
    } else {
        Scheme::Flow
    }
}

/// Reads the border style of a box, in the three forms the painter draws.
///
/// A style the painter does not draw yet, such as `double`, `groove` or
/// `inset`, keeps painting solid: the border box is right and the frame is an
/// approximation. `none` and `hidden` paint nothing, and `border` gives them a
/// zero width already.
pub(crate) fn clips(style: Option<&ComputedStyle<'_>>) -> bool {
    let Some(style) = style else {
        return false;
    };
    if !overflow_applies(style) {
        return false;
    }
    let across = style.get(PropertyId::Overflow);
    let down = style.get(PropertyId::OverflowY);
    clipping(across) || clipping_strict(down)
}

/// Reports whether a box clips its content vertically.
pub(crate) fn clips_y(style: Option<&ComputedStyle<'_>>) -> bool {
    let Some(style) = style else {
        return false;
    };
    if !overflow_applies(style) {
        return false;
    }
    let across = style.get(PropertyId::Overflow);
    let down = style.get(PropertyId::OverflowY);
    clipping(down) || clipping_strict(across)
}

/// Reports whether `overflow` applies to the box of this display value.
///
/// `overflow` does not apply to non-replaced inline boxes or to the internal
/// boxes of a table, so a declaration there changes nothing.
fn overflow_applies(style: &ComputedStyle<'_>) -> bool {
    let display = style.get(PropertyId::Display).trim();
    ![
        "inline",
        "table-column",
        "table-column-group",
        "table-row-group",
        "table-header-group",
        "table-footer-group",
        "table-row",
    ]
    .iter()
    .any(|name| display.eq_ignore_ascii_case(name))
}

/// Reports whether an overflow value turns the other axis into `auto`.
///
/// A non-visible value other than `clip` computes a visible value on the other
/// axis to `auto`, so that axis clips too; `clip` leaves the other axis alone.
fn clipping(text: &str) -> bool {
    !(text.is_empty() || text.eq_ignore_ascii_case("visible"))
}

/// Reports whether the value is `clip`, which does not force the other axis.
fn clipping_as_clip(text: &str) -> bool {
    text.trim().eq_ignore_ascii_case("clip")
}

/// Reports whether the value forces the other axis to `auto`.
fn clipping_strict(text: &str) -> bool {
    clipping(text) && !clipping_as_clip(text)
}

/// How `overflow-clip-margin` moves the clip edge of a box.
#[derive(Clone, Copy, Debug, PartialEq)]
pub(crate) enum ClipMargin {
    /// Clip at the padding box.
    PaddingBox,
    /// Clip at the border box.
    BorderBox,
    /// Clip at the content box.
    ContentBox,
    /// Clip at the padding box, expanded outward by a length.
    Length(f32),
}

/// Reads the visual box and length of `overflow-clip-margin`.
pub(crate) fn clip_margin(style: Option<&ComputedStyle<'_>>) -> ClipMargin {
    let Some(style) = style else {
        return ClipMargin::PaddingBox;
    };
    // A scroll container clips at its padding box; the margin does not apply.
    let scroll =
        |text: &str| text.eq_ignore_ascii_case("scroll") || text.eq_ignore_ascii_case("auto");
    if scroll(style.get(PropertyId::Overflow)) || scroll(style.get(PropertyId::OverflowY)) {
        return ClipMargin::PaddingBox;
    }
    let text = style.get(PropertyId::OverflowClipMargin);
    let mut margin = ClipMargin::PaddingBox;
    for word in text.split_whitespace() {
        if word.eq_ignore_ascii_case("border-box") {
            margin = ClipMargin::BorderBox;
        } else if word.eq_ignore_ascii_case("content-box") {
            margin = ClipMargin::ContentBox;
        } else if word.eq_ignore_ascii_case("padding-box") {
            margin = ClipMargin::PaddingBox;
        } else if let Some(pixels) = pixel(word) {
            margin = ClipMargin::Length(pixels);
        }
    }
    margin
}

/// The box whose clip rectangle is built.
pub(crate) struct ClipBox {
    /// Left edge of the box.
    pub(crate) x: f32,
    /// Top edge of the box.
    pub(crate) y: f32,
    /// Width of the box.
    pub(crate) width: f32,
    /// Height of the box.
    pub(crate) height: f32,
    /// Border widths: top, right, bottom, left.
    pub(crate) border: [f32; 4],
    /// Padding widths: top, right, bottom, left.
    pub(crate) padding: [f32; 4],
}

/// Returns the clip rectangle of a box, in viewport pixels.
pub(crate) fn clip_box(style: Option<&ComputedStyle<'_>>, area: ClipBox) -> [f32; 4] {
    let ClipBox {
        x,
        y,
        width,
        height,
        border,
        padding,
    } = area;
    let [padding_top, padding_right, padding_bottom, padding_left] = padding;
    let [border_top, border_right, border_bottom, border_left] = border;
    match clip_margin(style) {
        ClipMargin::BorderBox => [x, y, x + width, y + height],
        ClipMargin::ContentBox => [
            x + border_left + padding_left,
            y + border_top + padding_top,
            x + width - border_right - padding_right,
            y + height - border_bottom - padding_bottom,
        ],
        ClipMargin::PaddingBox => [
            x + border_left,
            y + border_top,
            x + width - border_right,
            y + height - border_bottom,
        ],
        ClipMargin::Length(length) => [
            x + border_left - length,
            y + border_top - length,
            x + width - border_right + length,
            y + height - border_bottom + length,
        ],
    }
}

/// Reads the 2D transform of a box at one place.
///
/// The matrix of `transform` is in `transform.rs` and the matrix of
/// `offset-path` is in `offset.rs`; CSS applies the offset first, so this
/// helper composes the two into the one matrix the painter applies.
pub(crate) fn transform(style: Option<&ComputedStyle<'_>>, place: Place) -> Option<Transform> {
    let style = style?;
    let base = crate::transform::of(Some(style), place.width, place.height);
    let moved = crate::offset::of(style, place);
    match (base, moved) {
        (None, None) => None,
        (Some(base), None) => Some(base),
        (None, Some(moved)) => Some(moved),
        (Some(base), Some(moved)) => Some(compose(base, moved)),
    }
}

/// Returns `outer` after `inner`, both with their pivots already applied.
///
/// Two matrices pivoted on the same point compose as the pivot of their
/// product, which is what CSS asks for when a box carries a `transform` and an
/// `offset-path` together.
fn compose(outer: Transform, inner: Transform) -> Transform {
    Transform {
        a: outer.a * inner.a + outer.c * inner.b,
        b: outer.b * inner.a + outer.d * inner.b,
        c: outer.a * inner.c + outer.c * inner.d,
        d: outer.b * inner.c + outer.d * inner.d,
        e: outer.a * inner.e + outer.c * inner.f + outer.e,
        f: outer.b * inner.e + outer.d * inner.f + outer.f,
        origin: outer.origin,
    }
}

/// Reads `color` of the element, the value `currentcolor` stands for.
///
/// The cascade keeps declarations as written, so a `color-mix()` or a relative
/// color that names `currentcolor` is resolved here against the `color` of the
/// element that carries the property, not the one that declared it.
fn element_color(style: &ComputedStyle<'_>) -> Option<[u8; 4]> {
    color::parse(style.get(PropertyId::Color))
}

/// Reads the declared background color of a box.
pub(crate) fn background(style: Option<&ComputedStyle<'_>>) -> Option<[u8; 4]> {
    let style = style?;
    color::parse_with(style.get(PropertyId::BackgroundColor), element_color(style))
}

/// Reads the background gradient of a box that is `width` by `height` CSS
/// pixels.
pub(crate) fn gradient(
    style: Option<&ComputedStyle<'_>>,
    width: f32,
    height: f32,
) -> Option<Gradient> {
    let style = style?;
    color::parse_gradient_with(
        style.get(PropertyId::BackgroundImage),
        width,
        height,
        gradient_context(style),
    )
}

/// The font, line height and color that a gradient of `style` resolves with.
pub(crate) fn gradient_context(style: &ComputedStyle<'_>) -> color::GradientContext {
    let font = font_size_px(style);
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
    } else if let Some(rem) = declared.strip_suffix("rem") {
        rem.trim()
            .parse::<f32>()
            .ok()
            .map(|value| ROOT_FONT * value)
    } else {
        declared
            .strip_suffix("px")
            .and_then(|value| value.trim().parse::<f32>().ok())
    };
    color::GradientContext {
        font,
        line_height: parsed
            .filter(|value| value.is_finite() && *value > 0.0)
            .unwrap_or(font * 1.2),
        current: element_color(style),
    }
}

/// Reads the second background gradient of a box, when the shorthand names two
/// layers.
pub(crate) fn gradient2(
    style: Option<&ComputedStyle<'_>>,
    width: f32,
    height: f32,
) -> Option<Gradient> {
    let style = style?;
    color::parse_gradient_with(
        style.get(PropertyId::BackgroundImage2),
        width,
        height,
        gradient_context(style),
    )
}

/// Returns a width keyword when a box asks for an intrinsic width.
pub(crate) fn width_keyword(style: Option<&ComputedStyle<'_>>) -> Option<&'static str> {
    let text = style?.get(PropertyId::Width).trim();
    ["min-content", "max-content", "fit-content"]
        .into_iter()
        .find(|word| text.eq_ignore_ascii_case(word))
}

/// Reports whether a box clips its background to its text.
pub(crate) fn background_clip_text(style: Option<&ComputedStyle<'_>>) -> bool {
    style.is_some_and(|style| {
        let clip = style.get(PropertyId::BackgroundClip);
        let has_text = clip
            .split(|c: char| c == ',' || c.is_whitespace())
            .any(|word| word.eq_ignore_ascii_case("text"));
        let image = style.get(PropertyId::BackgroundImage);
        let interpolated = image.to_ascii_lowercase().contains("var(")
            || image
                .split(|c: char| c == ',' || c == '(' || c == ')' || c.is_whitespace())
                .any(|word| word.eq_ignore_ascii_case("in"));
        let transparent =
            color::parse(style.get(PropertyId::Color)).is_some_and(|color| color[3] == 0);
        has_text && !interpolated && transparent
    })
}

/// Resolves one `<length-percentage>` against `base` CSS pixels.
fn length_percentage(text: &str, base: f32, font: f32) -> Option<f32> {
    let text = text.trim();
    if let Some(percent) = text.strip_suffix('%') {
        return percent
            .trim()
            .parse::<f32>()
            .ok()
            .map(|value| base * value / 100.0);
    }
    crate::Length::read(text, font).and_then(|length| length.resolve(font))
}

/// Reads the four corner radii of a border box of `width` by `height` CSS
/// pixels, in top-left, top-right, bottom-right, bottom-left order. Each corner
/// has a horizontal and a vertical radius.
pub(crate) fn border_radii(
    style: Option<&ComputedStyle<'_>>,
    width: f32,
    height: f32,
) -> [[f32; 2]; 4] {
    let mut radii = [[0.0; 2]; 4];
    let Some(style) = style else {
        return radii;
    };
    let font = font_size_px(style);
    let corners = [
        PropertyId::BorderTopLeftRadius,
        PropertyId::BorderTopRightRadius,
        PropertyId::BorderBottomRightRadius,
        PropertyId::BorderBottomLeftRadius,
    ];
    let mut parsed = true;
    for (corner, property) in corners.into_iter().enumerate() {
        let text = style.get(property).trim();
        let mut words = text.split_whitespace();
        let first = words.next();
        let second = words.next();
        let pair = match (first, second, words.next()) {
            (Some(horizontal), Some(vertical), None) => length_percentage(
                horizontal,
                width.max(0.0),
                font,
            )
            .zip(length_percentage(vertical, height.max(0.0), font)),
            (Some(word), None, None) => length_percentage(word, width.max(0.0), font)
                .zip(length_percentage(word, height.max(0.0), font)),
            _ => None,
        };
        if let Some((horizontal, vertical)) = pair {
            radii[corner] = [horizontal.max(0.0), vertical.max(0.0)];
        } else {
            parsed = false;
            break;
        }
    }
    if !parsed {
        radii = [[0.0; 2]; 4];
        let text = style.get(PropertyId::BorderRadius).trim();
        if text.is_empty() {
            return radii;
        }
        let (horizontal, vertical) = match text.split_once('/') {
            Some((one, two)) => (one, two),
            None => (text, text),
        };
        let read_four = |source: &str, base: f32| -> Option<[f32; 4]> {
            let words: Vec<&str> = source.split_whitespace().collect();
            let values: Vec<f32> = words
                .iter()
                .map(|word| length_percentage(word, base, font))
                .collect::<Option<_>>()?;
            let [a, b, c, d] = match values.as_slice() {
                [a] => [*a, *a, *a, *a],
                [a, b] => [*a, *b, *a, *b],
                [a, b, c] => [*a, *b, *c, *b],
                [a, b, c, d] => [*a, *b, *c, *d],
                _ => return None,
            };
            Some([a.max(0.0), b.max(0.0), c.max(0.0), d.max(0.0)])
        };
        let (Some(rx), Some(ry)) = (
            read_four(horizontal, width.max(0.0)),
            read_four(vertical.trim(), height.max(0.0)),
        ) else {
            return radii;
        };
        for corner in 0..4 {
            radii[corner] = [rx[corner], ry[corner]];
        }
    }
    let mut factor: f32 = 1.0;
    if width > 0.0 {
        factor = factor
            .min(width / (radii[0][0] + radii[1][0]).max(f32::EPSILON))
            .min(width / (radii[2][0] + radii[3][0]).max(f32::EPSILON));
    }
    if height > 0.0 {
        factor = factor
            .min(height / (radii[0][1] + radii[3][1]).max(f32::EPSILON))
            .min(height / (radii[1][1] + radii[2][1]).max(f32::EPSILON));
    }
    let factor = factor.clamp(0.0, 1.0);
    for corner in &mut radii {
        corner[0] *= factor;
        corner[1] *= factor;
    }
    radii
}

/// Splits a filter argument on top-level white space, keeping function
/// calls such as `rgb(0, 255, 0)` in one word.
fn split_filter_words(argument: &str) -> Vec<&str> {
    let mut words = Vec::new();
    let mut depth = 0usize;
    let mut start = None;
    for (index, character) in argument.char_indices() {
        match character {
            '(' => depth += 1,
            ')' => depth = depth.saturating_sub(1),
            _ => {}
        }
        if character.is_whitespace() && depth == 0 {
            if let Some(begin) = start.take() {
                words.push(&argument[begin..index]);
            }
        } else if start.is_none() {
            start = Some(index);
        }
    }
    if let Some(begin) = start {
        words.push(&argument[begin..]);
    }
    words
}

/// Reads a `filter` or `backdrop-filter` list into up to four operations.
pub(crate) fn filter_ops(style: Option<&ComputedStyle<'_>>, property: PropertyId) -> [FilterOp; 4] {
    let mut ops = [FilterOp::None; 4];
    let Some(style) = style else {
        return ops;
    };
    let text = style.get(property).trim();
    if text.is_empty() || text.eq_ignore_ascii_case("none") {
        return ops;
    }
    let font = font_size_px(style);
    let mut rest = text;
    let mut index = 0;
    while index < 4 {
        let Some(open) = rest.find('(') else {
            break;
        };
        let name = rest[..open].trim().trim_start_matches(',').trim();
        let mut depth = 0usize;
        let mut close = None;
        for (offset, character) in rest[open..].char_indices() {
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
        let Some(close) = close else {
            break;
        };
        let argument = rest[open + 1..close].trim();
        rest = rest[close + 1..].trim_start_matches(',').trim_start();
        let number = |default: f32| -> f32 {
            if let Some(percent) = argument.strip_suffix('%') {
                percent.trim().parse::<f32>().map_or(default, |v| v / 100.0)
            } else {
                argument.parse::<f32>().unwrap_or(default)
            }
        };
        let op = match name.to_ascii_lowercase().as_str() {
            "blur" => FilterOp::Blur(if argument.is_empty() {
                0.0
            } else {
                length_percentage(argument, 0.0, font)
                    .unwrap_or(0.0)
                    .max(0.0)
            }),
            "brightness" => FilterOp::Brightness(number(1.0).max(0.0)),
            "contrast" => FilterOp::Contrast(number(1.0).max(0.0)),
            "grayscale" => FilterOp::Grayscale(number(1.0).clamp(0.0, 1.0)),
            "invert" => FilterOp::Invert(number(1.0).clamp(0.0, 1.0)),
            "opacity" => FilterOp::Opacity(number(1.0).clamp(0.0, 1.0)),
            "saturate" => FilterOp::Saturate(number(1.0).max(0.0)),
            "sepia" => FilterOp::Sepia(number(1.0).clamp(0.0, 1.0)),
            "hue-rotate" => {
                let degrees = argument
                    .trim_end_matches("deg")
                    .trim_end_matches("rad")
                    .trim_end_matches("turn")
                    .trim()
                    .parse::<f32>()
                    .unwrap_or(0.0);
                let turns = if argument.ends_with("turn") {
                    degrees * 360.0
                } else if argument.ends_with("rad") {
                    degrees * 180.0 / std::f32::consts::PI
                } else {
                    degrees
                };
                FilterOp::HueRotate(turns)
            }
            "drop-shadow" => {
                let mut lengths = Vec::new();
                let mut color = None;
                for word in split_filter_words(argument) {
                    if let Some(value) = color::parse(word) {
                        color = Some(value);
                    } else if let Some(value) = length_percentage(word, 0.0, font) {
                        lengths.push(value);
                    }
                }
                FilterOp::DropShadow {
                    x: lengths.first().copied().unwrap_or(0.0),
                    y: lengths.get(1).copied().unwrap_or(0.0),
                    blur: lengths.get(2).copied().unwrap_or(0.0).max(0.0),
                    color: color.unwrap_or([0, 0, 0, 255]),
                }
            }
            _ => FilterOp::None,
        };
        if matches!(op, FilterOp::None) {
            break;
        }
        ops[index] = op;
        index += 1;
    }
    ops
}

/// Reads `mix-blend-mode`.
pub(crate) fn blend_mode(style: Option<&ComputedStyle<'_>>) -> BlendMode {
    let Some(style) = style else {
        return BlendMode::Normal;
    };
    match style
        .get(PropertyId::MixBlendMode)
        .trim()
        .to_ascii_lowercase()
        .as_str()
    {
        "multiply" => BlendMode::Multiply,
        "screen" => BlendMode::Screen,
        "overlay" => BlendMode::Overlay,
        "darken" => BlendMode::Darken,
        "lighten" => BlendMode::Lighten,
        "color-dodge" => BlendMode::ColorDodge,
        "color-burn" => BlendMode::ColorBurn,
        "hard-light" => BlendMode::HardLight,
        "soft-light" => BlendMode::SoftLight,
        "difference" => BlendMode::Difference,
        "exclusion" => BlendMode::Exclusion,
        "hue" => BlendMode::Hue,
        "saturation" => BlendMode::Saturation,
        "color" => BlendMode::Color,
        "luminosity" => BlendMode::Luminosity,
        _ => BlendMode::Normal,
    }
}

/// Reads `transform-box`.
pub(crate) fn transform_box(style: Option<&ComputedStyle<'_>>) -> TransformBox {
    let Some(style) = style else {
        return TransformBox::ViewBox;
    };
    match style
        .get(PropertyId::TransformBox)
        .trim()
        .to_ascii_lowercase()
        .as_str()
    {
        "border-box" => TransformBox::BorderBox,
        "content-box" => TransformBox::ContentBox,
        "fill-box" => TransformBox::FillBox,
        "stroke-box" => TransformBox::StrokeBox,
        _ => TransformBox::ViewBox,
    }
}

/// Reads `opacity` as a number from 0.0 to 1.0.
pub(crate) fn opacity(style: Option<&ComputedStyle<'_>>) -> f32 {
    let Some(style) = style else {
        return 1.0;
    };
    let text = style.get(PropertyId::Opacity).trim();
    let value = if let Some(percent) = text.strip_suffix('%') {
        percent.trim().parse::<f32>().ok().map(|v| v / 100.0)
    } else {
        text.parse::<f32>().ok()
    };
    value.unwrap_or(1.0).clamp(0.0, 1.0)
}

/// Reads the gradient of a `mask-image` declaration.
pub(crate) fn mask_gradient(
    style: Option<&ComputedStyle<'_>>,
    width: f32,
    height: f32,
) -> Option<Gradient> {
    let style = style?;
    color::parse_gradient_with(
        style.get(PropertyId::MaskImage),
        width,
        height,
        gradient_context(style),
    )
}

/// Returns true when `mask-image` uses luminance rather than alpha.
///
/// `luminance` is always luminance, `alpha` is always alpha, and the default
/// `match-source` is luminance for an SVG image and alpha for any other image.
pub(crate) fn mask_luminance(style: Option<&ComputedStyle<'_>>) -> bool {
    let Some(style) = style else {
        return false;
    };
    let mode = style.get(PropertyId::MaskMode).trim();
    if mode.eq_ignore_ascii_case("luminance") {
        return true;
    }
    // `match-source` uses alpha for every image reference; only an SVG
    // `<mask>` element reference would choose luminance.
    false
}

/// Fills the paint style fields of one box whose border box is `width` by
/// `height` CSS pixels.
pub(crate) fn set_paint_fields(
    block: &mut BlockBox,
    style: Option<&ComputedStyle<'_>>,
    width: f32,
    height: f32,
) {
    block.border_radii = border_radii(style, width, height);
    block.filter = filter_ops(style, PropertyId::Filter);
    block.backdrop_filter = filter_ops(style, PropertyId::BackdropFilter);
    block.blend_mode = blend_mode(style);
    block.opacity = opacity(style);
    block.transform_box = transform_box(style);
    block.mask_gradient = mask_gradient(style, width, height);
}
