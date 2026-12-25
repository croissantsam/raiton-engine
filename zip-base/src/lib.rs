//! Core types shared by Zip engine crates.
//!
//! This crate holds small, dependency-free building blocks: compact
//! identifiers, generational arenas, string interning and finite units. It
//! contains no DOM, CSS, layout, I/O or policy code.
//!
//! Every type here is safe to use from other engine crates. The crate forbids
//! `unsafe` code.

#![forbid(unsafe_code)]

mod arena;
mod ids;
mod interner;
mod units;

pub use arena::{Arena, ArenaId};
pub use ids::NodeId;
pub use interner::{InternedStr, Interner};
pub use units::{CssPx, DevicePx, ViewportSize};
