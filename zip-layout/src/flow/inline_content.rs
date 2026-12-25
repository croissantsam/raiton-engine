//! Inline-content segmentation helpers of the block flow.

use super::inline_blocks;
use crate::*;
use zip_dom::{Document, NodeId};
use zip_style::ComputedStyles;

/// Sets the owning box index of every run added from `start` onward.
pub(super) fn mark_runs(runs: &mut [TextRun], start: usize, index: usize) {
    for run in &mut runs[start..] {
        run.owner = Some(index as u32);
    }
}

/// Returns how many block children come before one inline run that sits
/// strictly between two blocks, when that run is the only inline content of
/// the box. `None` leaves the usual leading, trailing and single-pass layout.
pub(super) fn inline_segment_split(
    document: &Document,
    styles: &ComputedStyles<'_>,
    node: NodeId,
) -> Option<usize> {
    let current = document.node(node)?;
    let blocks = inline_blocks::children(document, styles, node);
    if blocks.is_empty() {
        return None;
    }
    let mut block_index = 0usize;
    let mut split = None;
    let mut after_split = false;
    let mut direct_blocks = 0usize;
    for child in current.children() {
        let Some(inner) = document.node(*child) else {
            continue;
        };
        if let Some(text) = inner.data().as_text() {
            if text.trim().is_empty() {
                continue;
            }
            if block_index == 0 || block_index >= blocks.len() {
                return None;
            }
            if after_split {
                return None;
            }
            split.get_or_insert(block_index);
            after_split = true;
            continue;
        }
        let Some(element) = inner.data().as_element() else {
            continue;
        };
        let name = element.qualified_name();
        if ["script", "style", "template", "noscript", "title", "head"]
            .iter()
            .any(|silent| name.eq_ignore_ascii_case(silent))
        {
            continue;
        }
        let computed = styles.get(*child);
        if computed.is_some_and(|style| style.get(PropertyId::Display).eq_ignore_ascii_case("none"))
            || scheme(computed) == Scheme::Absolute
            || float::side(computed).is_some()
        {
            continue;
        }
        if blocks.contains(child) {
            if after_split {
                after_split = false;
            }
            block_index += 1;
            direct_blocks += 1;
            continue;
        }
        if inline_element_has_content(document, styles, *child) {
            if block_index == 0 || block_index >= blocks.len() || after_split {
                return None;
            }
            split.get_or_insert(block_index);
            after_split = true;
        }
    }
    if direct_blocks != blocks.len() {
        return None;
    }
    split
}

/// Reports whether the inline content of a block comes before its first block
/// child. This covers an inline element with text and generated `::before`
/// text, so the text pass can lay it out ahead of the block children.
pub(super) fn has_leading_inline_content(
    document: &Document,
    styles: &ComputedStyles<'_>,
    node: NodeId,
) -> bool {
    if styles
        .before_text(node)
        .is_some_and(|text| !text.is_empty())
    {
        return true;
    }
    let Some(current) = document.node(node) else {
        return false;
    };
    for child in current.children() {
        let Some(inner) = document.node(*child) else {
            continue;
        };
        if let Some(text) = inner.data().as_text() {
            if !text.trim().is_empty() {
                return true;
            }
            continue;
        }
        let Some(element) = inner.data().as_element() else {
            continue;
        };
        let name = element.qualified_name();
        if ["script", "style", "template", "noscript", "title", "head"]
            .iter()
            .any(|silent| name.eq_ignore_ascii_case(silent))
        {
            continue;
        }
        let computed = styles.get(*child);
        if computed.is_some_and(|style| style.get(PropertyId::Display).eq_ignore_ascii_case("none"))
            || scheme(computed) == Scheme::Absolute
            || float::side(computed).is_some()
        {
            continue;
        }
        if is_block_child(document, *child, styles)
            || flex::is_flex(computed)
            || grid::is_grid(computed)
            || float::block_level(computed)
        {
            return false;
        }
        if inline_element_has_content(document, styles, *child) {
            return true;
        }
    }
    false
}

/// Reports whether an inline element renders inline content before any block
/// child of its parent.
pub(super) fn inline_element_has_content(
    document: &Document,
    styles: &ComputedStyles<'_>,
    node: NodeId,
) -> bool {
    if styles
        .before_text(node)
        .is_some_and(|text| !text.is_empty())
        || styles.after_text(node).is_some_and(|text| !text.is_empty())
    {
        return true;
    }
    let Some(current) = document.node(node) else {
        return false;
    };
    let Some(element) = current.as_element() else {
        return false;
    };
    let name = element.qualified_name();
    if name.eq_ignore_ascii_case("br")
        || name.eq_ignore_ascii_case("textarea")
        || crate::image::is_image_element(document, node)
    {
        return true;
    }
    let computed = styles.get(node);
    if computed.is_some_and(|style| {
        style
            .get(PropertyId::Display)
            .eq_ignore_ascii_case("inline-block")
    }) || scheme(computed) != Scheme::Flow
    {
        return true;
    }
    for child in current.children() {
        let Some(inner) = document.node(*child) else {
            continue;
        };
        if let Some(text) = inner.data().as_text() {
            if !text.trim().is_empty() {
                return true;
            }
            continue;
        }
        if inner.as_element().is_none() {
            continue;
        }
        if inline_element_has_content(document, styles, *child) {
            return true;
        }
    }
    false
}
