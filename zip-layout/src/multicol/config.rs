//! Column settings, gaps, rules and container tests of a multi-column box.

use crate::*;
use zip_dom::{Document, NodeId};
use zip_style::ComputedStyles;

/// Reports whether the style declares a multi-column container.
pub(crate) fn is_multicol(style: Option<&ComputedStyle<'_>>) -> bool {
    let Some(style) = style else {
        return false;
    };
    let count = style.get(PropertyId::ColumnCount).trim();
    let width = style.get(PropertyId::ColumnWidth).trim();
    (!count.is_empty() && !count.eq_ignore_ascii_case("auto"))
        || (!width.is_empty() && !width.eq_ignore_ascii_case("auto"))
}

/// Reads the column count, falling back to the width for a number of columns.
pub(crate) fn column_count(style: Option<&ComputedStyle<'_>>, width: f32, gap: f32) -> usize {
    let Some(style) = style else {
        return 1;
    };
    let declared = style
        .get(PropertyId::ColumnCount)
        .trim()
        .parse::<usize>()
        .ok()
        .filter(|count| *count > 0);
    let by_width = length(Some(style), PropertyId::ColumnWidth)
        .and_then(|length| length.resolve(width))
        .filter(|column| *column > 0.0)
        .map(|column| ((width + gap) / (column + gap)).floor() as usize)
        .filter(|count| *count > 0);
    match (declared, by_width) {
        (Some(count), Some(by_width)) => count.min(by_width),
        (Some(count), None) => count,
        (None, Some(by_width)) => by_width,
        (None, None) => 1,
    }
}

/// Returns the number of columns of a shrink-to-fit multi-column box and its
/// column gap. A declared count with an automatic width widens the intrinsic
/// width of the box by that many columns.
pub(crate) fn intrinsic_columns(style: Option<&ComputedStyle<'_>>) -> (f32, f32) {
    let Some(style) = style else {
        return (1.0, 0.0);
    };
    if !is_multicol(Some(style)) {
        return (1.0, 0.0);
    }
    let count = style
        .get(PropertyId::ColumnCount)
        .trim()
        .parse::<usize>()
        .ok()
        .filter(|count| *count > 1);
    let width_auto = length(Some(style), PropertyId::ColumnWidth)
        .is_none_or(|length| matches!(length, Length::Auto));
    let Some(count) = count.filter(|_| width_auto) else {
        return (1.0, 0.0);
    };
    let gap = column_gap(Some(style), 0.0);
    (count as f32, gap.max(0.0))
}

/// Reads the gap between two columns; `normal` is one em, 16 pixels.
pub(crate) fn column_gap(style: Option<&ComputedStyle<'_>>, width: f32) -> f32 {
    let Some(style) = style else {
        return 0.0;
    };
    if style
        .get(PropertyId::ColumnGap)
        .trim()
        .eq_ignore_ascii_case("normal")
    {
        // `normal` is one em of the element's own font.
        return crate::font_size_px(style).max(0.0);
    }
    flex_style::gap(Some(style), true, width, None)
}

/// Resolves the painted thickness of one column rule against the element font.
///
/// The shared rule reader resolves lengths with the root font size; a column
/// rule on a box with a larger font must use that box's font size instead.
pub(crate) fn rule_width(
    style: Option<&ComputedStyle<'_>>,
    rule: &flex_style::GapRule,
    index: usize,
    count: usize,
) -> f32 {
    let Some(style) = style else {
        return rule.width_for(index, count - 1);
    };
    let column = style.get(PropertyId::ColumnRuleWidth).trim();
    let shared = style.get(PropertyId::RuleWidth).trim();
    let text = if column.is_empty()
        || column.eq_ignore_ascii_case(PropertyId::ColumnRuleWidth.initial())
    {
        shared
    } else {
        column
    };
    if text.is_empty() {
        return rule.width_for(index, count - 1);
    }
    if text.ends_with('%') {
        return 0.0;
    }
    if text.eq_ignore_ascii_case("thin") {
        return 1.0;
    }
    if text.eq_ignore_ascii_case("medium") {
        return 3.0;
    }
    if text.eq_ignore_ascii_case("thick") {
        return 5.0;
    }
    let font = crate::font_size_px(style);
    let lower = text.to_ascii_lowercase();
    let font_relative = ["em", "rem", "ex", "ch"]
        .iter()
        .any(|unit| lower.ends_with(unit));
    if font_relative {
        let width = crate::Length::read(text, font)
            .and_then(|length| length.resolve(font))
            .unwrap_or(0.0)
            .max(0.0);
        return rounded_rule_width(width);
    }
    if let Some(length) = crate::Length::read(text, font)
        && length.resolve(font).is_some_and(|value| value <= 0.0)
    {
        return 0.0;
    }
    rounded_rule_width(rule.width_for(index, count - 1))
}

/// Rounds a rule width the way the computed value rounds: fractions below one
/// pixel become one pixel, and larger fractional widths round down.
fn rounded_rule_width(width: f32) -> f32 {
    if width > 0.0 && width < 1.0 {
        1.0
    } else if width > 1.0 {
        width.floor()
    } else {
        width
    }
}

/// The relative-position shift of the multi-column box, applied to its rules.
pub(crate) fn relative_rule_shift(
    style: Option<&ComputedStyle<'_>>,
    content: ContentRect,
) -> (f32, f32) {
    if scheme(style) == Scheme::Relative {
        crate::flow::relative_shift(style, content.width, content.height)
    } else {
        (0.0, 0.0)
    }
}

/// Reads `column-fill`; `auto` fills each column before the next.
pub(crate) fn fill_auto(style: Option<&ComputedStyle<'_>>) -> bool {
    style.is_some_and(|style| {
        style
            .get(PropertyId::ColumnFill)
            .trim()
            .eq_ignore_ascii_case("auto")
    })
}

/// Reports whether a multi-column container holds only inline content.
///
/// The inline path lays that content out at one column width. The caller then
/// skips its own inline pass so that the content is not laid out twice.
pub(crate) fn handles_inline(
    document: &Document,
    parent: NodeId,
    styles: &ComputedStyles<'_>,
) -> bool {
    if !is_multicol(styles.get(parent)) {
        return false;
    }
    let Some(node) = document.node(parent) else {
        return false;
    };
    if crate::flow::inline_blocks::children(document, styles, parent)
        .iter()
        .any(|child| scheme(styles.get(*child)) != Scheme::Absolute)
    {
        return false;
    }
    !node.children().iter().any(|child| {
        let style = styles.get(*child);
        scheme(style) != Scheme::Absolute
            && (is_block_child(document, *child, styles)
                || flex::is_flex(style)
                || grid::is_grid(style))
    })
}
