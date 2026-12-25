//! Margin collapsing and the top margin of the body.
//!
//! Adjacent sibling margins collapse to the larger value, and so do the top
//! margin of a parent and of its first child when no border and no padding
//! separate them.

use crate::*;
use block_tags::is_internal_table;

mod block_tags;
use zip_dom::{Document, NodeId};
use zip_style::{ComputedStyles, PropertyId};

/// Returns the top margin of a node, collapsed with the margins of its first
/// block descendants when nothing separates them.
///
/// `base` is the width of the node's containing block, which a percentage
/// margin and the top padding resolve against.
pub(crate) fn outer_top_margin(
    document: &Document,
    node: NodeId,
    styles: &ComputedStyles<'_>,
    base: f32,
) -> f32 {
    if let Some(through) = through_margin(document, node, styles, base) {
        return through;
    }
    let style = styles.get(node);
    let margin = vertical_margin(style, PropertyId::MarginTop, base);
    if table::is_table(style) {
        return margin;
    }
    collapsed_top_margin(document, node, styles, margin, base, 0.0)
}

/// Returns the collapsed margin of a self-collapsing block box.
///
/// A box collapses through when it has no border, padding or height and no
/// rendered content except self-collapsing block children. Its own top and
/// bottom margins then meet, together with the margins of the children that
/// collapse through, and the block adds no height to its parent. `None` means
/// the box is not self-collapsing.
pub(crate) fn through_margin(
    document: &Document,
    node: NodeId,
    styles: &ComputedStyles<'_>,
    base: f32,
) -> Option<f32> {
    let style = styles.get(node);
    let elements = document.node(node)?.data().as_element()?;
    let tag = elements.qualified_name();
    if is_replaced(&tag) {
        return None;
    }
    let metrics = horizontal(style, base, 0.0);
    if metrics.border_top > 0.0
        || metrics.border_bottom > 0.0
        || metrics.padding_top > 0.0
        || metrics.padding_bottom > 0.0
    {
        return None;
    }
    if scheme(style) != Scheme::Flow || float::side(style).is_some() {
        return None;
    }
    let computed = style?;
    let overflow = computed.get(PropertyId::Overflow);
    let overflow_y = computed.get(PropertyId::OverflowY);
    if (!overflow.is_empty() && !overflow.eq_ignore_ascii_case("visible"))
        || (!overflow_y.is_empty() && !overflow_y.eq_ignore_ascii_case("visible"))
    {
        return None;
    }
    let display = computed.get(PropertyId::Display);
    if display.eq_ignore_ascii_case("none")
        || display.eq_ignore_ascii_case("flow-root")
        || table::is_table(style)
        || flex::is_flex(style)
        || grid::is_grid(style)
    {
        return None;
    }
    // Size containment gives the box an intrinsic size, and layout or paint
    // containment makes it a formatting context of its own; neither collapses
    // its margins through.
    if computed
        .get(PropertyId::Contain)
        .split(|c: char| c.is_whitespace() || c == ',')
        .any(|word| {
            [
                "size",
                "inline-size",
                "layout",
                "paint",
                "content",
                "strict",
            ]
            .iter()
            .any(|name| word.eq_ignore_ascii_case(name))
        })
    {
        return None;
    }
    if let Some(minimum) = length(style, PropertyId::MinHeight)
        && matches!(minimum, Length::Px(value) if value > 0.0)
    {
        return None;
    }
    let mut margin = collapse(
        vertical_margin(style, PropertyId::MarginTop, base),
        vertical_margin(style, PropertyId::MarginBottom, base),
    );
    let height = length(style, PropertyId::Height);
    let explicit_zero = matches!(height, Some(Length::Px(value)) if value <= 0.0);
    if !explicit_zero {
        if !matches!(height, Some(Length::Auto) | None) {
            return None;
        }
        if has_inline_content(document, styles, node) {
            return None;
        }
    }
    for child in crate::flow::inline_blocks::children(document, styles, node) {
        let child_style = styles.get(child);
        if scheme(child_style) == Scheme::Absolute || float::side(child_style).is_some() {
            continue;
        }
        if has_clearance(document, styles, child) {
            return None;
        }
        let child_margin = through_margin(document, child, styles, metrics.content_width)?;
        margin = collapse(margin, child_margin);
    }
    Some(margin)
}

