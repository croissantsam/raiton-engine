//! The offsets of a `position: relative` box, inside the block flow.

use crate::*;
use zip_style::PropertyId;

/// Reads the offsets of a `position: relative` box, keeping the pixel part of
/// a `calc()` that has no percentage part.
///
/// A vertical offset needs a definite height to resolve a percentage, and
/// `offsets` then drops every form that carries one. A `calc(50px)` carries a
/// percentage part of zero, so its pixel part is a length on its own, which is
/// the rule `used_height` already follows. Without it a relative box inside a
/// float of indefinite height loses a plain `calc(50px)` offset.
pub(super) fn relative_offsets(
    style: Option<&zip_style::ComputedStyle<'_>>,
    width: f32,
    height: Option<f32>,
) -> Offsets {
    let mut offsets = offsets(style, width, height);
    let Some(named) = style else {
        return offsets;
    };
    if height.is_none() {
        let vertical = [
            (PropertyId::Top, &mut offsets.top),
            (PropertyId::Bottom, &mut offsets.bottom),
        ];
        for (property, slot) in vertical {
            // A declaration that names no percentage at all is a length of its
            // own. One that names a percentage stays `auto`, even when the
            // percentages cancel out, because the used value would still
            // depend on a height this box does not have.
            if slot.is_none() && !named.get(property).contains('%') {
                if let Some(Length::Calc { px, .. }) = length(style, property) {
                    *slot = Some(px);
                }
            }
        }
    }
    offsets
}
