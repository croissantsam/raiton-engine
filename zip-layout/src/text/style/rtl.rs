//! The base direction of a block: `direction` and the `dir` attribute.

use zip_dom::{Document, NodeId};
use zip_style::{ComputedStyles, PropertyId};

/// Returns true when the text of a block runs from right to left.
///
/// The computed `direction` already carries the cascade, inheritance and the
/// HTML `dir` attribute presentational hint, so it is the single source here.
pub(crate) fn is_rtl(_document: &Document, styles: &ComputedStyles<'_>, node: NodeId) -> bool {
    styles.get(node).is_some_and(|style| {
        style
            .get(PropertyId::Direction)
            .trim()
            .eq_ignore_ascii_case("rtl")
    })
}

/// Reports whether a character belongs to a script that runs right to left.
pub(crate) fn is_rtl_character(character: char) -> bool {
    matches!(character as u32,
        0x0590..=0x08FF | 0xFB1D..=0xFDFF | 0xFE70..=0xFEFF | 0x10800..=0x10FFF
    )
}
