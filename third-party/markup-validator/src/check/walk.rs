use super::attributes::*;
use super::url_table::*;
use super::*;

/// Checks the source characters and character references.
pub(super) fn check_characters(source: &str, report: &mut Report) {
    for c in source.chars() {
        if characters::is_forbidden(c) {
            report.diagnostics.push(Diagnostic {
                severity: Severity::Error,
                rule: RULE_CHARACTERS,
                message: characters::message(c),
            });
        }
    }
    for _ in 0..characters::zero_references(source) {
        report.diagnostics.push(Diagnostic {
            severity: Severity::Error,
            rule: RULE_CHARACTERS,
            message: "Character reference expands to zero.".to_owned(),
        });
    }
    for message in characters::character_reference_messages(source) {
        report.diagnostics.push(Diagnostic {
            severity: Severity::Error,
            rule: RULE_CHARACTERS,
            message,
        });
    }
    let chars: Vec<char> = source.chars().collect();
    if chars
        .windows(2)
        .any(|pair| pair[0].is_ascii_alphabetic() && (0x300..=0x36f).contains(&(pair[1] as u32)))
    {
        report.diagnostics.push(Diagnostic {
            severity: Severity::Warning,
            rule: RULE_CHARACTERS,
            message: "Text run is not in Unicode Normalization Form C.".to_owned(),
        });
    }
}

/// Walks one node and its children in document order.
pub(super) fn walk(document: &Document, id: NodeId, report: &mut Report) {
    let Some(node) = document.node(id) else {
        return;
    };
    if let Some(element) = node.as_element() {
        report.checked_elements += 1;
        if is_html(element) {
            check_url_attributes(element, report);
            check_microdata(element, report);
            check_required_attributes(element, report);
            check_datetime_attribute(element, report);
            check_time_datetime_attribute(element, report);
            check_mime_type_attribute(element, report);
            check_autocomplete_attribute(element, report);
            check_srcset_sizes(element, report);
            check_media_query(element, report);
        }
        check_svg_path(element, report);
    }
    for &child in node.children() {
        walk(document, child, report);
    }
}

/// Returns true when `element` is in the HTML namespace.
pub(super) fn is_html(element: &Element) -> bool {
    element.namespace_uri() == Namespace::Html.uri()
}

/// Returns true when `element` is in the SVG namespace.
pub(super) fn is_svg(element: &Element) -> bool {
    element.namespace_uri() == Namespace::Svg.uri()
}

/// Checks the URL-valued attributes of one HTML element.
pub(super) fn check_url_attributes(element: &Element, report: &mut Report) {
    let name = element.name();
    for rule in URL_ATTRIBUTES {
        if rule.element != name || !applies(&rule.applies, element) {
            continue;
        }
        let Some(value) = element.attribute(rule.attribute) else {
            continue;
        };
        report.checked_attributes += 1;
        let failure = if rule.absolute {
            url::check_absolute(value, rule.allow_empty)
        } else {
            url::check_iri_ref(value, rule.allow_empty)
        };
        if let Some(failure) = failure {
            let label = if rule.absolute {
                "Bad absolute URL"
            } else {
                "Bad URL"
            };
            let message = format!(
                "Bad value “{value}” for attribute “{}” on element “{name}”: {label}: {}",
                rule.attribute, failure.message
            );
            push(report, failure, message);
        }
    }
}

/// Returns true when the condition of one attribute rule applies.
pub(super) fn applies(condition: &Applies, element: &Element) -> bool {
    let kind = || element.attribute("type").unwrap_or("").trim();
    match condition {
        Applies::Always => true,
        Applies::InputTypeImage => kind().eq_ignore_ascii_case("image"),
        Applies::InputTypeImageOrSubmit => {
            let kind = kind();
            kind.eq_ignore_ascii_case("image") || kind.eq_ignore_ascii_case("submit")
        }
        Applies::InputTypeUrl => kind().eq_ignore_ascii_case("url"),
    }
}

/// Checks the microdata URL attributes of an element with `itemscope`.
pub(super) fn check_microdata(element: &Element, report: &mut Report) {
    if element.attribute("itemscope").is_none() {
        return;
    }
    let name = element.name();
    if let Some(value) = element.attribute("itemid") {
        report.checked_attributes += 1;
        if let Some(failure) = url::check_iri_ref(value, true) {
            let message = format!(
                "Bad value “{value}” for attribute “itemid” on element “{name}”: Bad URL: {}",
                failure.message
            );
            push(report, failure, message);
        }
    }
    if let Some(value) = element.attribute("itemtype") {
        report.checked_attributes += 1;
        check_itemtype(name, value, report);
    }
}

/// Checks the `itemtype` attribute, a set of absolute URLs.
pub(super) fn check_itemtype(element: &str, value: &str, report: &mut Report) {
    let mut tokens = value.split([' ', '\t', '\n', '\x0C', '\r']);
    let mut any = false;
    for token in tokens.by_ref() {
        if token.is_empty() {
            continue;
        }
        any = true;
        if let Some(failure) = url::check_absolute(token, false) {
            let message = format!(
                "Bad value “{value}” for attribute “itemtype” on element “{element}”: Bad absolute URL: {}",
                failure.message
            );
            push(report, failure, message);
            return;
        }
    }
    if !any {
        report.diagnostics.push(Diagnostic {
            severity: Severity::Error,
            rule: RULE_URL_ATTRIBUTES,
            message: format!(
                "Bad value “{value}” for attribute “itemtype” on element “{element}”."
            ),
        });
    }
}
