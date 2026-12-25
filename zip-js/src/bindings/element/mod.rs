//! The element accessors: text, tag, name parts, id, class, `innerHTML` and attributes.
//!
//! See `super` for the feature-module contract.
mod attributes;
mod html;
mod names;
mod text;

pub(crate) use attributes::*;
pub(crate) use html::*;
pub(crate) use names::*;
pub(crate) use text::*;