/// Reports whether a box clears a float that comes before it, so it gets
/// clearance and its margins do not collapse with those of its parent.
fn has_clearance(document: &Document, styles: &ComputedStyles<'_>, node: NodeId) -> bool {
    let Some(style) = styles.get(node) else {
        return false;
    };
    let clear = style.get(PropertyId::Clear).trim().to_ascii_lowercase();
    if clear.is_empty() || clear == "none" {
        return false;
    }
    // Floats of an ancestor's earlier siblings can still reach this box, so
    // the search walks up the ancestor chain and into the earlier siblings.
    let mut current = node;
    while let Some(parent) = document.node(current).and_then(|node| node.parent()) {
        let Some(parent_node) = document.node(parent) else {
            return false;
        };
        for sibling in parent_node.children() {
            if *sibling == current {
                break;
            }
            if holds_clear(document, styles, *sibling, &clear) {
                return true;
            }
        }
        current = parent;
    }
    false
}

/// Reports whether a box or one of its descendants floats on the side that
/// `clear` names.
fn holds_clear(
    document: &Document,
    styles: &ComputedStyles<'_>,
    node: NodeId,
    clear: &str,
) -> bool {
    if let Some(style) = styles.get(node) {
        let side = style.get(PropertyId::Float).trim().to_ascii_lowercase();
        let clears = match side.as_str() {
            "left" => clear == "left" || clear == "both",
            "right" => clear == "right" || clear == "both",
            _ => false,
        };
        if clears {
            return true;
        }
    }
    document.node(node).is_some_and(|current| {
        current
            .children()
            .iter()
            .any(|child| holds_clear(document, styles, *child, clear))
    })
}

/// Reports whether an element is replaced, so it has no in-flow content of its
/// own and never collapses its margins through.
fn is_replaced(tag: &str) -> bool {
    [
        "img", "svg", "canvas", "iframe", "video", "audio", "object", "embed", "input", "textarea",
        "button", "select", "progress", "meter",
    ]
    .iter()
    .any(|name| tag.eq_ignore_ascii_case(name))
}

/// Reports whether a box has inline content that gives it a line box: text that
/// is not only white space, or an inline element that is not a plain inline
/// wrapper around other content.
fn has_inline_content(document: &Document, styles: &ComputedStyles<'_>, node: NodeId) -> bool {
    let Some(current) = document.node(node) else {
        return false;
    };
    if styles
        .before_text(node)
        .or_else(|| styles.after_text(node))
        .is_some_and(|text| !text.is_empty())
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
        let Some(element) = inner.data().as_element() else {
            continue;
        };
        let tag = element.qualified_name();
        if ["script", "style", "template", "noscript", "title", "head"]
            .iter()
            .any(|silent| tag.eq_ignore_ascii_case(silent))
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
        {
            continue;
        }
        if crate::image::is_image_element(document, *child) {
            return true;
        }
        if styles
            .before_text(*child)
            .or_else(|| styles.after_text(*child))
            .is_some_and(|text| !text.is_empty())
        {
            return true;
        }
        let display = computed.map_or("inline", |style| style.get(PropertyId::Display));
        if display.is_empty() || display.eq_ignore_ascii_case("inline") {
            if has_inline_content(document, styles, *child) {
                return true;
            }
            continue;
        }
        return true;
    }
    false
}

