//! Preferred width of the block children of an inline box.

use super::super::collect::{Pending, Walk, collect};
use super::super::lines;
use super::super::style::{Indent, TextStyle};
use zip_dom::NodeId;
use zip_style::PropertyId;

/// Preferred width of one block child of an inline box, in CSS pixels.
///
/// A declared `width` gives the outer width (margins, padding and border
/// included). An `auto` width is the widest of the inline content on one line
/// and of the block children, which is the shrink-to-fit rule of an inline
/// box. `depth` bounds a tree deeper than any page this slice lays out.
pub(super) fn block_preferred(
    walk: &Walk<'_, '_, '_>,
    node: NodeId,
    parent_style: &TextStyle,
    parent_text: &str,
    depth: usize,
) -> f32 {
    if depth > 8 {
        return 0.0;
    }
    let Walk {
        document,
        styles,
        base: available,
        fonts,
        ..
    } = *walk;
    let computed = styles.get(node);
    let (style, text) = super::super::style::resolve(computed, parent_style, parent_text, fonts);
    let metrics = crate::horizontal(computed, available, 0.0);
    if let Some(declared) = crate::length_px(computed, PropertyId::Width, available) {
        let margins = crate::margin_px(computed, PropertyId::MarginLeft, available)
            + crate::margin_px(computed, PropertyId::MarginRight, available);
        return declared + metrics.horizontal_edges() + margins;
    }
    let mut tokens = Vec::new();
    let mut pending = Pending::default();
    if let Some(current) = document.node(node) {
        for child in current.children() {
            let mut first = None;
            collect(
                walk,
                *child,
                &style,
                &text,
                &mut first,
                &mut tokens,
                &mut pending,
            );
        }
    }
    let mut widest = 0.0f32;
    if !tokens.is_empty() {
        let lines = lines::build(&tokens, f32::MAX, Indent::none(), 0.0, fonts);
        widest = lines.iter().map(|line| line.width).fold(0.0, f32::max);
    }
    for child in crate::flow::inline_blocks::children(document, styles, node) {
        widest = widest.max(block_preferred(walk, child, &style, &text, depth + 1));
    }
    widest.max(0.0)
}
