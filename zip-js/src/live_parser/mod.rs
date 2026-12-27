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
pub(crate) use script::run_written_inline_script;
pub(crate) use writes::{
    capture_parser_write, discard_parser_writes, executed_written_scripts, note_parser_write,
    note_written_script_executed, parser_write_generation, parser_write_state,
    pop_script_write_offset, push_script_write_offset, record_parser_write_nodes,
};

use crate::realm_local::RealmLocal;
use std::cell::{Cell, RefCell};
use v8::{FunctionCallbackArguments, PinScope, ReturnValue, Value};

/// The number of HTML parses that are active in this realm.
static HTML_PARSERS: RealmLocal<Cell<usize>> = RealmLocal::new(Default::default);

pub(crate) fn html_parser_active() -> bool {
    HTML_PARSERS.with(|count| count.get() > 0)
}

pub(super) fn enter_html_parser() {
    HTML_PARSERS.with(|count| count.set(count.get() + 1));
}

pub(super) fn leave_html_parser() {
    HTML_PARSERS.with(|count| count.set(count.get().saturating_sub(1)));
}

/// The selects the HTML parser has opened and not yet closed. A script that
/// runs inside such a select sees no selectedcontent copy until its end tag.
static PARSING_SELECTS: RealmLocal<RefCell<Vec<zip_dom::NodeId>>> =
    RealmLocal::new(Default::default);

pub(super) fn select_parser_opened(node: zip_dom::NodeId) {
    PARSING_SELECTS.with(|list| {
        let mut list = list.borrow_mut();
        if !list.contains(&node) {
            list.push(node);
        }
    });
}

pub(super) fn select_parser_closed(node: zip_dom::NodeId) {
    PARSING_SELECTS.with(|list| list.borrow_mut().retain(|item| *item != node));
}

pub(crate) fn clear_parsing_selects() {
    PARSING_SELECTS.with(|list| list.borrow_mut().clear());
}

/// Installs the host function that tells JavaScript whether a select is still
/// open in the HTML parser.
pub(crate) fn install(scope: &mut PinScope<'_, '_>) -> Result<(), crate::ScriptError> {
    crate::js_modules::set_function(scope, "__zipSelectIsParsing", select_is_parsing);
    Ok(())
}

fn select_is_parsing(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let node = arguments
        .get(0)
        .to_object(scope)
        .and_then(|object| crate::bindings::node_from_object(scope, object));
    let open = node.is_some_and(|node| PARSING_SELECTS.with(|list| list.borrow().contains(&node)));
    return_value.set(v8::Boolean::new(scope, open).into());
}