/// Returns the top margin of the body, from its user agent default and the
/// margins of its first block descendants.
pub(crate) fn body_outer_top_margin(
    document: &Document,
    body: NodeId,
    styles: &ComputedStyles<'_>,
    base: f32,
) -> f32 {
    let style = styles.get(body);
    let margin = margin(style, PropertyId::MarginTop, base, BODY_MARGIN).unwrap_or(0.0);
    collapsed_top_margin(document, body, styles, margin, base, BODY_MARGIN)
}

/// Collapses a margin with the top margin of the first block child, when no
/// border and no padding separate them.
///
/// `base` is the width of the containing block of `node`, and `default_margin`
/// its user agent margin. The first child resolves against the content width of
/// `node`, which the horizontal metrics give.
pub(crate) fn collapsed_top_margin(
    document: &Document,
    node: NodeId,
    styles: &ComputedStyles<'_>,
    margin: f32,
    base: f32,
    default_margin: f32,
) -> f32 {
    let style = styles.get(node);
    let metrics = horizontal(style, base, default_margin);
    if metrics.border_top > 0.0 || metrics.padding_top > 0.0 {
        return margin;
    }
    let root = document
        .node(node)
        .and_then(|current| current.data().as_element())
        .is_some_and(|element| {
            let tag = element.qualified_name();
            tag.eq_ignore_ascii_case("html") || tag.eq_ignore_ascii_case("body")
        });
    let establishes = style.is_some_and(|computed| {
        flex::is_flex(Some(computed))
            || grid::is_grid(Some(computed))
            || scheme(Some(computed)) == Scheme::Absolute
            || (!root && float::establishes(Some(computed)))
    });
    if establishes {
        return margin;
    }
    if has_leading_inline_content(document, styles, node) {
        return margin;
    }
    let Some(first) = first_block_child(document, node, styles) else {
        return margin;
    };
    collapse(
        margin,
        outer_top_margin(document, first, styles, metrics.content_width),
    )
}

/// Reports whether a box has inline content before its first block child.
///
/// A line box before the first block keeps the top margin of that block from
/// collapsing with the top margin of the box.
pub(crate) fn has_leading_inline_content(
    document: &Document,
    styles: &ComputedStyles<'_>,
    node: NodeId,
) -> bool {
    matches!(leading_content(document, styles, node), Some(true))
}

/// Scans the in-flow content of a box in order.
///
/// `Some(true)` means inline content comes before the first block child,
/// `Some(false)` means a block child comes first, and `None` means the box has
/// no in-flow content.
fn leading_content(document: &Document, styles: &ComputedStyles<'_>, node: NodeId) -> Option<bool> {
    if styles
        .before_text(node)
        .is_some_and(|text| !text.trim().is_empty())
    {
        return Some(true);
    }
    let current = document.node(node)?;
    for child in current.children() {
        let Some(inner) = document.node(*child) else {
            continue;
        };
        if let Some(text) = inner.data().as_text() {
            if !text.trim().is_empty() {
                return Some(true);
            }
            continue;
        }
        let Some(element) = inner.data().as_element() else {
            continue;
        };
        let tag = element.qualified_name();
        if ["script", "style", "template", "noscript", "title", "head"]
            .iter()
            .any(|silent| tag.eq_ignore_ascii_case(silent))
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
        {
            return Some(false);
        }
        let display = computed.map_or("inline", |style| style.get(PropertyId::Display));
        if !display.is_empty() && !display.eq_ignore_ascii_case("inline") {
            return Some(true);
        }
        if crate::image::is_image_element(document, *child) {
            return Some(true);
        }
        if let Some(found) = leading_content(document, styles, *child) {
            return Some(found);
        }
    }
    None
}

/// Reports whether the bottom margin of a box collapses with its last block
/// child.
///
/// The box must have an automatic height, no bottom padding or border, and no
/// formatting context of its own.
pub(crate) fn collapses_bottom(style: Option<&ComputedStyle<'_>>, base: f32) -> bool {
    collapses_bottom_with(style, base, f32::INFINITY)
}

