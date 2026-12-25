//! Expansion of `border-radius` and its four corner longhands.

use super::super::radius::{CORNERS, corner_pair, shorthand_corners};
use crate::property::PropertyId;

pub(super) fn expand<'v>(
    name: &str,
    value: &'v str,
    add: &mut impl FnMut(PropertyId, &'v str, usize),
) -> Option<usize> {
    if name.eq_ignore_ascii_case("border-radius") {
        if shorthand_corners(value).is_some() {
            add(PropertyId::BorderRadius, value.trim(), 0);
        }
        return Some(0);
    }
    for (css, property) in CORNERS {
        if name.eq_ignore_ascii_case(css) {
            if corner_pair(value).is_some() {
                add(property, value.trim(), 0);
            }
            return Some(0);
        }
    }
    None
}
