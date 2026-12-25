//! Stacking layers of the flow.

use crate::*;
use zip_dom::{Document, NodeId};
use zip_style::ComputedStyles;

/// Returns the effective paint layer of a box and whether an ancestor creates
/// a stacking context.
///
/// `z-index` applies to positioned boxes and to flex and grid items. A positive
/// layer carries its descendants with it, so a child stays inside the stacking
/// context of its parent. A stacking-context ancestor traps positive layers
/// below it unless an outer positive layer contains that ancestor.
pub(crate) fn stacking_info(
    document: &Document,
    styles: &ComputedStyles<'_>,
    node: NodeId,
) -> (i32, bool) {
    let effective_self = effective_z_index(document, styles, node);
    let mut trapped = false;
    let mut layer = 0;
    let mut current = document.node(node).and_then(|node| node.parent());
    while let Some(parent) = current {
        if creates_stacking_context(document, styles, parent) {
            trapped = true;
            layer = 0;
        }
        let z = effective_z_index(document, styles, parent);
        if z != 0 {
            layer = z;
        }
        current = document.node(parent).and_then(|node| node.parent());
    }
    if layer != 0 {
        (layer, trapped)
    } else if effective_self > 0 && trapped {
        (0, trapped)
    } else {
        (effective_self, trapped)
    }
}

/// Reports whether `z-index` applies to this element.
fn z_index_applies(document: &Document, styles: &ComputedStyles<'_>, node: NodeId) -> bool {
    let Some(style) = styles.get(node) else {
        return false;
    };
    let position = style.get(zip_style::PropertyId::Position).trim();
    if position.eq_ignore_ascii_case("relative")
        || position.eq_ignore_ascii_case("absolute")
        || position.eq_ignore_ascii_case("fixed")
        || position.eq_ignore_ascii_case("sticky")
    {
        return true;
    }
    let parent_style = document
        .node(node)
        .and_then(|current| current.parent())
        .and_then(|parent| styles.get(parent));
    parent_style.is_some_and(|parent| {
        crate::flex_style::is_flex(Some(parent)) || crate::grid::is_grid(Some(parent))
    })
}

/// Reads `z-index` when it applies to this element, and zero otherwise.
pub(crate) fn effective_z_index(
    document: &Document,
    styles: &ComputedStyles<'_>,
    node: NodeId,
) -> i32 {
    let Some(style) = styles.get(node) else {
        return 0;
    };
    if z_index_applies(document, styles, node) {
        z_index(Some(style))
    } else {
        0
    }
}

/// Reports whether an element creates a stacking context that traps positive
/// layers below it.
pub(crate) fn creates_stacking_context(
    document: &Document,
    styles: &ComputedStyles<'_>,
    node: NodeId,
) -> bool {
    let Some(style) = styles.get(node) else {
        return false;
    };
    if crate::transform::of(Some(style), 0.0, 0.0).is_some() {
        return true;
    }
    if crate::style::blend_mode(Some(style)) != BlendMode::Normal {
        return true;
    }
    if style
        .get(PropertyId::TransformStyle)
        .trim()
        .eq_ignore_ascii_case("preserve-3d")
    {
        return true;
    }
    let clip = style.get(PropertyId::ClipPath).trim();
    if !clip.is_empty() && !clip.eq_ignore_ascii_case("none") {
        return true;
    }
    let contain = style.get(PropertyId::Contain);
    if contain.split_whitespace().any(|word| {
        word.eq_ignore_ascii_case("paint")
            || word.eq_ignore_ascii_case("layout")
            || word.eq_ignore_ascii_case("strict")
            || word.eq_ignore_ascii_case("content")
    }) {
        return true;
    }
    let will_change = style.get(PropertyId::WillChange);
    for word in will_change.split([',', ' ', '\t', '\n']) {
        let word = word.trim();
        if word.is_empty() {
            continue;
        }
        if word.eq_ignore_ascii_case("z-index") {
            if z_index_applies(document, styles, node) {
                return true;
            }
        } else if [
            "transform",
            "opacity",
            "filter",
            "backdrop-filter",
            "perspective",
            "clip-path",
            "mask",
            "mask-image",
            "mix-blend-mode",
            "isolation",
            "contain",
        ]
        .iter()
        .any(|name| word.eq_ignore_ascii_case(name))
        {
            return true;
        }
    }
    if z_index_applies(document, styles, node) {
        let declared = style.get(PropertyId::ZIndex).trim();
        return !declared.is_empty()
            && !declared.eq_ignore_ascii_case("auto")
            && declared.parse::<i32>().is_ok();
    }
    false
}
