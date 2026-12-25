//! Parsing that runs the scripts of a document as it reads them.
//!
//! A normal parse builds the whole tree, and the host runs the scripts later.
//! A browser interleaves the two: a `script` element runs when its end tag is
//! read, before the parser reads the next token. This module gives the HTML
//! and XML parsers a sink and hooks that run each script in the open realm and
//! announce the parser writes to `MutationObserver` before the next script.

mod helpers;
mod parse;
mod script;
mod sink;
mod writes;

pub(crate) use parse::{parse_html_live, parse_xml_live};
pub(crate) use writes::capture_parser_write;
