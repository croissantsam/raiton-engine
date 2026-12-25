//! Attribute, content model and schema checks of the HTML and SVG trees.
//!
//! The rules follow the parts of the reference schemas that the WPT
//! `conformance-checkers/` documents cover. A check returns the message text
//! that `messages.json` expects.

mod aria;
mod attrs;
mod content;
mod elements;
mod finish;
mod roles;
mod special;
mod tables;
mod walk;

use crate::RULE_SCHEMA;
use crate::diagnostic::{Diagnostic, Report, Severity};
use dom_tree::{Attribute, Document, Element, Namespace, NodeId};
use std::collections::HashSet;

/// Attributes allowed on every HTML element.
const GLOBAL_ATTRIBUTES: &[&str] = &[
    "accesskey",
    "autocapitalize",
    "autocorrect",
    "autofocus",
    "class",
    "contenteditable",
    "dir",
    "draggable",
    "enterkeyhint",
    "hidden",
    "id",
    "inert",
    "inputmode",
    "is",
    "itemid",
    "itemprop",
    "itemref",
    "itemscope",
    "itemtype",
    "lang",
    "nonce",
    "slot",
    "spellcheck",
    "style",
    "tabindex",
    "title",
    "translate",
    "writingsuggestions",
    "xml:lang",
    "xml:space",
    "about",
    "content",
    "datatype",
    "inlist",
    "prefix",
    "property",
    "rel",
    "resource",
    "rev",
    "typeof",
    "vocab",
];

/// The mode of one element visit.
#[derive(Clone, Copy, PartialEq, Eq)]
enum Mode {
    Normal,
    DlGroup,
}

/// Facts collected before the check walk.
struct Facts {
    datalist_ids: HashSet<String>,
}

/// Checks the whole tree and pushes the schema diagnostics to `report`.
pub(crate) fn check_document(document: &Document, root: NodeId, report: &mut Report, xhtml: bool) {
    let mut facts = Facts {
        datalist_ids: HashSet::new(),
    };
    collect_facts(document, root, &mut facts);
    let mut walker = Walker {
        document,
        facts: &facts,
        report,
        seen_ids: HashSet::new(),
        in_dt: false,
        in_address: false,
        in_footer: false,
        in_header: false,
        in_presentation_table: false,
        xhtml,
        in_a: false,
        in_a_href: false,
    };
    walker.visit(root, None, Mode::Normal);
}

/// Collects the IDs of the `datalist` elements.
fn collect_facts(document: &Document, id: NodeId, facts: &mut Facts) {
    let Some(node) = document.node(id) else {
        return;
    };
    if let Some(element) = node.as_element() {
        if element.name() == "datalist" && is_html(element) {
            if let Some(value) = element.attribute("id") {
                facts.datalist_ids.insert(value.to_owned());
            }
        }
    }
    for &child in node.children() {
        collect_facts(document, child, facts);
    }
}

struct Walker<'a> {
    document: &'a Document,
    facts: &'a Facts,
    report: &'a mut Report,
    seen_ids: HashSet<String>,
    in_dt: bool,
    in_address: bool,
    in_footer: bool,
    in_header: bool,
    in_presentation_table: bool,
    xhtml: bool,
    in_a: bool,
    in_a_href: bool,
}

use self::elements::is_html;
