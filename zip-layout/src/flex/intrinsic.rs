//! Intrinsic sizes of flex items and their content, for flex sizing.
//!
//! The text pass skips the children of a flex or grid container, so the plain
//! content measure returns zero for them. These helpers walk the children of a
//! container item instead, and they give the block height that column items use
//! for `min-height: auto` and `max-height: min-content`.

use crate::flex_style::Axis;
use crate::*;
use zip_dom::{Document, NodeId};
use zip_style::{ComputedStyle, ComputedStyles, PropertyId};

/// Returns true for an element that is not content of the page.
fn silent(name: &str) -> bool {
    const SILENT: [&str; 8] = [
        "script", "style", "template", "noscript", "title", "head", "link", "meta",
    ];
    SILENT.iter().any(|tag| tag.eq_ignore_ascii_case(name))
}

/// Reports whether a style leaves the width automatic for intrinsic sizing.
///
/// A percentage width resolves against the container's own width, which is
/// indefinite while its intrinsic width is measured, so it behaves as `auto`.
fn auto_width(style: Option<&ComputedStyle<'_>>) -> bool {
    matches!(
        length(style, PropertyId::Width),
        Some(Length::Auto) | None | Some(Length::Percent(_))
    )
}

/// Reports whether a style makes a plain inline box.
fn inline_display(style: Option<&ComputedStyle<'_>>) -> bool {
    style.is_none_or(|style| {
        let display = style.get(PropertyId::Display).trim();
        display.is_empty() || display.eq_ignore_ascii_case("inline")
    })
}

