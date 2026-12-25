//! Column spanners that span every column of a multi-column container.

use crate::*;
use zip_dom::{Document, NodeId};
use zip_style::ComputedStyles;

/// Reports whether the style makes a box span all columns.
pub(super) fn is_spanner(style: Option<&ComputedStyle<'_>>) -> bool {
    style.is_some_and(|style| {
        style
            .get(PropertyId::ColumnSpan)
            .trim()
            .eq_ignore_ascii_case("all")
    })
}

/// Returns the spanners when every child is a spanner or a plain block wrapper
/// around spanners only; returns nothing otherwise.
///
/// A plain wrapper has no own text, no visible background, border or padding,
/// no margins and no size of its own, so lifting its spanners out of it keeps
/// the same painted pixels and lets the spanners span the columns.
pub(super) fn flatten(
    document: &Document,
    styles: &ComputedStyles<'_>,
    children: &[NodeId],
) -> Option<Vec<NodeId>> {
    if children.is_empty() {
        return None;
    }
    let mut out = Vec::new();
    for child in children {
        collect(document, styles, *child, &mut out)?;
    }
    (!out.is_empty()).then_some(out)
}

fn collect(
    document: &Document,
    styles: &ComputedStyles<'_>,
    node: NodeId,
    out: &mut Vec<NodeId>,
) -> Option<()> {
    let style = styles.get(node);
    if is_spanner(style) && block_level(style) {
        out.push(node);
        return Some(());
    }
    if !plain_wrapper(style) {
        return None;
    }
    let current = document.node(node)?;
    let mut had_child = false;
    for child in current.children() {
        let inner = document.node(*child)?;
        if let Some(text) = inner.data().as_text().or_else(|| inner.data().as_cdata()) {
            if text.chars().any(|character| !character.is_whitespace()) {
                return None;
            }
            continue;
        }
        if inner.as_element().is_none() {
            continue;
        }
        had_child = true;
        collect(document, styles, *child, out)?;
    }
    had_child.then_some(())
}

/// Reports whether the display is block-level, so `column-span: all` applies.
fn block_level(style: Option<&ComputedStyle<'_>>) -> bool {
    let Some(style) = style else {
        return true;
    };
    let display = style.get(PropertyId::Display).trim().to_ascii_lowercase();
    display.is_empty()
        || display == "block"
        || display == "flow-root"
        || display == "list-item"
        || display == "table"
        || display == "flex"
        || display == "grid"
}

fn zero(value: &str) -> bool {
    let value = value.trim();
    value.is_empty() || value == "0" || value == "0px" || value == "auto"
}

fn plain_wrapper(style: Option<&ComputedStyle<'_>>) -> bool {
    let Some(style) = style else {
        return true;
    };
    let display = style.get(PropertyId::Display).trim().to_ascii_lowercase();
    if !display.is_empty() && display != "block" && display != "inline" {
        return false;
    }
    if scheme(Some(style)) != Scheme::Flow || float::side(Some(style)).is_some() {
        return false;
    }
    for property in [
        PropertyId::Transform,
        PropertyId::Filter,
        PropertyId::BackdropFilter,
        PropertyId::Contain,
        PropertyId::ClipPath,
    ] {
        let value = style.get(property).trim();
        if !(value.is_empty()
            || value.eq_ignore_ascii_case("none")
            || value.eq_ignore_ascii_case("auto"))
        {
            return false;
        }
    }
    let background = style.get(PropertyId::BackgroundColor).trim();
    if !(background.is_empty()
        || background.eq_ignore_ascii_case("transparent")
        || background.eq_ignore_ascii_case("rgba(0, 0, 0, 0)"))
    {
        return false;
    }
    for property in [
        PropertyId::MarginTop,
        PropertyId::MarginRight,
        PropertyId::MarginBottom,
        PropertyId::MarginLeft,
        PropertyId::PaddingTop,
        PropertyId::PaddingRight,
        PropertyId::PaddingBottom,
        PropertyId::PaddingLeft,
        PropertyId::Width,
        PropertyId::Height,
    ] {
        if !zero(style.get(property)) {
            return false;
        }
    }
    for property in [
        PropertyId::BorderTopStyle,
        PropertyId::BorderRightStyle,
        PropertyId::BorderBottomStyle,
        PropertyId::BorderLeftStyle,
    ] {
        let value = style.get(property).trim();
        if !(value.is_empty()
            || value.eq_ignore_ascii_case("none")
            || value.eq_ignore_ascii_case("hidden"))
        {
            return false;
        }
    }
    true
}

/// Appends the `filter` operations of the wrappers between the multi-column
/// container and a lifted spanner, nearest wrapper first.
pub(super) fn wrapper_filter(
    document: &Document,
    styles: &ComputedStyles<'_>,
    parent: NodeId,
    node: NodeId,
) -> [FilterOp; 4] {
    let mut ancestors = Vec::new();
    let mut current = document.node(node).and_then(|node| node.parent());
    while let Some(ancestor) = current {
        if ancestor == parent {
            break;
        }
        ancestors.push(ancestor);
        current = document.node(ancestor).and_then(|node| node.parent());
    }
    let mut out = [FilterOp::None; 4];
    for ancestor in ancestors {
        let ops = crate::style::filter_ops(styles.get(ancestor), PropertyId::Filter);
        for op in ops {
            if matches!(op, FilterOp::None) {
                continue;
            }
            if let Some(slot) = out.iter_mut().find(|slot| matches!(slot, FilterOp::None)) {
                *slot = op;
            }
        }
    }
    out
}

/// Multiplies the `opacity` of the plain wrappers between the multi-column
/// container and a lifted spanner, so lifting the spanner keeps the group.
pub(super) fn wrapper_opacity(
    document: &Document,
    styles: &ComputedStyles<'_>,
    parent: NodeId,
    node: NodeId,
) -> f32 {
    let mut product = 1.0f32;
    let mut current = document.node(node).and_then(|node| node.parent());
    while let Some(ancestor) = current {
        if ancestor == parent {
            break;
        }
        if let Some(style) = styles.get(ancestor) {
            let value = style.get(PropertyId::Opacity).trim();
            if let Ok(opacity) = value.parse::<f32>() {
                product *= opacity.clamp(0.0, 1.0);
            }
        }
        current = document.node(ancestor).and_then(|node| node.parent());
    }
    product
}
