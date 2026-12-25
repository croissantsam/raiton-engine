//! Cascade of `box-sizing` and the flattening of unconditionally applicable
//! `@media` blocks.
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
fn box_sizing_keeps_the_two_box_models_and_does_not_inherit() {
    let document = parse_document(
        "<div style=\"box-sizing: border-box\"><span>x</span></div>\
         <p style=\"box-sizing: sparkle\">y</p>",
    );
    let empty: [&StyleSheet<'_>; 0] = [];
    let styles = ComputedStyles::compute(&document, &empty);
    assert!(holds(
        style_of(&document, &styles, "div"),
        PropertyId::BoxSizing,
        "border-box"
    ));
    assert!(holds(
        style_of(&document, &styles, "span"),
        PropertyId::BoxSizing,
        "content-box"
    ));
    assert!(holds(
        style_of(&document, &styles, "p"),
        PropertyId::BoxSizing,
        "content-box"
    ));
}

#[test]
fn media_blocks_for_the_screen_are_flattened() {
    let css = "div { width: 1px }\
               @media screen { div { width: 2px } }\
               @media print { div { width: 3px } }\
               @media all { p { width: 4px } }\
               @media (min-width: 500px) { p { width: 5px } }";
    let sheet = StyleSheet::parse(css).expect("sheet parses");
    let widths: Vec<&str> = sheet
        .rules()
        .iter()
        .map(|rule| rule.declarations()[0].value())
        .collect();
    // The default viewport is 800 by 600, so the min-width query applies.
    assert_eq!(widths, ["1px", "2px", "4px", "5px"]);
    // The print block is kept but not applied.
    assert_eq!(sheet.at_rules(), 1);
}

#[test]
fn flow_properties_keep_their_declared_values() {
    let document = parse_document(
        "<div style=\"clear: both; direction: rtl; flex-wrap: wrap reverse\">x</div>\
         <p style=\"flex-wrap: wrap balance; align-content: center\">y</p>",
    );
    let empty: [&StyleSheet<'_>; 0] = [];
    let styles = ComputedStyles::compute(&document, &empty);
    let div = style_of(&document, &styles, "div");
    assert!(holds(div, PropertyId::Clear, "both"));
    assert!(holds(div, PropertyId::Direction, "rtl"));
    assert!(holds(div, PropertyId::FlexWrap, "nowrap"));
    let p = style_of(&document, &styles, "p");
    assert!(holds(p, PropertyId::FlexWrap, "wrap balance"));
    assert!(holds(p, PropertyId::AlignContent, "center"));
}
