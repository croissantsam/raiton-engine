//! Local conformance-checker cases for XML entities.
//!
//! The WPT `conformance-checkers/` suite has no document that declares a
//! custom entity. These cases run the XHTML entry point with the diagnostic
//! text of the XML and XHTML rules.

use markup_validator::{Diagnostic, RULE_TIME_DATETIME, RULE_XML, Report, Severity, check_xhtml};

/// The format failure that the `datetime` check reports for a bad literal.
const DATE_FORMAT_ERROR: &str =
    "Bad time-datetime: The literal did not satisfy the time-datetime format.";

/// Builds a minimal XHTML document with `doctype` and `body`.
fn document(doctype: &str, body: &str) -> String {
    format!(
        "{doctype}<html xmlns=\"http://www.w3.org/1999/xhtml\">\
         <head><title>t</title></head><body>{body}</body></html>"
    )
}

/// Builds a DOCTYPE with an internal subset that holds `declarations`.
fn with_subset(declarations: &str) -> String {
    format!("<!DOCTYPE html [ {declarations} ]>")
}

/// Returns the first diagnostic that is not informational.
fn first_failure(report: &Report) -> Option<&Diagnostic> {
    report
        .diagnostics
        .iter()
        .find(|diagnostic| diagnostic.severity != Severity::Info)
}

/// Asserts that `source` has no error and no warning.
fn assert_valid(name: &str, source: &str) {
    let report = check_xhtml(source);
    assert!(
        report.checked_elements > 0,
        "{name}: the checker inspected no element"
    );
    if let Some(diagnostic) = first_failure(&report) {
        panic!(
            "{name}: unexpected {:?}: {}",
            diagnostic.severity, diagnostic.message
        );
    }
}

/// Asserts the first error of `source`, its rule and its message.
fn assert_error(name: &str, source: &str, rule: &str, message: &str) {
    let report = check_xhtml(source);
    let Some(diagnostic) = report
        .diagnostics
        .iter()
        .find(|diagnostic| diagnostic.severity == Severity::Error)
    else {
        panic!("{name}: expected an error but saw none");
    };
    assert_eq!(diagnostic.rule, rule, "{name}: rule");
    assert_eq!(diagnostic.message, message, "{name}: message");
}

/// Builds the error message of an invalid `datetime` value on `time`.
fn bad_datetime(value: &str) -> String {
    format!("Bad value “{value}” for attribute “datetime” on element “time”: {DATE_FORMAT_ERROR}")
}

/// Builds nested entity declarations whose last value is a valid date.
fn nested_declarations(depth: usize) -> String {
    let mut declarations = String::new();
    for level in 1..=depth {
        let value = if level == depth {
            "2020-01-01".to_owned()
        } else {
            format!("&e{};", level + 1)
        };
        declarations.push_str(&format!("<!ENTITY e{level} '{value}'> "));
    }
    with_subset(&declarations)
}

#[test]
fn predefined_and_numeric_entities() {
    let source = document(
        "",
        "<p>&amp; &lt; &gt; &quot; &apos; &#65; &#x41; &#xE9;</p>",
    );
    assert_valid("predefined and numeric references in text", &source);

    let source = document(
        "",
        "<time datetime=\"&#50;&#48;&#50;&#48;&#45;&#48;&#49;&#45;&#48;&#49;\">a</time>\
         <time datetime=\"&#x32;020-01-01\">b</time>",
    );
    assert_valid("numeric references in attributes", &source);

    let source = document("", "<time datetime=\"&amp;&lt;&gt;&quot;&apos;\">x</time>");
    assert_error(
        "predefined references expand to special characters",
        &source,
        RULE_TIME_DATETIME,
        &bad_datetime("&<>\"'"),
    );

    let source = document("", "<time datetime=\"&#65;&#x42;&#xE9;&#x1F600;\">x</time>");
    assert_error(
        "numeric references expand to Unicode",
        &source,
        RULE_TIME_DATETIME,
        &bad_datetime("ABé😀"),
    );

    let source = document("", "<p>&#x110000;</p>");
    assert_error(
        "out-of-range numeric reference",
        &source,
        RULE_XML,
        "Bad character reference in text.",
    );

    let source = document("", "<p>&amp</p>");
    assert_error(
        "reference without a semicolon",
        &source,
        RULE_XML,
        "Bad character reference in text.",
    );
}

#[test]
fn ignored_entities_and_doctype_identifiers() {
    let declarations = "<!ENTITY % pe 'ignored'> \
        <!ENTITY ext SYSTEM 'http://example.com/ext.dtd'> \
        <!ENTITY pub PUBLIC '-//Example//EN' 'http://example.com/pub.dtd'> \
        <!ELEMENT html ANY> <!ATTLIST html lang CDATA #IMPLIED> \
        <!-- comment --> <?pi data?> <!ENTITY ok '2020-01-01'>";
    let source = document(
        &with_subset(declarations),
        "<time datetime=\"&ok;\">x</time>",
    );
    assert_valid(
        "parameter, external and markup declarations are skipped",
        &source,
    );

    let source = document(
        "<!DOCTYPE html PUBLIC \"-//W3C//DTD XHTML 1.0 Strict//EN\" \
         \"http://www.w3.org/TR/xhtml1/DTD/xhtml1-strict.dtd\" \
         [ <!ENTITY d '2020-01-01'> ]>",
        "<time datetime=\"&d;\">x</time>",
    );
    assert_valid("DOCTYPE PUBLIC identifier and internal subset", &source);

    let source = document(
        "<!DOCTYPE html SYSTEM 'about:legacy-compat' [ <!ENTITY d '2020-01-01'> ]>",
        "<time datetime=\"&d;\">x</time>",
    );
    assert_valid("DOCTYPE SYSTEM identifier and internal subset", &source);

    let skipped = with_subset("<!ENTITY % pe 'x'> <!ENTITY ext SYSTEM 'x'>");
    let source = document(&skipped, "<p>&ext;</p>");
    assert_error(
        "external entity reference is undeclared",
        &source,
        RULE_XML,
        "Undeclared entity “ext” in text.",
    );

    let skipped = with_subset("<!ENTITY % pe 'x'>");
    let source = document(&skipped, "<p>&pe;</p>");
    assert_error(
        "parameter entity reference is undeclared",
        &source,
        RULE_XML,
        "Undeclared entity “pe” in text.",
    );

    let source = document("", "<p title=\"&missing;\"></p>");
    assert_error(
        "undeclared entity in an attribute",
        &source,
        RULE_XML,
        "Undeclared entity “missing” in “p”.",
    );
}

