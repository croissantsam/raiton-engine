//! The tree writes of `Node.prototype`: insert, remove, replace and clone.
//!
//! See `super` for the feature-module contract.
mod clone;
mod insert;
mod remove;
mod replace;

pub(crate) use clone::*;
pub(crate) use insert::*;
pub(crate) use remove::*;
pub(crate) use replace::*;
