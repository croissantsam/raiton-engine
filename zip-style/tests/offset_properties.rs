//! Cascade of the three `offset-*` properties of a motion path.
//!
//! The layout reads the declared text, so the cascade only keeps a form the
//! reader can use and drops the others.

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
fn offset_path_keeps_a_shape_and_drops_an_unknown_form() {
    let document = parse_document(
        "<div id=\"a\" style=\"offset-path: ray(135deg closest-side) border-box\"></div>\
         <div id=\"b\" style=\"offset-path: sparkle(1)\"></div>",
    );
    let empty: [&StyleSheet<'_>; 0] = [];
    let styles = ComputedStyles::compute(&document, &empty);
    let kept = style_of(&document, &styles, "#a");
    assert!(holds(
        kept,
        PropertyId::OffsetPath,
        "ray(135deg closest-side) border-box"
    ));
    let dropped = style_of(&document, &styles, "#b");
    assert!(holds(dropped, PropertyId::OffsetPath, "none"));
}

#[test]
fn offset_distance_and_rotate_keep_a_usable_form() {
    let document = parse_document(
        "<div id=\"a\" style=\"offset-distance: 120%; offset-rotate: auto 30deg\"></div>\
         <div id=\"b\" style=\"offset-distance: far; offset-rotate: 30\"></div>",
    );
    let empty: [&StyleSheet<'_>; 0] = [];
    let styles = ComputedStyles::compute(&document, &empty);
    let kept = style_of(&document, &styles, "#a");
    assert!(holds(kept, PropertyId::OffsetDistance, "120%"));
    assert!(holds(kept, PropertyId::OffsetRotate, "auto 30deg"));
    let dropped = style_of(&document, &styles, "#b");
    assert!(holds(dropped, PropertyId::OffsetDistance, "0px"));
    assert!(holds(dropped, PropertyId::OffsetRotate, "auto"));
}
