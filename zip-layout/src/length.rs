//! Lengths, margins and the horizontal metrics of a box.
//!
//! A length is a pixel value, a percentage, `auto` or a font-relative unit, and
//! this module resolves each against a base or the font size of its element.

use zip_style::{ComputedStyle, PropertyId};

mod calc;
mod function;
mod horizontal;
mod viewport;

use calc::{Sum, calc_inside, expression, function as function_name};
pub(crate) use function::Function;
use function::{read as read_function, resolve as resolve_function};
pub(crate) use horizontal::{Horizontal, horizontal, horizontal_in};
pub(crate) use viewport::ViewportUnit;
use zip_base::ViewportSize;

/// Font size of the root element, which `rem` resolves against.
pub(crate) const ROOT_FONT: f32 = 16.0;

/// One length as the cascade declares it.
#[derive(Clone, Copy, Debug, PartialEq)]
pub(crate) enum Length {
    /// `auto`: the containing block or the box itself decides.
    Auto,
    /// An absolute length, in CSS pixels.
    Px(f32),
    /// A percentage of the containing block, kept as a fraction.
    Percent(f32),
    /// A `calc()` that is a pixel part plus a percentage part.
    Calc {
        /// The pixel part, already resolved.
        px: f32,
        /// The percentage part, kept as a fraction of the base.
        percent: f32,
    },
    /// A viewport unit, `vw`, `vh`, `vmin` or `vmax`, kept as a factor.
    ///
    /// It resolves where the viewport size is known, in [`Length::resolve_in`].
    Viewport {
        /// Which of the four units it is.
        unit: ViewportUnit,
        /// How many units of one percent of the viewport it is.
        factor: f32,
    },
    /// A `min()`, `max()` or `clamp()` of up to four lengths.
    ///
    /// The arguments are kept apart because a percentage inside them resolves
    /// against the base of the caller, and the comparison needs that base.
    Function {
        /// Which of the three functions it is.
        kind: Function,
        /// How many arguments `args` holds, at most four.
        count: u8,
        /// The arguments, each a pixel part plus a percentage part.
        args: [Sum; 4],
    },
}

impl Length {
    /// Reads a declared length against the font size of its element.
    ///
    /// A font-relative unit resolves here, which CSS does too: `em` is one font
    /// size, and `ch` is the advance of `0`. Ahem gives every glyph one em of
    /// advance, so one `ch` is exactly one `em`, which is why the two share an
    /// arm. `rem` is the root font size, sixteen pixels. Returns `None` for a
    /// form this slice does not read, such as `calc()` or another unit.
    pub(crate) fn read(value: &str, font_size: f32) -> Option<Self> {
        Self::read_with_ch(value, font_size, font_size)
    }

    /// Reads a declared length with the advance of `0` given separately, so
    /// `ch` resolves against the font of the element instead of its size.
    pub(crate) fn read_with_ch(value: &str, font_size: f32, ch: f32) -> Option<Self> {
        let value = value.trim();
        if value.eq_ignore_ascii_case("auto") {
            return Some(Self::Auto);
        }
        if let Some((kind, inside)) = function_name(value) {
            return read_function(kind, inside, font_size, ch);
        }
        if let Some(inner) = calc_inside(value) {
            let sum = expression(inner, font_size, ch)?;
            let finite = sum.px.is_finite() && sum.percent.is_finite();
            return finite.then_some(Self::Calc {
                px: sum.px,
                percent: sum.percent,
            });
        }
        if let Some(number) = value.strip_suffix('%') {
            let fraction = number.trim().parse::<f32>().ok()? / 100.0;
            return fraction.is_finite().then_some(Self::Percent(fraction));
        }
        for (suffix, unit) in [
            ("px", 1.0),
            ("pt", 96.0 / 72.0),
            ("in", 96.0),
            ("cm", 96.0 / 2.54),
            ("mm", 96.0 / 25.4),
            ("pc", 16.0),
            ("rem", ROOT_FONT),
            ("em", font_size),
            ("ex", font_size * 0.8),
            ("ch", ch),
        ] {
            if let Some(number) = value.strip_suffix(suffix) {
                let multiplier = number.trim().parse::<f32>().ok()?;
                let resolved = unit * multiplier;
                return resolved.is_finite().then_some(Self::Px(resolved));
            }
        }
        if let Some((unit, factor)) = ViewportUnit::read(value) {
            return Some(Self::Viewport { unit, factor });
        }
        if value == "0" || value == "-0" || value.eq_ignore_ascii_case("0PX") {
            return Some(Self::Px(0.0));
        }
        None
    }

    /// Returns the length in CSS pixels, or `None` for `auto`.
    ///
    /// A viewport unit has no size to resolve against here and gives `None`;
    /// [`Length::resolve_in`] is the form that carries the viewport.
    pub(crate) fn resolve(self, base: f32) -> Option<f32> {
        self.resolve_in(base, None)
    }

