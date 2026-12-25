//! Gap rules: the lines painted in the gaps of a flex container.
//!
//! The flex pass fills `Layout::rules()` with one rectangle per gap that
//! carries a rule, and this painter draws the line of the rule inside that
//! rectangle. The painter does not read styles: it draws what the layout
//! recorded. A horizontal rule runs across the gap of two lines, a vertical
//! rule runs down the gap of two items, and both are centred in their gap.

use crate::RgbaImage;
use crate::rect::{self, Rect};
use zip_layout::{BorderStyle, Layout, Rule};

/// Paints the gap rules of the page over the canvas.
///
/// A rule of zero width, of style `none` or of a transparent color paints
/// nothing, and a coordinate that is not finite paints nothing either.
pub(crate) fn paint(image: &mut RgbaImage, layout: &Layout) {
    paint_rules(image, layout.rules());
}

/// Paints a slice of gap rules over the canvas, in order.
pub(crate) fn paint_rules(image: &mut RgbaImage, rules: &[Rule]) {
    for rule in rules {
        paint_rule(image, rule);
    }
}

/// Paints one rule: the line centred in the gap of its rectangle.
fn paint_rule(image: &mut RgbaImage, rule: &Rule) {
    if !rule.line_width.is_finite() || rule.line_width <= 0.0 || rule.style == BorderStyle::None {
        return;
    }
    if rule.color[3] == 0 {
        return;
    }
    if !rule.x.is_finite()
        || !rule.y.is_finite()
        || !rule.width.is_finite()
        || !rule.height.is_finite()
    {
        return;
    }
    let thickness = rule.line_width;
    let (x, y, width, height) = if rule.horizontal {
        (
            rule.x,
            rule.y + (rule.height - thickness) / 2.0,
            rule.width,
            thickness,
        )
    } else {
        (
            rule.x + (rule.width - thickness) / 2.0,
            rule.y,
            thickness,
            rule.height,
        )
    };
    let area = Rect {
        x: x.round() as i32,
        y: y.round() as i32,
        width: width.max(0.0).round() as u32,
        height: height.max(0.0).round() as u32,
    };
    if area.is_empty() {
        return;
    }
    paint_line(
        image,
        area,
        thickness.round().max(1.0) as u32,
        rule.style,
        rule.color,
        rule.horizontal,
    );
}

/// Paints one line in the style of its rule inside `area`.
///
/// A style the painter does not draw apart, such as `groove` or `inset`,
/// paints solid, as a border does in `border.rs`.
fn paint_line(
    image: &mut RgbaImage,
    area: Rect,
    thickness: u32,
    style: BorderStyle,
    color: [u8; 4],
    horizontal: bool,
) {
    match style {
        BorderStyle::None => {}
        BorderStyle::Solid
        | BorderStyle::Groove
        | BorderStyle::Ridge
        | BorderStyle::Inset
        | BorderStyle::Outset => rect::paint(image, area, color),
        BorderStyle::Dashed => pattern(image, area, thickness, color, horizontal, true),
        BorderStyle::Dotted => pattern(image, area, thickness, color, horizontal, false),
        BorderStyle::Double => double(image, area, thickness, color, horizontal),
    }
}

/// Paints a `double` rule: two bands of a third of the width, a gap between.
fn double(image: &mut RgbaImage, area: Rect, thickness: u32, color: [u8; 4], horizontal: bool) {
    let band = (thickness / 3).max(1);
    if band * 2 >= thickness.max(area.height.min(area.width)) && thickness < 3 {
        rect::paint(image, area, color);
        return;
    }
    if horizontal {
        let first = Rect {
            height: band.min(area.height),
            ..area
        };
        let second = Rect {
            y: area.y + area.height.saturating_sub(band) as i32,
            height: band.min(area.height),
            ..area
        };
        rect::paint(image, first, color);
        rect::paint(image, second, color);
    } else {
        let first = Rect {
            width: band.min(area.width),
            ..area
        };
        let second = Rect {
            x: area.x + area.width.saturating_sub(band) as i32,
            width: band.min(area.width),
            ..area
        };
        rect::paint(image, first, color);
        rect::paint(image, second, color);
    }
}

/// Paints a dashed or dotted rule along its length.
///
/// The pattern uses the line width as its unit: a dash is three units of
/// paint and one of gap, a dot is one unit of paint and one of gap, as a
/// dashed border does.
fn pattern(
    image: &mut RgbaImage,
    area: Rect,
    thickness: u32,
    color: [u8; 4],
    horizontal: bool,
    dashes: bool,
) {
    let unit = thickness.max(1);
    let length = if horizontal { area.width } else { area.height };
    let painted = if dashes {
        unit.saturating_mul(3).min(length)
    } else {
        unit.min(length)
    };
    let period = if dashes {
        unit.saturating_mul(4)
    } else {
        unit.saturating_mul(2)
    };
    let mut offset: u32 = 0;
    while offset < length {
        let segment = painted.min(length - offset);
        let part = if horizontal {
            Rect {
                x: area.x + offset as i32,
                width: segment,
                ..area
            }
        } else {
            Rect {
                y: area.y + offset as i32,
                height: segment,
                ..area
            }
        };
        rect::paint(image, part, color);
        offset += period.max(1);
    }
}
