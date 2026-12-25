//! Markup conformance checker for HTML documents.
//!
//! [`check_html`] parses one HTML document with the `dom-tree` brick and runs
//! the rules that are implemented today. Each rule reports diagnostics with the
//! message text that the WPT `conformance-checkers/` documents expect in
//! `messages.json`.
//!
//! # Suite
//!
//! The suite is `conformance-checkers/` of the Web Platform Tests, pinned at
//! `3d7a5a5`. The checker is a brick: it needs no page, no layout and no
//! window, and it depends on no engine crate.
//!
//! # Rules
//!
//! - Forbidden code points, numeric character references and Unicode
//!   normalization warnings.
//! - The URL datatype of the URL-valued attributes, with the strict URL rules
//!   and the `data:` URI checks.
//! - The microsyntaxes: MIME types, `datetime` on `time`, `ins` and `del`,
//!   `srcset`, `sizes`, `autocomplete`, media queries, SVG path data, RDFa
//!   `prefix` and `role` values.
//! - The HTML, SVG and RDFa schema: attributes, required attributes and
//!   children, content models, obsolete elements, ARIA roles and warnings.
//! - The source-level HTML parse errors that the tree builder does not expose.
//!
//! [`check_xhtml`] parses an XHTML document with the brick's XML parser and runs
//! the same rule families with the XHTML schema differences.

#![forbid(unsafe_code)]
#![deny(missing_docs)]

mod autocomplete;
mod characters;
mod check;
mod data_uri;
mod datetime;
mod diagnostic;
mod media_query;
mod mime;
mod schema;
mod sizes;
mod srcset;
mod syntax;
mod time_datetime;
mod url;
mod xml;
mod xml_entities;

pub use check::{check_html, check_xhtml};
pub use diagnostic::{Diagnostic, Report, Severity};

/// Rule identifier of the forbidden code point check.
pub const RULE_CHARACTERS: &str = "characters.forbidden";
/// Rule identifier of the URL checks of the URL-valued HTML attributes.
pub const RULE_URL_ATTRIBUTES: &str = "url.attributes";
/// Rule identifier of the `datetime` attribute check of `ins` and `del`.
pub const RULE_DATETIME: &str = "datetime.ins_del";
/// Rule identifier of the required attribute check.
pub const RULE_REQUIRED_ATTRIBUTES: &str = "attributes.required";
/// Rule identifier of the HTML syntax checks.
pub const RULE_SYNTAX: &str = "syntax";
/// Rule identifier of the XML parser checks.
pub const RULE_XML: &str = "xml";
/// Rule identifier of the HTML and SVG schema checks.
pub const RULE_SCHEMA: &str = "schema";
/// Rule identifier of the media query check.
pub const RULE_MEDIA_QUERY: &str = "media-query";
/// Rule identifier of the MIME type check of `link`.
pub const RULE_MIME: &str = "mime.link_type";
/// Rule identifier of the `srcset` microsyntax check.
pub const RULE_SRCSET: &str = "srcset.microsyntax";
/// Rule identifier of the `sizes` microsyntax check.
pub const RULE_SIZES: &str = "sizes.microsyntax";
/// Rule identifier of the `autocomplete` microsyntax check.
pub const RULE_AUTOCOMPLETE: &str = "autocomplete.tokens";
/// Rule identifier of the `datetime` attribute check of `time`.
pub const RULE_TIME_DATETIME: &str = "datetime.time";
/// Rule identifier of the URL check of the `href` attribute on `a`.
pub const RULE_HREF_A: &str = "url.a.href";
