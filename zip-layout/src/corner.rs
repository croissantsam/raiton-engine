//! The shape of the corners of a box, from `corner-shape`.

use crate::CornerShape;
use zip_style::{ComputedStyle, PropertyId};

/// Reads `corner-shape` of one box.
///
/// The cascade keeps up to four keywords, one per corner; this slice paints one
/// shape for all four, so the first keyword wins, as `border-radius` takes its
/// first corner. An unreadable value gives `Round`.
pub(crate) fn corner_shape(style: Option<&ComputedStyle<'_>>) -> CornerShape {
    let Some(style) = style else {
        return CornerShape::Round;
    };
    let text = style.get(PropertyId::CornerShape);
    let first = text.split_whitespace().next().unwrap_or("round");
    if first.eq_ignore_ascii_case("bevel") {
        CornerShape::Bevel
    } else if first.eq_ignore_ascii_case("scoop") {
        CornerShape::Scoop
    } else if first.eq_ignore_ascii_case("notch") {
        CornerShape::Notch
    } else if first.eq_ignore_ascii_case("square") {
        CornerShape::Square
    } else if first.eq_ignore_ascii_case("squircle") {
        CornerShape::Squircle
    } else {
        CornerShape::Round
    }
}