/// Returns the max-content or min-content width of a flex item's content.
///
/// A flex or grid container measures its items, because the text pass skips
/// them. Any other box falls back to the text measure.
pub(super) fn intrinsic_width(
    document: &Document,
    styles: &ComputedStyles<'_>,
    node: NodeId,
    available: f32,
    fonts: &FontSet,
    maximum: bool,
) -> f32 {
    let style = styles.get(node);
    if crate::grid::is_grid(style) || crate::flex_style::is_flex(style) {
        if let Some(current) = document.node(node) {
            let is_flex = crate::flex_style::is_flex(style);
            let row = is_flex && Axis::read(style).is_row();
            let wraps = style.is_some_and(|style| {
                style
                    .get(PropertyId::FlexWrap)
                    .split_whitespace()
                    .any(|word| {
                        word.eq_ignore_ascii_case("wrap")
                            || word.eq_ignore_ascii_case("wrap-reverse")
                    })
            });
            if is_flex
                && !row
                && wraps
                && let Some(limit) = style.and_then(column_wrap_height)
            {
                let width =
                    column_wrap_width(document, styles, current, style, available, fonts, limit);
                if width > 0.0 {
                    return width;
                }
            }
            let mut widest = 0.0f32;
            let mut total = 0.0f32;
            let mut any = false;
            let mut count = 0usize;
            let mut outers: Vec<f32> = Vec::new();
            let mut outer_heights: Vec<f32> = Vec::new();
            for child in current.children() {
                let Some(child_node) = document.node(*child) else {
                    continue;
                };
                let Some(element) = child_node.as_element() else {
                    continue;
                };
                if silent(&element.qualified_name()) {
                    continue;
                }
                let child_style = styles.get(*child);
                if crate::scheme(child_style) == Scheme::Absolute
                    || child_style.is_some_and(|style| {
                        style
                            .get(PropertyId::Display)
                            .trim()
                            .eq_ignore_ascii_case("none")
                    })
                    || crate::flex_style::collapsed(child_style)
                {
                    continue;
                }
                let metrics = horizontal(child_style, available, 0.0);
                let edges = metrics.horizontal_edges();
                let margins =
                    metrics.margin_left + crate::flex_style::right_margin(child_style, available);
                let basis = match length(child_style, PropertyId::FlexBasis) {
                    Some(Length::Px(value)) if value.is_finite() => Some(value.max(0.0)),
                    _ => None,
                };
                let width = if row && let Some(basis) = basis {
                    let content = if maximum {
                        basis.max(intrinsic_width(
                            document, styles, *child, available, fonts, true,
                        ))
                    } else {
                        basis
                    };
                    content + edges
                } else if auto_width(child_style) {
                    intrinsic_width(document, styles, *child, available, fonts, maximum) + edges
                } else {
                    metrics.content_width + edges
                };
                // A declared or content width is clamped by the min-width and
                // max-width of the item, as the normal layout would.
                let outer_limit = |limit: f32| {
                    if border_box(child_style) {
                        limit.max(0.0)
                    } else {
                        limit.max(0.0) + edges
                    }
                };
                let mut width = width;
                if let Some(limit) = length_px(child_style, PropertyId::MaxWidth, available)
                    && limit.is_finite()
                {
                    width = width.min(outer_limit(limit));
                }
                if let Some(limit) = length_px(child_style, PropertyId::MinWidth, available)
                    && limit.is_finite()
                {
                    width = width.max(outer_limit(limit));
                }
                let outer = width + margins;
                widest = widest.max(outer);
                total += outer;
                outers.push(outer);
                if !row {
                    outer_heights.push(column_main_outer(
                        document, styles, *child, available, fonts,
                    ));
                }
                count += 1;
                any = true;
            }
            if any {
                let wrap = style.map(|style| crate::flex_style::Wrap::read(Some(style)));
                let wraps = wrap.is_some_and(crate::flex_style::Wrap::wraps);
                let balanced = wrap.is_some_and(crate::flex_style::Wrap::balanced);
                let min_lines = crate::flex_style::line_count(style).unwrap_or(1);
                if row {
                    let gap = style
                        .map(|style| gap_px(style, PropertyId::ColumnGap, available))
                        .unwrap_or(0.0);
                    if maximum {
                        if balanced && min_lines > 1 && count > 1 {
                            return balanced_line_width(&outers, gap, min_lines);
                        }
                        let content = total + gap * count.saturating_sub(1) as f32;
                        return if wraps { content.max(widest) } else { content };
                    }
                    if wraps {
                        return widest;
                    }
                    return total + gap * count.saturating_sub(1) as f32;
                }
                if maximum && balanced && min_lines > 1 && count > 1 {
                    let row_gap = style
                        .map(|style| gap_px(style, PropertyId::RowGap, available))
                        .unwrap_or(0.0);
                    let column_gap = style
                        .map(|style| gap_px(style, PropertyId::ColumnGap, available))
                        .unwrap_or(0.0);
                    return balanced_column_width(
                        &outers,
                        &outer_heights,
                        row_gap,
                        column_gap,
                        min_lines,
                    );
                }
                return widest;
            }
            if is_flex {
                return 0.0;
            }
        }
    }
    if maximum {
        text::max_content_width(document, styles, node, available, fonts)
    } else {
        min_width(document, styles, node, available, fonts)
    }
}

