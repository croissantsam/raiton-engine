//! Anchor lookup and the `anchor()` / `anchor-size()` functions.
//!
//! The layout does not keep a node-to-box map yet, so the border box of an
//! anchor element is measured here with a small stand-alone layout in the
//! content box of the positioned box's parent. That covers anchors that sit in
//! normal flow near the positioned box; an anchor that depends on a long run of
//! earlier blocks or on a separate laid-out ancestor can still be off.

mod area;
mod functions;
mod lookup;
mod measure;

pub(in crate::absolute) use area::area_for;
pub(in crate::absolute) use functions::{inset, inset_uses_anchor, size, size_uses_anchor};
pub(in crate::absolute) use lookup::{anchor_for_property, anchor_rect};