/// Reports whether the bottom margin of a box collapses with its last child's
/// bottom margin, given the box's natural content height. A non-zero
/// `min-height` above that height keeps the margin inside the box.
pub(crate) fn collapses_bottom_with(
    style: Option<&ComputedStyle<'_>>,
    base: f32,
    natural: f32,
) -> bool {
    let Some(style) = style else {
        return true;
    };
    if !matches!(
        length(Some(style), PropertyId::Height),
        Some(Length::Auto) | None
    ) {
        return false;
    }
    if natural.is_finite()
        && let Some(minimum) = crate::length_px(Some(style), PropertyId::MinHeight, base)
        && minimum > natural + 0.001
    {
        return false;
    }
    let display = style.get(PropertyId::Display);
    let tableish = !display.is_empty()
        && !display.eq_ignore_ascii_case("block")
        && !display.eq_ignore_ascii_case("list-item");
    if scheme(Some(style)) != Scheme::Flow
        || float::side(Some(style)).is_some()
        || float::establishes(Some(style))
        || flex::is_flex(Some(style))
        || grid::is_grid(Some(style))
        || tableish
    {
        return false;
    }
    let metrics = horizontal(Some(style), base, 0.0);
    metrics.border_bottom == 0.0 && metrics.padding_bottom == 0.0
}

/// Returns the bottom margin of a node, collapsed with the margins of its last
/// block descendants when nothing separates them.
pub(crate) fn outer_bottom_margin(
    document: &Document,
    node: NodeId,
    styles: &ComputedStyles<'_>,
    base: f32,
) -> f32 {
    let style = styles.get(node);
    let margin = vertical_margin(style, PropertyId::MarginBottom, base);
    if !collapses_bottom(style, base) {
        return margin;
    }
    let Some(last) = last_block_child(document, styles, node) else {
        return margin;
    };
    let metrics = horizontal(style, base, 0.0);
    let child_base = metrics.content_width;
    let child = through_margin(document, last, styles, child_base)
        .unwrap_or_else(|| outer_bottom_margin(document, last, styles, child_base));
    collapse(margin, child)
}

/// Returns the last block child of a node, in tree order.
pub(crate) fn last_block_child(
    document: &Document,
    styles: &ComputedStyles<'_>,
    node: NodeId,
) -> Option<NodeId> {
    crate::flow::inline_blocks::children(document, styles, node)
        .into_iter()
        .rev()
        .find(|child| {
            (is_block_child(document, *child, styles)
                || flex::is_flex(styles.get(*child))
                || grid::is_grid(styles.get(*child)))
                && scheme(styles.get(*child)) != Scheme::Absolute
                && float::side(styles.get(*child)).is_none()
        })
}

/// Reports whether a box has inline content after its last block child.
///
/// That content is laid out below the block children, so the bottom margin of
/// the last block stays part of the box instead of collapsing out of it.
pub(crate) fn has_trailing_inline_content(
    document: &Document,
    styles: &ComputedStyles<'_>,
    node: NodeId,
) -> bool {
    matches!(trailing_content(document, styles, node), Some(true))
}

/// Scans the in-flow content of a box in reverse.
///
/// `Some(true)` means inline content comes after the last block child,
/// `Some(false)` means the last in-flow child is a block, and `None` means the
/// box has no in-flow content.
fn trailing_content(
    document: &Document,
    styles: &ComputedStyles<'_>,
    node: NodeId,
) -> Option<bool> {
    let current = document.node(node)?;
    for child in current.children().iter().rev() {
        let Some(inner) = document.node(*child) else {
            continue;
        };
        if let Some(text) = inner.data().as_text() {
            if !text.trim().is_empty() {
                return Some(true);
            }
            continue;
        }
        let Some(element) = inner.data().as_element() else {
            continue;
        };
        let tag = element.qualified_name();
        if ["script", "style", "template", "noscript", "title", "head"]
            .iter()
            .any(|silent| tag.eq_ignore_ascii_case(silent))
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
        {
            return Some(false);
        }
        let display = computed.map_or("inline", |style| style.get(PropertyId::Display));
        if !display.is_empty() && !display.eq_ignore_ascii_case("inline") {
            return Some(true);
        }
        if crate::image::is_image_element(document, *child)
            || styles
                .before_text(*child)
                .is_some_and(|text| !text.is_empty())
            || styles
                .after_text(*child)
                .is_some_and(|text| !text.is_empty())
        {
            return Some(true);
        }
        if let Some(found) = trailing_content(document, styles, *child) {
            return Some(found);
        }
    }
    None
}