/// Returns the min-content width of one flex item, including its children.
///
/// A line of inline-block children may break between them, so its minimum is
/// the widest child, not their sum. A box with only block children measures
/// each child by its own minimum, and a percentage width counts as `auto`.
pub(super) fn min_width(
    document: &Document,
    styles: &ComputedStyles<'_>,
    node: NodeId,
    available: f32,
    fonts: &FontSet,
) -> f32 {
    let Some(current) = document.node(node) else {
        return text::min_content_width(document, styles, node, available, fonts);
    };
    // Inline-block children: the minimum is the widest one.
    let mut widest = 0.0f32;
    let mut inline_blocks = 0usize;
    let mut only_inline_blocks = true;
    // Block children: the minimum is the widest child content.
    let mut block_widest = 0.0f32;
    let mut blocks = 0usize;
    let mut only_blocks = true;
    for child in current.children() {
        let Some(child_node) = document.node(*child) else {
            continue;
        };
        if let Some(text) = child_node.data().as_text() {
            if text.trim().is_empty() {
                continue;
            }
            only_inline_blocks = false;
            only_blocks = false;
            break;
        }
        let Some(element) = child_node.as_element() else {
            continue;
        };
        if silent(&element.qualified_name()) {
            continue;
        }
        let child_style = styles.get(*child);
        if crate::scheme(child_style) == Scheme::Absolute
            || child_style.is_some_and(|style| {
                style
                    .get(PropertyId::Display)
                    .trim()
                    .eq_ignore_ascii_case("none")
            })
        {
            continue;
        }
        let display = child_style.map_or("inline", |style| style.get(PropertyId::Display));
        let display = display.trim();
        if display.eq_ignore_ascii_case("inline-block") {
            only_blocks = false;
            let metrics = horizontal(child_style, available, 0.0);
            let edges = metrics.horizontal_edges();
            let width = if auto_width(child_style) {
                text::min_content_width(document, styles, *child, available, fonts) + edges
            } else {
                metrics.content_width + edges
            };
            let margins =
                metrics.margin_left + crate::flex_style::right_margin(child_style, available);
            widest = widest.max(width + margins);
            inline_blocks += 1;
            continue;
        }
        if inline_display(child_style) {
            only_inline_blocks = false;
            only_blocks = false;
            break;
        }
        only_inline_blocks = false;
        let metrics = horizontal(child_style, available, 0.0);
        let edges = metrics.horizontal_edges();
        let mut width = match length(child_style, PropertyId::Width) {
            Some(Length::Px(value)) if value.is_finite() => metrics.content_width + edges,
            _ => intrinsic_width(document, styles, *child, available, fonts, false) + edges,
        };
        // A `max-content` minimum on the block child raises its own
        // min-content contribution to its max-content width.
        if child_style.is_some_and(|style| {
            let text = style.get(PropertyId::MinWidth).trim();
            text.eq_ignore_ascii_case("max-content")
        }) {
            width = width
                .max(text::max_content_width(document, styles, *child, available, fonts) + edges);
        }
        let margins = metrics.margin_left + crate::flex_style::right_margin(child_style, available);
        block_widest = block_widest.max(width + margins);
        blocks += 1;
    }
    if only_inline_blocks && inline_blocks > 0 {
        return widest;
    }
    if only_blocks && blocks > 0 {
        return block_widest;
    }
    text::min_content_width(document, styles, node, available, fonts)
}

/// Returns the block height of the content of one element.
///
/// A definite child height or minimum height counts, and other children are
/// measured the same way. A row flex container takes its tallest child, and a
/// column, grid or block box sums its children.
pub(super) fn content_height(
    document: &Document,
    styles: &ComputedStyles<'_>,
    node: NodeId,
    available: f32,
) -> f32 {
    let Some(current) = document.node(node) else {
        return 0.0;
    };
    let style = styles.get(node);
    let row = crate::flex_style::is_flex(style) && Axis::read(style).is_row();
    let mut total = 0.0f32;
    let mut tallest = 0.0f32;
    let mut any = false;
    let mut text_height = 0.0f32;
    for child in current.children() {
        let Some(child_node) = document.node(*child) else {
            continue;
        };
        if let Some(text) = child_node.data().as_text() {
            if text.trim().is_empty() {
                continue;
            }
            let size = style.map_or(16.0, font_size_px);
            text_height = text_height.max(size);
            continue;
        }
        let Some(element) = child_node.as_element() else {
            continue;
        };
        if silent(&element.qualified_name()) {
            continue;
        }
        let child_style = styles.get(*child);
        if crate::scheme(child_style) == Scheme::Absolute
            || child_style.is_some_and(|style| {
                style
                    .get(PropertyId::Display)
                    .trim()
                    .eq_ignore_ascii_case("none")
            })
        {
            continue;
        }
        let mut height = match length(child_style, PropertyId::Height) {
            Some(Length::Px(value)) if value.is_finite() => value.max(0.0),
            _ => content_height(document, styles, *child, available),
        };
        if let Some(Length::Px(minimum)) = length(child_style, PropertyId::MinHeight) {
            height = height.max(minimum.max(0.0));
        }
        if let Some(Length::Px(maximum)) = length(child_style, PropertyId::MaxHeight) {
            height = height.min(maximum.max(0.0));
        }
        height += margin_px(child_style, PropertyId::MarginTop, available)
            + margin_px(child_style, PropertyId::MarginBottom, available);
        total += height;
        tallest = tallest.max(height);
        any = true;
    }
    if text_height > 0.0 {
        total += text_height;
        tallest = tallest.max(text_height);
        any = true;
    }
    if !any {
        return 0.0;
    }
    if row { tallest } else { total.max(tallest) }
}

