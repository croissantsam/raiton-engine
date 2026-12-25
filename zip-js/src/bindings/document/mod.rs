//! The `document` object and its creator methods.
//!
//! See `super` for the feature-module contract.
//!
//! A document is a root of the store, and the store holds one root per
//! document: `document` is the page root and `document.implementation` can
//! make another one. The object of a document is built once per root, with the
//! same own methods, so every document of the page answers the same calls. The
//! getters read the root the property was taken from, and a call reads the
//! root of its receiver.

mod adopt;
mod create;
mod elements;
mod getters;
mod install;
mod object;
mod properties;
mod realm;
mod write;

pub(crate) use adopt::*;
pub(crate) use create::*;
pub(crate) use elements::*;
pub(crate) use getters::*;
pub(crate) use install::*;
pub(crate) use object::*;
pub(crate) use properties::*;
pub(crate) use realm::*;
pub(crate) use write::*;

// The JavaScript side of the document lives in `js/core/`: the `Document`
// interface, the `ownerDocument` getter and the tree roots.