/// Returns the collapsed value of two adjacent margins.
///
/// The largest positive value and the most negative value both survive, so a
/// negative margin can pull a box over its previous sibling.
pub(crate) fn collapse(first: f32, second: f32) -> f32 {
    first.max(second).max(0.0) + first.min(second).min(0.0)
}

/// The content rectangle of one parent box, in viewport coordinates.
#[derive(Clone, Copy, Debug)]
pub(crate) struct ContentRect {
    pub(crate) x: f32,
    pub(crate) y: f32,
    pub(crate) width: f32,
    /// Height of the content box, when the parent declares one. A percentage
    /// height of a child needs it, and `None` makes that child `auto`.
    pub(crate) height: Option<f32>,
}

/// Returns the first block child of a node, in tree order.
///
/// A block held by an inline wrapper counts as a child of the parent: the
/// block flow lifts it there (`flow::inline_blocks`), so its top margin is the
/// one that collapses with the parent's. A flex container keeps the direct
/// children only, because its items are its children, not the blocks inside
/// them.
pub(crate) fn first_block_child(
    document: &Document,
    node: NodeId,
    styles: &ComputedStyles<'_>,
) -> Option<NodeId> {
    if flex::is_flex(styles.get(node)) {
        return document
            .node(node)?
            .children()
            .iter()
            .copied()
            .find(|child| {
                (is_block_child(document, *child, styles)
                    || flex::is_flex(styles.get(*child))
                    || grid::is_grid(styles.get(*child)))
                    && scheme(styles.get(*child)) != Scheme::Absolute
                    && float::side(styles.get(*child)).is_none()
            });
    }
    crate::flow::inline_blocks::children(document, styles, node)
        .into_iter()
        .find(|child| {
            (is_block_child(document, *child, styles)
                || flex::is_flex(styles.get(*child))
                || grid::is_grid(styles.get(*child)))
                && scheme(styles.get(*child)) != Scheme::Absolute
                && float::side(styles.get(*child)).is_none()
        })
}

/// Reports whether a node of a parent content box is a block child, in this
/// slice.
///
/// The user agent defaults give block tags `display: block`, so an author
/// `display: inline` makes the element inline.
pub(crate) fn is_block_child(
    document: &Document,
    node: NodeId,
    styles: &ComputedStyles<'_>,
) -> bool {
    let Some(element) = document
        .node(node)
        .and_then(|node| node.data().as_element())
    else {
        return false;
    };
    let display = styles
        .get(node)
        .map_or("inline", |style| style.get(PropertyId::Display));
    let tag = element.qualified_name();
    if tag.eq_ignore_ascii_case("fieldset") && is_internal_table(display) {
        // A fieldset with an internal table display value generates a regular
        // block-level box.
        return true;
    }
    display.eq_ignore_ascii_case("block")
        || display.eq_ignore_ascii_case("table")
        || display.eq_ignore_ascii_case("run-in")
        || display.eq_ignore_ascii_case("inline-table")
        || is_internal_table(display)
        || grid::is_grid(styles.get(node))
        || (display.eq_ignore_ascii_case("inline")
            && (tag.eq_ignore_ascii_case("fieldset") || tag.eq_ignore_ascii_case("svg")))
}
