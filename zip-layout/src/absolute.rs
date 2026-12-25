//! Absolutely positioned boxes: out of the flow, placed against a containing
//! block.
//!
//! The box is laid out first at its static position, then the whole subtree
//! moves to the place its offsets give. A `bottom` offset needs a definite
//! containing block height, so a page that only has `bottom` keeps the static
//! position.

mod align;
mod anchor;
mod constraints;
mod containing;
mod fallback;
mod paint;
mod place;
mod sizing;

pub(crate) use fallback::layout_absolute;