#[test]
fn duplicate_and_special_character_entities() {
    let first_wins = with_subset("<!ENTITY dup '2020-01-01'> <!ENTITY dup 'not-a-date'>");
    let source = document(&first_wins, "<time datetime=\"&dup;\">x</time>");
    assert_valid("the first duplicate declaration wins", &source);

    let first_bad = with_subset("<!ENTITY dup 'not-a-date'> <!ENTITY dup '2020-01-01'>");
    let source = document(&first_bad, "<time datetime=\"&dup;\">x</time>");
    assert_error(
        "later duplicate declaration is ignored",
        &source,
        RULE_TIME_DATETIME,
        &bad_datetime("not-a-date"),
    );

    let declarations = "<!ENTITY quoted 'He said \"hi\" > [ok] &amp; left'> \
        <!ENTITY special '&lt;&amp;&gt;&quot;&apos;'>";
    let source = document(&with_subset(declarations), "<p>&quoted; &special;</p>");
    assert_valid("special characters in entity values", &source);

    let quoted = with_subset("<!ENTITY quoted 'He said \"hi\" > [ok] &amp; left'>");
    let source = document(&quoted, "<time datetime=\"&quoted;\">x</time>");
    assert_error(
        "special characters expand in attributes",
        &source,
        RULE_TIME_DATETIME,
        &bad_datetime("He said \"hi\" > [ok] & left"),
    );

    let special = with_subset("<!ENTITY special '&lt;&amp;&gt;&quot;&apos;'>");
    let source = document(&special, "<time datetime=\"&special;\">x</time>");
    assert_error(
        "predefined references expand inside a custom entity",
        &source,
        RULE_TIME_DATETIME,
        &bad_datetime("<&>\"'"),
    );
}

#[test]
fn recursive_and_deep_entities() {
    let self_loop = with_subset("<!ENTITY loop '&loop;'>");
    let source = document(&self_loop, "<p>&loop;</p>");
    assert_error(
        "self-recursive entity",
        &source,
        RULE_XML,
        "Entity references are nested too deeply in text.",
    );

    let mutual = with_subset("<!ENTITY a '&b;'> <!ENTITY b '&a;'>");
    let source = document(&mutual, "<p title=\"&a;\"></p>");
    assert_error(
        "mutually recursive entity",
        &source,
        RULE_XML,
        "Entity references are nested too deeply in “p”.",
    );

    let within_limit = nested_declarations(16);
    let source = document(&within_limit, "<time datetime=\"&e1;\">x</time>");
    assert_valid("entities nested 16 levels deep", &source);

    let too_deep = nested_declarations(17);
    let source = document(&too_deep, "<p>&e1;</p>");
    assert_error(
        "entities nested past the limit",
        &source,
        RULE_XML,
        "Entity references are nested too deeply in text.",
    );

    let mut doubling = format!("<!ENTITY level0 '{}'> ", "x".repeat(1024));
    for level in 1..=11 {
        let previous = level - 1;
        doubling.push_str(&format!(
            "<!ENTITY level{level} '&level{previous};&level{previous};'> "
        ));
    }
    let source = document(&with_subset(&doubling), "<p>&level11;</p>");
    assert_error(
        "entity expansion past 1 MiB",
        &source,
        RULE_XML,
        "Entity expansion is too large in text.",
    );
}

#[test]
fn invalid_declarations() {
    let source = document(&with_subset("<!ENTITY \"x\">"), "<p>x</p>");
    assert_error(
        "missing entity name",
        &source,
        RULE_XML,
        "Invalid entity declaration.",
    );

    let source = document(&with_subset("<!ENTITY a>"), "<p>x</p>");
    assert_error(
        "missing entity value",
        &source,
        RULE_XML,
        "Invalid entity declaration “a”.",
    );

    let source = document(&with_subset("<!ENTITY a 'x' junk>"), "<p>x</p>");
    assert_error(
        "extra text after entity value",
        &source,
        RULE_XML,
        "Invalid entity declaration “a”.",
    );

    let source = document(&with_subset("<!ENTITY a 'x>"), "<p>x</p>");
    assert_error(
        "unclosed entity literal",
        &source,
        RULE_XML,
        "Unclosed entity declaration “a”.",
    );

    let source = document(&with_subset("garbage"), "<p>x</p>");
    assert_error(
        "invalid internal subset content",
        &source,
        RULE_XML,
        "Invalid content in the DOCTYPE internal subset.",
    );

    let source = "<!DOCTYPE html [ <!ENTITY a 'x'>";
    assert_error(
        "unclosed internal subset",
        source,
        RULE_XML,
        "Unclosed DOCTYPE internal subset.",
    );
}
