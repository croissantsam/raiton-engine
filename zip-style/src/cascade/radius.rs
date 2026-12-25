//! Corner radii: parsing the `border-radius` shorthand into its four corners.

use crate::computed::ComputedStyle;
use crate::property::PropertyId;
use crate::shorthand;
use std::borrow::Cow;

/// The CSS longhand property of each corner, in top-left, top-right,
/// bottom-right and bottom-left order.
pub(super) const CORNERS: [(&str, PropertyId); 4] = [
    ("border-top-left-radius", PropertyId::BorderTopLeftRadius),
    ("border-top-right-radius", PropertyId::BorderTopRightRadius),
    (
        "border-bottom-right-radius",
        PropertyId::BorderBottomRightRadius,
    ),
    (
        "border-bottom-left-radius",
        PropertyId::BorderBottomLeftRadius,
    ),
];

/// Splits a `border-radius` shorthand into horizontal and vertical radii for
/// the four corners.
pub(super) fn shorthand_corners(value: &str) -> Option<[(&str, &str); 4]> {
    let value = value.trim();
    if value.is_empty() {
        return None;
    }
    let (horizontal, vertical) = match value.split_once('/') {
        Some((one, two)) => (one, two),
        None => (value, value),
    };
    let horizontal = shorthand::sides(horizontal)?;
    let vertical = shorthand::sides(vertical)?;
    Some([
        (horizontal[0], vertical[0]),
        (horizontal[1], vertical[1]),
        (horizontal[2], vertical[2]),
        (horizontal[3], vertical[3]),
    ])
}

/// Splits one corner longhand value into its horizontal and vertical radii.
pub(super) fn corner_pair(value: &str) -> Option<(&str, &str)> {
    let mut parts = shorthand::words(value.trim());
    let first = parts.next()?;
    let second = parts.next();
    if parts.next().is_some() {
        return None;
    }
    Some((first, second.unwrap_or(first)))
}

/// Writes the four computed corner radii of a `border-radius` value into
/// `style`. Each corner holds its horizontal and vertical radius as two words.
pub(super) fn apply_border_radius<'a>(style: &mut ComputedStyle<'a>, value: &str) {
    let corners = shorthand_corners(value);
    for (index, (_, property)) in CORNERS.into_iter().enumerate() {
        let text = match corners {
            Some(pairs) => Cow::Owned(format!("{} {}", pairs[index].0, pairs[index].1)),
            None => Cow::Borrowed("0px 0px"),
        };
        style.set(property, text);
    }
}