    /// Returns the length in CSS pixels, with the size of the viewport.
    ///
    /// `None` means `auto`, or a viewport unit that no caller could resolve.
    pub(crate) fn resolve_in(self, base: f32, viewport: Option<ViewportSize>) -> Option<f32> {
        match self {
            Self::Auto => None,
            Self::Viewport { unit, factor } => {
                let viewport = viewport?;
                let value = unit.resolve(factor, viewport);
                value.is_finite().then_some(value)
            }
            Self::Px(value) => value.is_finite().then_some(value),
            Self::Percent(fraction) => {
                let value = base * fraction;
                value.is_finite().then_some(value)
            }
            Self::Calc { px, percent } => {
                let value = px + base * percent;
                value.is_finite().then_some(value)
            }
            Self::Function { kind, count, args } => resolve_function(kind, count, &args, base),
        }
    }
}

/// The four offsets of one box, in CSS pixels.
#[derive(Clone, Copy, Debug, Default)]
pub(crate) struct Offsets {
    /// `left`, resolved against the containing block width.
    pub(crate) left: Option<f32>,
    /// `right`, resolved against the containing block width.
    pub(crate) right: Option<f32>,
    /// `top`, resolved against the containing block height.
    pub(crate) top: Option<f32>,
    /// `bottom`, resolved against the containing block height.
    pub(crate) bottom: Option<f32>,
}

/// Reads the offsets of a box against a containing block of the given size.
///
/// A percentage of a vertical offset needs a definite height and counts as
/// `auto` without one, as CSS does.
pub(crate) fn offsets(
    style: Option<&ComputedStyle<'_>>,
    width: f32,
    height: Option<f32>,
) -> Offsets {
    let vertical = |property: PropertyId| match height {
        Some(base) => offset_px(style, property, base),
        None => match length(style, property) {
            Some(Length::Px(value)) => value.is_finite().then_some(value),
            _ => None,
        },
    };
    Offsets {
        left: offset_px(style, PropertyId::Left, width),
        right: offset_px(style, PropertyId::Right, width),
        top: vertical(PropertyId::Top),
        bottom: vertical(PropertyId::Bottom),
    }
}

/// Returns one declared offset in CSS pixels; `None` means `auto`.
pub(crate) fn offset_px(
    style: Option<&ComputedStyle<'_>>,
    property: PropertyId,
    base: f32,
) -> Option<f32> {
    match length(style, property)? {
        Length::Auto => None,
        declared => declared.resolve(base),
    }
}

/// Returns one margin of an absolutely positioned box in CSS pixels, where
/// `auto` counts as zero.
pub(crate) fn margin_px(style: Option<&ComputedStyle<'_>>, property: PropertyId, base: f32) -> f32 {
    match length(style, property) {
        Some(Length::Auto) | None => 0.0,
        Some(declared) => declared.resolve(base).unwrap_or(0.0),
    }
}

/// Returns the declared length of a property, when the cascade sets one.
pub(crate) fn length(style: Option<&ComputedStyle<'_>>, property: PropertyId) -> Option<Length> {
    let style = style?;
    let font_size = font_size_px(style);
    Length::read_with_ch(style.get(property), font_size, ch_advance(style, font_size))
}

/// Returns the advance of `0` of the font a box names, in CSS pixels.
///
/// No resolved face travels with a computed style, so the family list names
/// the face: `Ahem` has one em per glyph, and every other family draws with
/// the default face of the page (Lato Medium, whose `0` is 0.58 em).
fn ch_advance(style: &ComputedStyle<'_>, font_size: f32) -> f32 {
    let families = style.get(PropertyId::FontFamily);
    let first = families
        .split(',')
        .next()
        .unwrap_or("")
        .trim()
        .trim_matches(['"', '\''])
        .trim();
    let lower = first.to_ascii_lowercase();
    if lower == "ahem" {
        font_size
    } else if matches!(
        lower.as_str(),
        "monospace" | "ui-monospace" | "ui-monospaced"
    ) {
        // The monospaced face the suite registers has one advance of 0.512 em.
        font_size * 0.512
    } else {
        font_size * 0.58
    }
}

/// Returns the font size of one element in CSS pixels.
///
/// A font-relative form resolves against the root size, which is close enough
/// for a length that needs a font size and cannot ask the parent chain: the
/// text pass owns the exact chain, and this helper only serves a box length.
pub(crate) fn font_size_px(style: &ComputedStyle<'_>) -> f32 {
    let text = style.get(PropertyId::FontSize).trim();
    if let Some(pixels) = pixel(text) {
        return pixels.max(0.0);
    }
    if let Some(percent) = text.strip_suffix('%') {
        if let Ok(value) = percent.trim().parse::<f32>() {
            return (ROOT_FONT * value / 100.0).max(0.0);
        }
    }
    if let Some(rem) = text.strip_suffix("rem") {
        if let Ok(value) = rem.trim().parse::<f32>() {
            return (ROOT_FONT * value).max(0.0);
        }
    }
    if let Some(em) = text.strip_suffix("em") {
        if let Ok(value) = em.trim().parse::<f32>() {
            return (ROOT_FONT * value).max(0.0);
        }
    }
    if let Some(ex) = text.strip_suffix("ex") {
        if let Ok(value) = ex.trim().parse::<f32>() {
            return (ROOT_FONT * 0.8 * value).max(0.0);
        }
    }
    if text.eq_ignore_ascii_case("xx-small") {
        9.0
    } else if text.eq_ignore_ascii_case("x-small") {
        10.0
    } else if text.eq_ignore_ascii_case("small") {
        13.0
    } else if text.eq_ignore_ascii_case("large") {
        18.0
    } else if text.eq_ignore_ascii_case("x-large") {
        24.0
    } else if text.eq_ignore_ascii_case("xx-large") {
        32.0
    } else {
        ROOT_FONT
    }
}