/// Returns the outer main-axis height of one child of a column flex
/// container, from its flex basis, height, content and vertical margins.
fn column_main_outer(
    document: &Document,
    styles: &ComputedStyles<'_>,
    node: NodeId,
    available: f32,
    fonts: &FontSet,
) -> f32 {
    let child_style = styles.get(node);
    let mut main = match length(child_style, PropertyId::FlexBasis) {
        Some(Length::Px(value)) if value.is_finite() => value.max(0.0),
        _ => match length(child_style, PropertyId::Height) {
            Some(Length::Px(value)) if value.is_finite() => value.max(0.0),
            _ => content_height(document, styles, node, available),
        },
    };
    if let Some(Length::Px(minimum)) = length(child_style, PropertyId::MinHeight) {
        main = main.max(minimum.max(0.0));
    }
    if let Some(Length::Px(maximum)) = length(child_style, PropertyId::MaxHeight) {
        main = main.min(maximum.max(0.0));
    }
    let _ = fonts;
    main + margin_px(child_style, PropertyId::MarginTop, available)
        + margin_px(child_style, PropertyId::MarginBottom, available)
}

/// Returns the smallest possible widest line width when `widths` are split
/// into `lines` balanced lines with `gap` between adjacent items.
fn balanced_line_width(widths: &[f32], gap: f32, lines: usize) -> f32 {
    let count = widths.len();
    if count == 0 {
        return 0.0;
    }
    let lines = lines.clamp(1, count);
    if lines <= 1 || count > 64 {
        return widths.iter().sum::<f32>() + gap * count.saturating_sub(1) as f32;
    }
    let mut best: Vec<Vec<f32>> = vec![vec![f32::INFINITY; count + 1]; lines + 1];
    best[0][0] = 0.0;
    for k in 1..=lines {
        for end in 1..=count {
            for start in 0..end {
                let previous = best[k - 1][start];
                if !previous.is_finite() {
                    continue;
                }
                if k > 1 && start == 0 {
                    continue;
                }
                let line = widths[start..end]
                    .iter()
                    .map(|width| width.max(0.0))
                    .sum::<f32>()
                    + gap * (end - start).saturating_sub(1) as f32;
                let candidate = previous.max(line);
                if candidate < best[k][end] {
                    best[k][end] = candidate;
                }
            }
        }
    }
    best[lines][count]
}

/// Returns the cross-axis width of balanced columns when `widths` and
/// `heights` are split into `lines` columns: the partition minimizes the
/// tallest column, then the total width of the columns.
fn balanced_column_width(
    widths: &[f32],
    heights: &[f32],
    row_gap: f32,
    column_gap: f32,
    lines: usize,
) -> f32 {
    let count = widths.len();
    if count == 0 {
        return 0.0;
    }
    let lines = lines.clamp(1, count);
    if lines <= 1 || count > 64 {
        return widths.iter().copied().fold(0.0f32, f32::max);
    }
    // Each entry holds (tallest column, total column width).
    let mut best: Vec<Vec<Option<(f32, f32)>>> = vec![vec![None; count + 1]; lines + 2];
    best[0][0] = Some((0.0, 0.0));
    for k in 1..=lines {
        for end in 1..=count {
            let mut chosen: Option<(f32, f32)> = None;
            for start in 0..end {
                let Some((previous_height, previous_width)) = best[k - 1][start] else {
                    continue;
                };
                if k > 1 && start == 0 {
                    continue;
                }
                let height = heights[start..end]
                    .iter()
                    .map(|value| value.max(0.0))
                    .sum::<f32>()
                    + row_gap * (end - start).saturating_sub(1) as f32;
                let width = widths[start..end].iter().copied().fold(0.0f32, f32::max);
                let candidate = (previous_height.max(height), previous_width + width);
                let better = match chosen {
                    None => true,
                    Some(old) => {
                        if (candidate.0 - old.0).abs() > 0.001 {
                            candidate.0 < old.0
                        } else {
                            candidate.1 < old.1
                        }
                    }
                };
                if better {
                    chosen = Some(candidate);
                }
            }
            best[k][end] = chosen;
        }
    }
    best[lines][count].map_or(0.0, |(_, total_width)| {
        total_width + column_gap * lines.saturating_sub(1) as f32
    })
}

