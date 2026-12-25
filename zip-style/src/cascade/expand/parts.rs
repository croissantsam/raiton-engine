//! Shorthands for box sides, background, font, text-decoration and outline.

use crate::property::PropertyId;
use crate::shorthand;
use crate::value;

pub(super) fn expand<'v>(
    name: &str,
    value: &'v str,
    add: &mut impl FnMut(PropertyId, &'v str, usize),
) -> Option<usize> {
    if name.eq_ignore_ascii_case("margin") || name.eq_ignore_ascii_case("padding") {
        let Some(parts) = shorthand::sides(value) else {
            return Some(1);
        };
        let properties = if name.eq_ignore_ascii_case("margin") {
            [
                PropertyId::MarginTop,
                PropertyId::MarginRight,
                PropertyId::MarginBottom,
                PropertyId::MarginLeft,
            ]
        } else {
            [
                PropertyId::PaddingTop,
                PropertyId::PaddingRight,
                PropertyId::PaddingBottom,
                PropertyId::PaddingLeft,
            ]
        };
        for (offset, (property, part)) in properties.into_iter().zip(parts).enumerate() {
            add(property, part, offset);
        }
        return Some(0);
    }

    if name.eq_ignore_ascii_case("background") {
        let layers = value::background_layers(value);
        let parts = layers.first().copied().unwrap_or_default();
        let second = layers.get(1).copied().unwrap_or_default();
        let named = parts.color.is_some()
            || parts.image.is_some()
            || parts.repeat.is_some()
            || parts.position.is_some()
            || parts.size.is_some()
            || parts.clip.is_some()
            || parts.origin.is_some()
            || parts.attachment.is_some()
            || second.image.is_some();
        let all_none = value.split(',').all(|layer| {
            let layer = layer.trim();
            layer.is_empty() || layer.eq_ignore_ascii_case("none")
        });
        if !named && !all_none {
            // A value that names no part the reader knows is not a background:
            // it must not reset anything.
            return Some(0);
        }
        // A part the value omits resets, as the shorthand does: `background:
        // none` clears the color, and `background: red` clears the image.
        add(
            PropertyId::BackgroundColor,
            parts.color.unwrap_or(PropertyId::BackgroundColor.initial()),
            0,
        );
        add(
            PropertyId::BackgroundImage,
            parts.image.unwrap_or(PropertyId::BackgroundImage.initial()),
            1,
        );
        // A layer names its repeat, its position, its size after the `/`, and
        // its clip area. A part the value omits resets, as the shorthand does.
        let longhands = [
            (PropertyId::BackgroundRepeat, parts.repeat),
            (PropertyId::BackgroundPosition, parts.position),
            (PropertyId::BackgroundSize, parts.size),
            (PropertyId::BackgroundClip, parts.clip),
            (PropertyId::BackgroundOrigin, parts.origin),
            (PropertyId::BackgroundAttachment, parts.attachment),
            (PropertyId::BackgroundImage2, second.image),
            (PropertyId::BackgroundRepeat2, second.repeat),
            (PropertyId::BackgroundPosition2, second.position),
            (PropertyId::BackgroundSize2, second.size),
            (PropertyId::BackgroundClip2, second.clip),
            (PropertyId::BackgroundOrigin2, second.origin),
            (PropertyId::BackgroundAttachment2, second.attachment),
        ];
        for (offset, (property, part)) in longhands.into_iter().enumerate() {
            add(property, part.unwrap_or(property.initial()), offset + 2);
        }
        return Some(0);
    }

    if name.eq_ignore_ascii_case("mask") {
        let layers = value::mask_layers(value);
        let parts = layers.first().copied().unwrap_or_default();
        let longhands = [
            (PropertyId::MaskImage, parts.image),
            (PropertyId::MaskRepeat, parts.repeat),
            (PropertyId::MaskPosition, parts.position),
            (PropertyId::MaskSize, parts.size),
            (PropertyId::MaskClip, parts.clip),
            (PropertyId::MaskOrigin, parts.origin),
            (PropertyId::MaskComposite, parts.composite),
            (PropertyId::MaskMode, parts.mode),
        ];
        for (offset, (property, part)) in longhands.into_iter().enumerate() {
            add(property, part.unwrap_or(property.initial()), offset);
        }
        return Some(0);
    }

    if name.eq_ignore_ascii_case("font") {
        // The simple form `[style] [weight] size[/line-height] family` fills
        // the font longhands the crate keeps.
        let parts = shorthand::font(value);
        if let Some(size) = parts.size {
            add(PropertyId::FontSize, size, 0);
            if let Some(line) = parts.line_height {
                add(PropertyId::LineHeight, line, 1);
            }
            if let Some(weight) = parts.weight {
                add(PropertyId::FontWeight, weight, 2);
            }
            if let Some(style) = parts.style {
                add(PropertyId::FontStyle, style, 3);
            }
            if let Some(family) = parts.family {
                add(PropertyId::FontFamily, family, 4);
            }
        }
        return Some(0);
    }

    if name.eq_ignore_ascii_case("text-decoration") {
        // The shorthand fills the four longhands, and a part it omits takes its
        // initial value, as CSS resets it.
        let parts = value::text_decoration(value);
        let properties = [
            (
                PropertyId::TextDecorationLine,
                parts
                    .line
                    .unwrap_or(PropertyId::TextDecorationLine.initial()),
            ),
            (
                PropertyId::TextDecorationStyle,
                parts
                    .style
                    .unwrap_or(PropertyId::TextDecorationStyle.initial()),
            ),
            (
                PropertyId::TextDecorationColor,
                parts
                    .color
                    .unwrap_or(PropertyId::TextDecorationColor.initial()),
            ),
            (
                PropertyId::TextDecorationThickness,
                parts
                    .thickness
                    .unwrap_or(PropertyId::TextDecorationThickness.initial()),
            ),
        ];
        for (offset, (property, part)) in properties.into_iter().enumerate() {
            add(property, part, offset);
        }
        return Some(0);
    }

    if name.eq_ignore_ascii_case("outline") {
        if ["inherit", "initial", "unset", "revert"]
            .iter()
            .any(|keyword| value.trim().eq_ignore_ascii_case(keyword))
        {
            for (offset, property) in [
                PropertyId::OutlineWidth,
                PropertyId::OutlineStyle,
                PropertyId::OutlineColor,
            ]
            .into_iter()
            .enumerate()
            {
                add(property, value, offset);
            }
            return Some(0);
        }
        // A width, a style and a color in any order; an omitted part resets.
        let parts = value::outline(value);
        let properties = [
            (
                PropertyId::OutlineWidth,
                parts.width.unwrap_or(PropertyId::OutlineWidth.initial()),
            ),
            (
                PropertyId::OutlineStyle,
                parts.style.unwrap_or(PropertyId::OutlineStyle.initial()),
            ),
            (
                PropertyId::OutlineColor,
                parts.color.unwrap_or(PropertyId::OutlineColor.initial()),
            ),
        ];
        for (offset, (property, part)) in properties.into_iter().enumerate() {
            add(property, part, offset);
        }
        return Some(0);
    }
    None
}
