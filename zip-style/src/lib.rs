//! Selector matching, the cascade and computed styles.
//!
//! `zip-css` answers "what does the text say". This crate answers "which
//! declaration wins": it matches parsed selectors against a [`zip_dom`]
//! document, sorts the declarations that apply to one element, and stores the
//! computed values.
//!
//! # Scope (start of M2)
//!
//! - Selector matching covers type, universal, id, class and attribute
//!   selectors with the four combinators. Pseudo-classes and pseudo-elements
//!   are not supported, and a rule that uses one is dropped.
//! - [`query_selector`] and [`query_selector_all`] match a selector against
//!   the descendants of a start node, in tree order. Matching reads the whole
//!   document, so a selector can name an ancestor outside the subtree.
//! - [`matches`] tests one node and [`closest`] walks up from a node, so the
//!   DOM selector methods share the same matcher as the cascade.
//! - The cascade covers the author origin, the `style` attribute of an element,
//!   `!important`, specificity and the order of appearance. There is no user or
//!   user agent origin yet.
//! - Computed styles keep the declared value text for a fixed set of forty-seven
//!   known properties, including `width`, `height`, the margins and the
//!   paddings that layout reads. The `margin`, `padding`, `background`,
//!   `border`, `border-radius` and `border-<side>` shorthands expand to their
//!   longhands; other shorthands are ignored, and relative values stay as
//!   written. A value that names four sides is reduced to its top side, which
//!   is the one value each longhand holds.
//!
//! The crate is safe code only.

#![forbid(unsafe_code)]

mod animation;
mod cascade;
mod compute;
mod computed;
mod content;
mod property;
mod query;
mod selector;
mod shorthand;
mod stylesheet;
mod supports;
mod value;
mod variables;

pub use cascade::is_color;
pub use compute::ComputedStyles;
pub use computed::ComputedStyle;
pub use property::PropertyId;
pub use query::{
    closest, closest_with_target, closest_with_target_and_owner, matches, matches_with_target,
    matches_with_target_and_owner, query_selector, query_selector_all,
    query_selector_all_with_target, query_selector_all_with_target_and_owner,
    query_selector_with_shadow, query_selector_with_shadow_and_owner, query_selector_with_target,
};
pub use stylesheet::{StyleRule, StyleSheet};

pub use zip_css::{
    AttributeOperator, AttributeSelector, Combinator, CompoundSelector, ElementFacts,
    SelectorError, SelectorList, SimpleSelector, Specificity,
};
