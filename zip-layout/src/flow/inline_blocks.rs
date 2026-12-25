//! Lifting a block held by an inline wrapper into the block flow.
//!
//! CSS breaks an inline box around a block box: the wrapper and its content
//! become anonymous blocks. The text pass already skips a block child of an
//! inline element, so the block is laid out by nobody. The wrapper yields its
//! blocks to the block children of its parent: they take the wrapper's place in
//! the block flow, and what is left of the wrapper (text, inline elements) is
//! collected by the text pass of the parent. The reference pages of
//! `block-in-inline` put the same blocks directly in the parent and their text
//! through the same text pass, so the two agree.

use crate::*;
use zip_dom::{Document, NodeId};
use zip_style::ComputedStyles;

/// Elements whose content is not content of the page.
const SILENT: [&str; 6] = ["script", "style", "template", "noscript", "title", "head"];

/// Returns the children of `parent` to lay out in the block flow, in order.
///
/// A block-level child keeps its place. The blocks of an inline wrapper take
/// the wrapper's place: the text pass skips a block child of an inline element,
/// and the inline content of the wrapper keeps its place in the text pass, so
/// the wrapper yields its blocks whether or not it has text around them.
pub(crate) fn children(
    document: &Document,
    styles: &ComputedStyles<'_>,
    parent: NodeId,
) -> Vec<NodeId> {
    let Some(node) = document.node(parent) else {
        return Vec::new();
    };
    let mut list = Vec::new();
    for child in node.children() {
        let Some(current) = document.node(*child) else {
            continue;
        };
        if current.as_element().is_none() {
            continue;
        }
        if block_level(document, *child, styles) {
            list.push(*child);
        } else {
            let mut lifted = Vec::new();
            if lift(document, styles, *child, &mut lifted) {
                list.extend(lifted);
            }
        }
    }
    list
}

/// Reports whether a node is laid out in the block flow.
fn block_level(document: &Document, node: NodeId, styles: &ComputedStyles<'_>) -> bool {
    let style = styles.get(node);
    is_block_child(document, node, styles)
        || flex::is_flex(style)
        || grid::is_grid(style)
        || float::block_level(style)
        || float::side(style).is_some()
        || scheme(style) == Scheme::Absolute
}

/// Collects the blocks that an inline element holds, and reports whether the
/// element can be replaced by them.
///
/// `blocks` is left as it was when the element cannot be lifted.
fn lift(
    document: &Document,
    styles: &ComputedStyles<'_>,
    node: NodeId,
    blocks: &mut Vec<NodeId>,
) -> bool {
    let Some(current) = document.node(node) else {
        return false;
    };
    if current.as_element().is_none() {
        return false;
    }
    let computed = styles.get(node);
    let display = computed.map_or("inline", |style| style.get(zip_style::PropertyId::Display));
    if display.eq_ignore_ascii_case("none") {
        return true;
    }
    if scheme(computed) != Scheme::Flow || float::side(computed).is_some() {
        // A floating or positioned wrapper is a box out of the flow, and its
        // block keeps that place with it.
        return false;
    }
    if !display.is_empty() && !display.eq_ignore_ascii_case("inline") {
        // An inline-block, a table cell or any other display the wrapper is
        // not a plain inline box.
        return false;
    }
    let mut local = Vec::new();
    for child in current.children() {
        let Some(inner) = document.node(*child) else {
            continue;
        };
        if inner.data().as_text().is_some() {
            // Text of the wrapper stays in the text pass of the block it is
            // laid out in, which lays it out after the block children.
            continue;
        }
        if inner.as_element().is_none() {
            continue;
        }
        if silent_or_none(document, *child, styles) {
            continue;
        }
        if block_level(document, *child, styles) {
            local.push(*child);
            continue;
        }
        // Inline content of the wrapper: a `<br>`, a `textarea`, an
        // inline-block or a positioned box. It stays in the line of the block,
        // which the text pass lays out.
        if inline_content(document, *child, styles) {
            continue;
        }
        if !lift(document, styles, *child, &mut local) {
            return false;
        }
    }
    blocks.extend(local);
    true
}

/// Reports whether an element is not content of the page at all.
fn silent_or_none(document: &Document, node: NodeId, styles: &ComputedStyles<'_>) -> bool {
    let Some(element) = document.node(node).and_then(|node| node.as_element()) else {
        return false;
    };
    if SILENT
        .iter()
        .any(|silent| element.qualified_name().eq_ignore_ascii_case(silent))
    {
        return true;
    }
    styles.get(node).is_some_and(|style| {
        style
            .get(zip_style::PropertyId::Display)
            .eq_ignore_ascii_case("none")
    })
}

/// Reports whether an element is inline content rather than a wrapper that can
/// hold a block of its own.
fn inline_content(document: &Document, node: NodeId, styles: &ComputedStyles<'_>) -> bool {
    let Some(element) = document.node(node).and_then(|node| node.as_element()) else {
        return false;
    };
    let name = element.qualified_name();
    if name.eq_ignore_ascii_case("br") || name.eq_ignore_ascii_case("textarea") {
        return true;
    }
    let computed = styles.get(node);
    computed.is_some_and(|style| {
        style
            .get(zip_style::PropertyId::Display)
            .eq_ignore_ascii_case("inline-block")
    }) || scheme(computed) != Scheme::Flow
}