/// Returns the main-axis limit of a wrapping column flex container in CSS
/// pixels, from its definite `height` or `max-height`.
fn column_wrap_height(style: &ComputedStyle<'_>) -> Option<f32> {
    for property in [PropertyId::Height, PropertyId::MaxHeight] {
        if let Some(Length::Px(value)) = length(Some(style), property)
            && value.is_finite()
            && value > 0.0
        {
            return Some(value);
        }
    }
    None
}

/// Returns one gap property in CSS pixels.
fn gap_px(style: &ComputedStyle<'_>, property: PropertyId, base: f32) -> f32 {
    length(Some(style), property)
        .and_then(|length| length.resolve(base))
        .map_or(0.0, |value| value.max(0.0))
}

/// Returns the max-content width of a wrapping column flex container with a
/// definite main-axis size: the sum of the widths of its columns, where the
/// items break into a new column when the next item no longer fits.
#[allow(clippy::too_many_arguments)]
fn column_wrap_width(
    document: &Document,
    styles: &ComputedStyles<'_>,
    current: &zip_dom::Node,
    container: Option<&ComputedStyle<'_>>,
    available: f32,
    fonts: &FontSet,
    limit: f32,
) -> f32 {
    let mut children: Vec<(f32, usize, NodeId)> = Vec::new();
    for (index, child) in current.children().iter().enumerate() {
        let Some(child_node) = document.node(*child) else {
            continue;
        };
        let Some(element) = child_node.as_element() else {
            continue;
        };
        if silent(&element.qualified_name()) {
            continue;
        }
        let child_style = styles.get(*child);
        if crate::scheme(child_style) == Scheme::Absolute
            || child_style.is_some_and(|style| {
                style
                    .get(PropertyId::Display)
                    .trim()
                    .eq_ignore_ascii_case("none")
            })
        {
            continue;
        }
        let order = child_style
            .map(|style| {
                style
                    .get(PropertyId::Order)
                    .trim()
                    .parse::<f32>()
                    .unwrap_or(0.0)
            })
            .unwrap_or(0.0);
        children.push((order, index, *child));
    }
    children.sort_by(|a, b| a.0.total_cmp(&b.0).then(a.1.cmp(&b.1)));
    if children.is_empty() {
        return 0.0;
    }
    let row_gap = container.map_or(0.0, |style| gap_px(style, PropertyId::RowGap, limit));
    let column_gap = container.map_or(0.0, |style| gap_px(style, PropertyId::ColumnGap, available));
    let mut widths: Vec<f32> = Vec::new();
    let mut used = 0.0f32;
    let mut column_width = 0.0f32;
    for (_, _, child) in children {
        let child_style = styles.get(child);
        let metrics = horizontal(child_style, available, 0.0);
        let edges = metrics.horizontal_edges();
        let margins = metrics.margin_left + crate::flex_style::right_margin(child_style, available);
        let width = if auto_width(child_style) {
            intrinsic_width(document, styles, child, available, fonts, true) + edges
        } else {
            metrics.content_width + edges
        };
        let outer_width = width + margins;
        let main = column_main_outer(document, styles, child, available, fonts);
        if column_width > 0.0 && used + row_gap + main > limit + 0.01 {
            widths.push(column_width);
            column_width = 0.0;
            used = 0.0;
        }
        column_width = column_width.max(outer_width);
        used = if used == 0.0 {
            main
        } else {
            used + row_gap + main
        };
    }
    if column_width > 0.0 {
        widths.push(column_width);
    }
    let columns = widths.len();
    let sum: f32 = widths.iter().sum();
    sum + column_gap * columns.saturating_sub(1) as f32
}
