//! Checks a parsed HTML document and records the diagnostics.

mod attributes;
mod url_table;
mod walk;

use self::walk::{check_characters, walk};
use crate::autocomplete;
use crate::characters;
use crate::datetime;
use crate::diagnostic::{Diagnostic, Report, Severity};
use crate::mime;
use crate::schema;
use crate::sizes;
use crate::srcset;
use crate::syntax;
use crate::time_datetime;
use crate::url::{self, Failure};
use crate::{
    RULE_AUTOCOMPLETE, RULE_CHARACTERS, RULE_DATETIME, RULE_MEDIA_QUERY, RULE_MIME,
    RULE_REQUIRED_ATTRIBUTES, RULE_SCHEMA, RULE_SIZES, RULE_SRCSET, RULE_SYNTAX,
    RULE_TIME_DATETIME, RULE_URL_ATTRIBUTES, RULE_XML,
};
use dom_tree::{Document, Element, Namespace, NodeId};

/// The URL rule of one element and attribute pair.
struct UrlAttribute {
    element: &'static str,
    attribute: &'static str,
    /// True when an empty or whitespace-only value passes.
    allow_empty: bool,
    /// The condition under which the attribute takes that URL datatype.
    applies: Applies,
    /// True when the datatype is an absolute URL.
    absolute: bool,
}

/// What an element must have for one attribute rule to apply.
enum Applies {
    Always,
    InputTypeImage,
    InputTypeImageOrSubmit,
    InputTypeUrl,
}

use Applies::{Always, InputTypeImage, InputTypeImageOrSubmit, InputTypeUrl};

/// Checks one HTML document.
///
/// The document is parsed with the `dom-tree` brick. The report states which
/// elements and attributes were inspected, so a caller can tell the work that
/// was done from a checker that found nothing only because it ran no rule.
#[must_use]
pub fn check_html(source: &str) -> Report {
    let document = dom_tree::parse_document(source);
    let mut report = Report {
        diagnostics: Vec::new(),
        checked_elements: 0,
        checked_attributes: 0,
        rules: vec![
            RULE_CHARACTERS,
            RULE_URL_ATTRIBUTES,
            RULE_REQUIRED_ATTRIBUTES,
            RULE_DATETIME,
            RULE_MIME,
            RULE_SRCSET,
            RULE_SIZES,
            RULE_AUTOCOMPLETE,
            RULE_TIME_DATETIME,
            RULE_SCHEMA,
            RULE_SYNTAX,
        ],
    };
    check_characters(source, &mut report);
    let root = document.root();
    schema::check_document(&document, root, &mut report, false);
    let char_count = report
        .diagnostics
        .iter()
        .take_while(|diagnostic| diagnostic.rule != RULE_SCHEMA)
        .count();
    let schema_diagnostics = report.diagnostics.split_off(char_count);
    walk(&document, root, &mut report);
    let walk_diagnostics = std::mem::take(&mut report.diagnostics);
    let syntax_messages = syntax::check_source(source);
    let is_priority = |message: &str| {
        message.starts_with("Start tag “input” seen in “table”.")
            || message.starts_with("Bad start tag in “picture” in “noscript” in “head”.")
    };
    let is_p_implied =
        |message: &str| message == "End tag “p” implied, but there were open elements.";
    let schema_starts_with_p_child = schema_diagnostics.first().is_some_and(|diagnostic| {
        diagnostic
            .message
            .starts_with("Element “p” not allowed as child of element “")
    });
    let mut prioritized: Vec<String> = Vec::new();
    let mut p_implied: Vec<String> = Vec::new();
    let mut late: Vec<String> = Vec::new();
    for message in syntax_messages {
        if is_priority(&message) {
            prioritized.push(message);
        } else if is_p_implied(&message) {
            if schema_starts_with_p_child {
                prioritized.push(message);
            } else {
                p_implied.push(message);
            }
        } else {
            late.push(message);
        }
    }
    let push_syntax = |report: &mut Report, message: String| {
        report.diagnostics.push(Diagnostic {
            severity: Severity::Error,
            rule: RULE_SYNTAX,
            message,
        });
    };
    for message in prioritized {
        push_syntax(&mut report, message);
    }
    report.diagnostics.extend(schema_diagnostics);
    report.diagnostics.extend(walk_diagnostics);
    for message in p_implied.into_iter().chain(late) {
        push_syntax(&mut report, message);
    }
    report
}

/// Checks one XHTML document parsed as XML.
pub fn check_xhtml(source: &str) -> Report {
    let parsed = crate::xml::parse_xml(source);
    let document = parsed.document;
    let mut report = Report {
        diagnostics: Vec::new(),
        checked_elements: 0,
        checked_attributes: 0,
        rules: vec![
            RULE_CHARACTERS,
            RULE_XML,
            RULE_URL_ATTRIBUTES,
            RULE_REQUIRED_ATTRIBUTES,
            RULE_DATETIME,
            RULE_MIME,
            RULE_MEDIA_QUERY,
            RULE_SRCSET,
            RULE_SIZES,
            RULE_AUTOCOMPLETE,
            RULE_TIME_DATETIME,
            RULE_SCHEMA,
        ],
    };
    if let Some(error) = parsed.error {
        report.diagnostics.push(Diagnostic {
            severity: Severity::Error,
            rule: RULE_XML,
            message: error,
        });
    }
    check_characters(source, &mut report);
    let root = document.root();
    schema::check_document(&document, root, &mut report, true);
    walk(&document, root, &mut report);
    report
}
