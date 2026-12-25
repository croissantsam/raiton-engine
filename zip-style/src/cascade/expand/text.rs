//! Text property families: name lookup, value reading and the shared branch.

use crate::property::PropertyId;
use crate::shorthand;
use crate::value;

pub(super) fn expand<'v>(
    name: &str,
    value: &'v str,
    add: &mut impl FnMut(PropertyId, &'v str, usize),
) -> Option<usize> {
    if let Some(property) = text_property(name) {
        let Some(value) = text_value(property, value) else {
            // The property is known, so an unreadable value is dropped without
            // counting it as an unknown property.
            return Some(0);
        };
        add(property, value, 0);
        return Some(0);
    }
    None
}

/// Returns the text property that a declaration names.
fn text_property(name: &str) -> Option<PropertyId> {
    if name.eq_ignore_ascii_case("line-height") {
        Some(PropertyId::LineHeight)
    } else if name.eq_ignore_ascii_case("letter-spacing") {
        Some(PropertyId::LetterSpacing)
    } else if name.eq_ignore_ascii_case("word-spacing") {
        Some(PropertyId::WordSpacing)
    } else if name.eq_ignore_ascii_case("white-space") {
        Some(PropertyId::WhiteSpace)
    } else if name.eq_ignore_ascii_case("text-align") {
        Some(PropertyId::TextAlign)
    } else if name.eq_ignore_ascii_case("text-indent") {
        Some(PropertyId::TextIndent)
    } else if name.eq_ignore_ascii_case("text-decoration-line") {
        Some(PropertyId::TextDecorationLine)
    } else if name.eq_ignore_ascii_case("text-decoration-color") {
        Some(PropertyId::TextDecorationColor)
    } else if name.eq_ignore_ascii_case("text-decoration-style") {
        Some(PropertyId::TextDecorationStyle)
    } else if name.eq_ignore_ascii_case("text-decoration-thickness") {
        Some(PropertyId::TextDecorationThickness)
    } else if name.eq_ignore_ascii_case("text-shadow") {
        Some(PropertyId::TextShadow)
    } else if name.eq_ignore_ascii_case("outline-width") {
        Some(PropertyId::OutlineWidth)
    } else if name.eq_ignore_ascii_case("outline-style") {
        Some(PropertyId::OutlineStyle)
    } else if name.eq_ignore_ascii_case("outline-color") {
        Some(PropertyId::OutlineColor)
    } else if name.eq_ignore_ascii_case("outline-offset") {
        Some(PropertyId::OutlineOffset)
    } else if name.eq_ignore_ascii_case("box-shadow") {
        Some(PropertyId::BoxShadow)
    } else if name.eq_ignore_ascii_case("overflow-wrap") || name.eq_ignore_ascii_case("word-wrap") {
        Some(PropertyId::OverflowWrap)
    } else if name.eq_ignore_ascii_case("word-break") {
        Some(PropertyId::WordBreak)
    } else if name.eq_ignore_ascii_case("line-break") {
        Some(PropertyId::LineBreak)
    } else if name.eq_ignore_ascii_case("text-underline-offset") {
        Some(PropertyId::TextUnderlineOffset)
    } else if name.eq_ignore_ascii_case("text-decoration-inset") {
        Some(PropertyId::TextDecorationInset)
    } else if name.eq_ignore_ascii_case("tab-size") {
        Some(PropertyId::TabSize)
    } else if name.eq_ignore_ascii_case("text-align-last") {
        Some(PropertyId::TextAlignLast)
    } else if name.eq_ignore_ascii_case("text-wrap") {
        Some(PropertyId::TextWrap)
    } else if name.eq_ignore_ascii_case("unicode-bidi") {
        Some(PropertyId::UnicodeBidi)
    } else if name.eq_ignore_ascii_case("background-repeat") {
        Some(PropertyId::BackgroundRepeat)
    } else if name.eq_ignore_ascii_case("background-position") {
        Some(PropertyId::BackgroundPosition)
    } else if name.eq_ignore_ascii_case("background-size") {
        Some(PropertyId::BackgroundSize)
    } else if name.eq_ignore_ascii_case("background-clip") {
        Some(PropertyId::BackgroundClip)
    } else if name.eq_ignore_ascii_case("background-origin") {
        Some(PropertyId::BackgroundOrigin)
    } else if name.eq_ignore_ascii_case("background-attachment") {
        Some(PropertyId::BackgroundAttachment)
    } else if name.eq_ignore_ascii_case("text-box-trim") {
        Some(PropertyId::TextBoxTrim)
    } else if name.eq_ignore_ascii_case("offset-path") {
        Some(PropertyId::OffsetPath)
    } else if name.eq_ignore_ascii_case("offset-distance") {
        Some(PropertyId::OffsetDistance)
    } else if name.eq_ignore_ascii_case("offset-rotate") {
        Some(PropertyId::OffsetRotate)
    } else if name.eq_ignore_ascii_case("corner-shape") {
        Some(PropertyId::CornerShape)
    } else {
        None
    }
}

/// Reads the value of one text property, in the forms the text pass resolves.
fn text_value(property: PropertyId, value: &str) -> Option<&str> {
    match property {
        PropertyId::LineHeight => shorthand::line_height(value),
        PropertyId::LetterSpacing | PropertyId::WordSpacing => shorthand::spacing(value),
        PropertyId::WhiteSpace => shorthand::white_space(value),
        PropertyId::TextAlign => shorthand::text_align(value),
        PropertyId::TextDecorationLine => value::decoration_line(value),
        PropertyId::TextDecorationStyle => value::decoration_style(value),
        PropertyId::OutlineStyle => value::outline_style(value),
        PropertyId::OverflowWrap => value::overflow_wrap(value),
        PropertyId::WordBreak => value::word_break(value),
        PropertyId::LineBreak => value::line_break(value),
        PropertyId::TextUnderlineOffset => value::text_underline_offset(value),
        PropertyId::TextDecorationInset => value::text_decoration_inset(value),
        PropertyId::TabSize => value::tab_size(value),
        PropertyId::TextAlignLast => value::text_align_last(value),
        PropertyId::TextWrap => value::text_wrap(value),
        PropertyId::UnicodeBidi => value::unicode_bidi(value),
        PropertyId::BackgroundRepeat => value::background_repeat(value),
        PropertyId::BackgroundPosition => value::background_position(value),
        PropertyId::BackgroundSize => value::background_size(value),
        PropertyId::BackgroundClip => value::background_clip(value),
        PropertyId::BackgroundOrigin => value::background_origin(value),
        PropertyId::BackgroundAttachment => value::background_attachment(value),
        PropertyId::TextBoxTrim => value::text_box_trim(value),
        PropertyId::OffsetPath => value::offset_path(value),
        PropertyId::OffsetDistance => value::offset_distance(value),
        PropertyId::OffsetRotate => value::offset_rotate(value),
        PropertyId::CornerShape => value::corner_shape(value),
        // These keep their declared text: layout resolves the lengths, the
        // colors and the shadow list, and `currentcolor` stays as written.
        PropertyId::TextIndent
        | PropertyId::TextDecorationColor
        | PropertyId::TextDecorationThickness
        | PropertyId::TextShadow
        | PropertyId::OutlineWidth
        | PropertyId::OutlineColor
        | PropertyId::OutlineOffset
        | PropertyId::BoxShadow => Some(value),
        _ => None,
    }
}