/// Returns a declared length in CSS pixels, never below zero.
pub(crate) fn length_px(
    style: Option<&ComputedStyle<'_>>,
    property: PropertyId,
    base: f32,
) -> Option<f32> {
    length_px_in(style, property, base, None)
}

/// Returns a declared length in CSS pixels, with the size of the viewport.
///
/// `None` means `auto`, a form the reader refuses, or a viewport unit that no
/// viewport could resolve.
pub(crate) fn length_px_in(
    style: Option<&ComputedStyle<'_>>,
    property: PropertyId,
    base: f32,
    viewport: Option<ViewportSize>,
) -> Option<f32> {
    length(style, property)?
        .resolve_in(base, viewport)
        .map(|value| value.max(0.0))
}

/// Returns one horizontal margin in CSS pixels; `None` means `auto`.
///
/// A declared zero counts as undeclared, because `zip-style` cannot tell it
/// from the initial value, so the user agent default applies instead.
pub(crate) fn margin(
    style: Option<&ComputedStyle<'_>>,
    property: PropertyId,
    base: f32,
    default: f32,
) -> Option<f32> {
    match length(style, property) {
        Some(Length::Auto) => None,
        Some(declared) => Some(declared.resolve(base).unwrap_or(default)),
        None => Some(default),
    }
}

/// Returns one vertical margin in CSS pixels. `auto` counts as zero.
pub(crate) fn vertical_margin(
    style: Option<&ComputedStyle<'_>>,
    property: PropertyId,
    base: f32,
) -> f32 {
    match length(style, property) {
        Some(Length::Auto) | None => 0.0,
        Some(declared) => declared.resolve(base).unwrap_or(0.0),
    }
}

/// Returns a declared height in CSS pixels, with the size of the viewport.
///
/// `None` means `auto`, or a percentage of a containing block that has no
/// definite height. The returned height is the content height: with
/// `box-sizing: border-box` the vertical padding and border come off the
/// declared border box height.
pub(crate) fn used_height_in(
    style: Option<&ComputedStyle<'_>>,
    base: Option<f32>,
    viewport: Option<ViewportSize>,
) -> Option<f32> {
    let declared = length(style, PropertyId::Height)?;
    let raw = match declared {
        Length::Auto => return None,
        Length::Viewport { .. } => declared.resolve_in(0.0, viewport)?,
        Length::Px(value) => value.is_finite().then_some(value)?,
        Length::Percent(fraction) => base.map(|base| base * fraction)?,
        Length::Calc { px, percent } => match base {
            Some(base) => px + base * percent,
            None if percent == 0.0 => px,
            None => return None,
        },
        Length::Function { .. } => base.and_then(|base| declared.resolve(base))?,
    };
    let edges = if border_box(style) {
        vertical_edges(style, 0.0)
    } else {
        0.0
    };
    Some((raw.max(0.0) - edges).max(0.0))
}

/// Reports whether a box sizes its `width` and `height` as border boxes.
pub(crate) fn border_box(style: Option<&ComputedStyle<'_>>) -> bool {
    style.is_some_and(|style| {
        style
            .get(PropertyId::BoxSizing)
            .eq_ignore_ascii_case("border-box")
    })
}

/// Returns the vertical padding and border edges of a box in CSS pixels.
///
/// `width_base` resolves a percentage padding, which CSS measures against the
/// width of the containing block even on the vertical sides.
pub(crate) fn vertical_edges(style: Option<&ComputedStyle<'_>>, width_base: f32) -> f32 {
    let (border_width, _) = crate::border(style);
    let top = length_px(style, PropertyId::PaddingTop, width_base).unwrap_or(0.0);
    let bottom = length_px(style, PropertyId::PaddingBottom, width_base).unwrap_or(0.0);
    top + bottom + 2.0 * border_width
}

/// Reads a CSS pixel length: a number with `px`, or a bare zero.
pub(crate) fn pixel(value: &str) -> Option<f32> {
    let value = value.trim();
    if value == "0" {
        return Some(0.0);
    }
    let number = value
        .strip_suffix("px")
        .or_else(|| value.strip_suffix("PX"))?;
    number.trim().parse::<f32>().ok()
}
