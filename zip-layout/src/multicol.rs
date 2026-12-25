//! Multi-column containers whose block child is fragmented across columns.
//!
//! The slice reads `column-count`, `column-width`, `column-gap` and
//! `column-fill`. A block child is laid out at the width of one column and its
//! boxes and gap rules are cut at the fragment boundaries. A child with a
//! definite height is cut into strips; a child with an automatic height is cut
//! between its lines when they fit.

mod config;
mod flex_frag;
mod fragments;
mod inline;
mod layout;
mod place;
mod rules;
mod spanner;
mod spans;

pub(crate) use config::{
    column_count, column_gap, fill_auto, handles_inline, intrinsic_columns, is_multicol,
    relative_rule_shift, rule_width,
};
pub(crate) use layout::layout_multicol;
