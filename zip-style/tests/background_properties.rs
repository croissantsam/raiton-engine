//! Cascade of the four background layer properties and of `text-box-trim`.
//!
//! The crate has no `src/tests.rs`, and a new module would need a line in
//! `lib.rs`, so these tests use the public API from an integration test.

use zip_dom::{Document, NodeId, parse_document};
use zip_style::{ComputedStyle, ComputedStyles, PropertyId, StyleSheet, query_selector};

/// Returns the first element that matches `selector`.
fn node(document: &Document, selector: &str) -> NodeId {
    query_selector(document, document.root(), selector)
        .expect("selector parses")
        .expect("element exists")
}

/// Computes the style of every element and returns the one that matches
/// `selector`.
fn style_of<'a>(
    document: &'a Document,
    styles: &'a ComputedStyles<'a>,
    selector: &str,
) -> &'a ComputedStyle<'a> {
    styles.get(node(document, selector)).expect("style exists")
}

/// Reports whether one property holds `expected`, ignoring ASCII case.
fn holds(style: &ComputedStyle<'_>, property: PropertyId, expected: &str) -> bool {
    style.get(property).eq_ignore_ascii_case(expected)
}

#[test]
fn background_shorthand_fills_the_layer() {
    let document = parse_document(
        "<div style=\"background: linear-gradient(red, blue) 0 0/2ch 2ch no-repeat\">x</div>",
    );
    let empty: [&StyleSheet<'_>; 0] = [];
    let styles = ComputedStyles::compute(&document, &empty);
    let style = style_of(&document, &styles, "div");
    assert!(holds(style, PropertyId::BackgroundRepeat, "no-repeat"));
    assert!(holds(style, PropertyId::BackgroundPosition, "0 0"));
    assert!(holds(style, PropertyId::BackgroundSize, "2ch 2ch"));
    assert!(
        style
            .get(PropertyId::BackgroundImage)
            .starts_with("linear-gradient(")
    );
}

#[test]
fn background_longhands_keep_their_form_and_drop_a_bad_one() {
    let document = parse_document(
        "<div style=\"background-repeat: sparkle; background-clip: padding-box; \
         background-size: 50% auto; background-position: right 4px\">a</div>\
         <p style=\"background-repeat: repeat-x; background-size: cover\">b</p>",
    );
    let empty: [&StyleSheet<'_>; 0] = [];
    let styles = ComputedStyles::compute(&document, &empty);
    let first = style_of(&document, &styles, "div");
    // An unknown keyword drops the whole declaration, so the initial value stays.
    assert!(holds(first, PropertyId::BackgroundRepeat, "repeat"));
    assert!(holds(first, PropertyId::BackgroundClip, "padding-box"));
    assert!(holds(first, PropertyId::BackgroundSize, "50% auto"));
    assert!(holds(first, PropertyId::BackgroundPosition, "right 4px"));
    let second = style_of(&document, &styles, "p");
    assert!(holds(second, PropertyId::BackgroundRepeat, "repeat-x"));
    assert!(holds(second, PropertyId::BackgroundSize, "cover"));
}

#[test]
fn text_box_trim_keeps_its_keywords_only() {
    let document = parse_document(
        "<div style=\"text-box-trim: trim-both\">a</div>\
         <p style=\"text-box-trim: sparkle\">b</p>\
         <span style=\"text-box-trim: trim-start\">c</span>",
    );
    let empty: [&StyleSheet<'_>; 0] = [];
    let styles = ComputedStyles::compute(&document, &empty);
    assert!(holds(
        style_of(&document, &styles, "div"),
        PropertyId::TextBoxTrim,
        "trim-both"
    ));
    assert!(holds(
        style_of(&document, &styles, "p"),
        PropertyId::TextBoxTrim,
        "none"
    ));
    // The property does not inherit, so the span keeps its own declaration.
    assert!(holds(
        style_of(&document, &styles, "span"),
        PropertyId::TextBoxTrim,
        "trim-start"
    ));
}
