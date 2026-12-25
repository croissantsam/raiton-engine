//! The containing block of an absolutely positioned box.

use crate::*;
use zip_dom::{Document, NodeId};
use zip_style::ComputedStyles;

/// Reports whether an element makes the containing block of a fixed descendant.
fn creates_fixed_containing_block(computed: &zip_style::ComputedStyle<'_>) -> bool {
    for (property, keyword) in [
        (PropertyId::Transform, "none"),
        (PropertyId::Filter, "none"),
        (PropertyId::BackdropFilter, "none"),
    ] {
        let value = computed.get(property).trim();
        if !value.is_empty() && !value.eq_ignore_ascii_case(keyword) {
            return true;
        }
    }
    let contain = computed.get(PropertyId::Contain);
    if contain.split_whitespace().any(|word| {
        word.eq_ignore_ascii_case("paint")
            || word.eq_ignore_ascii_case("layout")
            || word.eq_ignore_ascii_case("strict")
            || word.eq_ignore_ascii_case("content")
    }) {
        return true;
    }
    let will_change = computed.get(PropertyId::WillChange);
    will_change
        .split([',', ' ', '\t', '\n'])
        .map(str::trim)
        .any(|word| {
            word.eq_ignore_ascii_case("transform")
                || word.eq_ignore_ascii_case("filter")
                || word.eq_ignore_ascii_case("backdrop-filter")
                || word.eq_ignore_ascii_case("perspective")
                || word.eq_ignore_ascii_case("contain")
        })
}

/// The containing block a positioned box uses, with the viewport for a fixed
/// box unless an ancestor creates a fixed-position containing block.
pub(super) fn used_containing(
    document: &Document,
    node: NodeId,
    styles: &ComputedStyles<'_>,
    containing: Containing,
    flow: &Flow<'_>,
) -> Containing {
    let style = styles.get(node);
    // A fixed box takes the viewport as its containing block, unless an
    // ancestor creates a fixed-position containing block: a transform, a
    // filter, containment, or `will-change` on one of them.
    let fixed_positioned_ancestor = document.node(node).and_then(|current| {
        let mut parent = current.parent();
        while let Some(ancestor) = parent {
            let computed = styles.get(ancestor)?;
            if creates_fixed_containing_block(computed) {
                return Some(true);
            }
            parent = document.node(ancestor).and_then(|node| node.parent());
        }
        Some(false)
    });
    if style.is_some_and(|computed| {
        computed
            .get(PropertyId::Position)
            .trim()
            .eq_ignore_ascii_case("fixed")
    }) && !fixed_positioned_ancestor.unwrap_or(false)
    {
        Containing {
            x: 0.0,
            y: 0.0,
            width: flow.viewport.width() as f32,
            height: Some(flow.viewport.height() as f32),
            owner: ContainingBlock::Viewport,
        }
    } else {
        containing
    }
}
