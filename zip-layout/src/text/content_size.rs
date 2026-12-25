//! The intrinsic content widths of a block, for floats and intrinsic sizing.

use super::collect::{self, Pending};
use super::intrinsic;
use super::style::{block_style, resolve, text_indent};
use crate::font::FontSet;
use zip_dom::{Document, NodeId};
use zip_style::{ComputedStyles, PropertyId};

/// The preferred width of the content of a block, for a float that shrinks
/// to fit its content.
///
/// The inline content is measured on one line without wrapping, and the block
/// children add their own preferred widths, margins included.
pub(crate) fn max_content_width(
    document: &Document,
    styles: &ComputedStyles<'_>,
    node: NodeId,
    available: f32,
    fonts: &FontSet,
) -> f32 {
    max_content_width_impl(document, styles, node, available, fonts, true)
}

/// Measures the content width of a node without routing through the table
/// measure, which calls back here for a table with no rows.
pub(crate) fn max_content_width_contents(
    document: &Document,
    styles: &ComputedStyles<'_>,
    node: NodeId,
    available: f32,
    fonts: &FontSet,
) -> f32 {
    max_content_width_impl(document, styles, node, available, fonts, false)
}

fn max_content_width_impl(
    document: &Document,
    styles: &ComputedStyles<'_>,
    node: NodeId,
    available: f32,
    fonts: &FontSet,
    containers: bool,
) -> f32 {
    let (style, text) = block_style(document, styles, node, fonts);
    if let Some((intrinsic, _)) = crate::contain_intrinsic_size(styles.get(node)) {
        return intrinsic;
    }
    if let Some(width) = crate::contain_inline_width(styles.get(node)) {
        return width;
    }
    if containers {
        if crate::grid::is_grid(styles.get(node))
            && let Some(width) =
                crate::grid_style::intrinsic_width(styles.get(node), available.max(0.0))
        {
            return width;
        }
        if let Some(width) =
            crate::grid::intrinsic_width(document, styles, node, available.max(0.0), fonts, true)
        {
            return constrain_width(styles.get(node), width, available.max(0.0));
        }
        if crate::flex_style::is_flex(styles.get(node)) {
            let width = crate::flex::intrinsic_width(
                document,
                styles,
                node,
                available.max(0.0),
                fonts,
                true,
            );
            return constrain_width(styles.get(node), width, available.max(0.0));
        }
        if crate::table::is_table(styles.get(node)) {
            let width =
                crate::table::intrinsic_width(document, styles, node, available.max(0.0), fonts);
            return constrain_width(styles.get(node), width, available.max(0.0));
        }
    }
    let mut tokens = Vec::new();
    let mut pending = Pending::default();
    let walk = collect::Walk {
        document,
        styles,
        base: available.max(0.0),
        fonts,
        images: None,
    };
    let mut first = styles
        .first_letter(node)
        .map(|pseudo| resolve(Some(pseudo), &style, &text, fonts).0);
    collect::append_pseudo(
        &walk,
        &style,
        &text,
        styles.before(node),
        styles.before_text(node),
        &mut first,
        &mut tokens,
        &mut pending,
    );
    if let Some(current) = document.node(node) {
        for child in current.children() {
            collect::collect(
                &walk,
                *child,
                &style,
                &text,
                &mut first,
                &mut tokens,
                &mut pending,
            );
        }
    }
    collect::append_pseudo(
        &walk,
        &style,
        &text,
        styles.after(node),
        styles.after_text(node),
        &mut first,
        &mut tokens,
        &mut pending,
    );
    let mut widest = 0.0f32;
    if !tokens.is_empty() {
        // The first line of the max-content measure carries the text indent.
        let indent = text_indent(styles.get(node), available.max(0.0), style.font_size);
        let preferred = if indent.hang_first || indent.hang_last {
            intrinsic::hanging_width(&tokens, indent.hang_first, indent.hang_last, fonts)
        } else {
            intrinsic::preferred_width(&tokens, fonts)
        };
        widest = (preferred + indent.first).max(0.0);
    }
    let base = available.max(0.0);
    for child in crate::flow::inline_blocks::children(document, styles, node) {
        let computed = styles.get(child);
        if crate::scheme(computed) == crate::Scheme::Absolute {
            continue;
        }
        let margins = crate::margin_px(computed, PropertyId::MarginLeft, base)
            + crate::margin_px(computed, PropertyId::MarginRight, base);
        let metrics = crate::horizontal(computed, base, 0.0);
        let edges = metrics.horizontal_edges();
        let width = if crate::table::is_table(computed) {
            let maximum = crate::table::intrinsic_width(document, styles, child, base, fonts);
            let specified = match crate::length(computed, PropertyId::Width) {
                Some(crate::Length::Auto) | None => 0.0,
                Some(_) => metrics.content_width,
            };
            maximum.max(specified) + edges
        } else {
            match crate::length(computed, PropertyId::Width) {
                Some(crate::Length::Auto) | None => {
                    max_content_width(document, styles, child, base, fonts) + edges
                }
                Some(_) => metrics.content_width + edges,
            }
        };
        widest = widest.max(width + margins);
    }
    let computed = styles.get(node);
    if let Some(aspect) = crate::aspect::read(computed)
        && let Some(height) = crate::used_height_in(computed, None, None)
    {
        let height = crate::flow::clamp_height(computed, None, base, height);
        let metrics = crate::horizontal(computed, base, 0.0);
        let edges_x = metrics.horizontal_edges();
        let edges_y = metrics.vertical_edges();
        let derived =
            aspect.width_for_height(height, edges_x, edges_y, crate::border_box(computed));
        widest = widest.max(derived);
    }
    constrain_width(computed, widest, base).max(0.0)
}

/// The block-axis width of a vertical writing mode block whose inline content
/// wraps to its declared height.
///
/// In a vertical writing mode a line box is a column, so the block axis is the
/// number of columns times their thickness. The inline content is built with
/// the same wrap as the layout pass, so the count matches the columns the
/// layout paints.
pub(crate) fn vertical_content_width(
    document: &Document,
    styles: &ComputedStyles<'_>,
    node: NodeId,
    available: f32,
    fonts: &FontSet,
) -> f32 {
    let (style, text) = block_style(document, styles, node, fonts);
    let mut tokens = Vec::new();
    let mut pending = Pending::default();
    let walk = collect::Walk {
        document,
        styles,
        base: available.max(0.0),
        fonts,
        images: None,
    };
    let mut first = styles
        .first_letter(node)
        .map(|pseudo| resolve(Some(pseudo), &style, &text, fonts).0);
    collect::append_pseudo(
        &walk,
        &style,
        &text,
        styles.before(node),
        styles.before_text(node),
        &mut first,
        &mut tokens,
        &mut pending,
    );
    if let Some(current) = document.node(node) {
        for child in current.children() {
            collect::collect(
                &walk,
                *child,
                &style,
                &text,
                &mut first,
                &mut tokens,
                &mut pending,
            );
        }
    }
    collect::append_pseudo(
        &walk,
        &style,
        &text,
        styles.after(node),
        styles.after_text(node),
        &mut first,
        &mut tokens,
        &mut pending,
    );
    if tokens.is_empty() {
        return 0.0;
    }
    let wrap = crate::used_height_in(styles.get(node), None, None).unwrap_or(1.0e7);
    let lines = super::lines::build(
        &tokens,
        wrap,
        super::style::Indent::none(),
        style.line_height,
        fonts,
    );
    lines
        .iter()
        .map(|line| {
            if line.height > 0.0 {
                line.height
            } else {
                style.line_height
            }
        })
        .sum()
}

pub(crate) fn max_content_width_raw(
    document: &Document,
    styles: &ComputedStyles<'_>,
    node: NodeId,
    available: f32,
    fonts: &FontSet,
) -> f32 {
    let (style, text) = block_style(document, styles, node, fonts);
    if let Some((intrinsic, _)) = crate::contain_intrinsic_size(styles.get(node)) {
        return intrinsic;
    }
    if let Some(width) = crate::contain_inline_width(styles.get(node)) {
        return width;
    }
    if crate::grid::is_grid(styles.get(node))
        && let Some(width) =
            crate::grid_style::intrinsic_width(styles.get(node), available.max(0.0))
    {
        return width;
    }
    if let Some(width) =
        crate::grid::intrinsic_width(document, styles, node, available.max(0.0), fonts, true)
    {
        return constrain_width(styles.get(node), width, available.max(0.0));
    }
    if crate::flex_style::is_flex(styles.get(node)) {
        let width =
            crate::flex::intrinsic_width(document, styles, node, available.max(0.0), fonts, true);
        return constrain_width(styles.get(node), width, available.max(0.0));
    }
    if crate::table::is_table(styles.get(node)) {
        let width =
            crate::table::intrinsic_width(document, styles, node, available.max(0.0), fonts);
        return constrain_width(styles.get(node), width, available.max(0.0));
    }
    let mut tokens = Vec::new();
    let mut pending = Pending::default();
    let walk = collect::Walk {
        document,
        styles,
        base: available.max(0.0),
        fonts,
        images: None,
    };
    let mut first = styles
        .first_letter(node)
        .map(|pseudo| resolve(Some(pseudo), &style, &text, fonts).0);
    collect::append_pseudo(
        &walk,
        &style,
        &text,
        styles.before(node),
        styles.before_text(node),
        &mut first,
        &mut tokens,
        &mut pending,
    );
    if let Some(current) = document.node(node) {
        for child in current.children() {
            collect::collect(
                &walk,
                *child,
                &style,
                &text,
                &mut first,
                &mut tokens,
                &mut pending,
            );
        }
    }
    collect::append_pseudo(
        &walk,
        &style,
        &text,
        styles.after(node),
        styles.after_text(node),
        &mut first,
        &mut tokens,
        &mut pending,
    );
    let mut widest = 0.0f32;
    if !tokens.is_empty() {
        // The first line of the max-content measure carries the text indent.
        let indent = text_indent(styles.get(node), available.max(0.0), style.font_size);
        let preferred = if indent.hang_first || indent.hang_last {
            intrinsic::hanging_width(&tokens, indent.hang_first, indent.hang_last, fonts)
        } else {
            intrinsic::preferred_width(&tokens, fonts)
        };
        widest = (preferred + indent.first).max(0.0);
    }
    let base = available.max(0.0);
    for child in crate::flow::inline_blocks::children(document, styles, node) {
        let computed = styles.get(child);
        if crate::scheme(computed) == crate::Scheme::Absolute {
            continue;
        }
        let margins = crate::margin_px(computed, PropertyId::MarginLeft, base)
            + crate::margin_px(computed, PropertyId::MarginRight, base);
        let metrics = crate::horizontal(computed, base, 0.0);
        let edges = metrics.horizontal_edges();
        let width = match crate::length(computed, PropertyId::Width) {
            Some(crate::Length::Auto) | None => {
                max_content_width(document, styles, child, base, fonts) + edges
            }
            Some(_) => metrics.content_width + edges,
        };
        widest = widest.max(width + margins);
    }
    let computed = styles.get(node);
    if let Some(aspect) = crate::aspect::read(computed)
        && let Some(height) = crate::used_height_in(computed, None, None)
    {
        let height = crate::flow::clamp_height(computed, None, base, height);
        let metrics = crate::horizontal(computed, base, 0.0);
        let edges_x = metrics.horizontal_edges();
        let edges_y = metrics.vertical_edges();
        let derived =
            aspect.width_for_height(height, edges_x, edges_y, crate::border_box(computed));
        widest = widest.max(derived);
    }
    widest.max(0.0)
}

/// Clamps one preferred content width by the box `min-width` and `max-width`.
fn constrain_width(style: Option<&zip_style::ComputedStyle<'_>>, width: f32, base: f32) -> f32 {
    let border = crate::border_box(style);
    let edges = if border {
        crate::horizontal(style, base, 0.0).horizontal_edges()
    } else {
        0.0
    };
    let adjust = |limit: f32| {
        if border {
            (limit - edges).max(0.0)
        } else {
            limit
        }
    };
    let mut used = width;
    if let Some(maximum) = crate::length_px(style, PropertyId::MaxWidth, base) {
        used = used.min(adjust(maximum));
    }
    if let Some(minimum) = crate::length_px(style, PropertyId::MinWidth, base) {
        used = used.max(adjust(minimum));
    }
    used.max(0.0)
}

/// The preferred minimum width of the content of a block, for a float that
/// shrinks to fit its content and for `width: min-content`.
///
/// The inline content is measured on the narrowest lines it can wrap into,
/// and the block children add their own preferred minimum widths.
pub(crate) fn min_content_width(
    document: &Document,
    styles: &ComputedStyles<'_>,
    node: NodeId,
    available: f32,
    fonts: &FontSet,
) -> f32 {
    let (style, text) = block_style(document, styles, node, fonts);
    if let Some((intrinsic, _)) = crate::contain_intrinsic_size(styles.get(node)) {
        return intrinsic;
    }
    if let Some(width) = crate::contain_inline_width(styles.get(node)) {
        return width;
    }
    if crate::grid::is_grid(styles.get(node))
        && let Some(width) =
            crate::grid_style::intrinsic_width(styles.get(node), available.max(0.0))
    {
        return width;
    }
    if let Some(width) =
        crate::grid::intrinsic_width(document, styles, node, available.max(0.0), fonts, false)
    {
        return constrain_width(styles.get(node), width, available.max(0.0));
    }
    if crate::flex_style::is_flex(styles.get(node)) {
        let width =
            crate::flex::intrinsic_width(document, styles, node, available.max(0.0), fonts, false);
        return constrain_width(styles.get(node), width, available.max(0.0));
    }
    if crate::table::is_table(styles.get(node)) {
        // A table never shrinks below its minimum intrinsic width, so
        // `max-width` does not clamp it either.
        let width =
            crate::table::min_intrinsic_width(document, styles, node, available.max(0.0), fonts);
        return width.max(0.0);
    }
    let mut tokens = Vec::new();
    let mut pending = Pending::default();
    let walk = collect::Walk {
        document,
        styles,
        base: available.max(0.0),
        fonts,
        images: None,
    };
    let mut first = styles
        .first_letter(node)
        .map(|pseudo| resolve(Some(pseudo), &style, &text, fonts).0);
    collect::append_pseudo(
        &walk,
        &style,
        &text,
        styles.before(node),
        styles.before_text(node),
        &mut first,
        &mut tokens,
        &mut pending,
    );
    if let Some(current) = document.node(node) {
        for child in current.children() {
            collect::collect(
                &walk,
                *child,
                &style,
                &text,
                &mut first,
                &mut tokens,
                &mut pending,
            );
        }
    }
    collect::append_pseudo(
        &walk,
        &style,
        &text,
        styles.after(node),
        styles.after_text(node),
        &mut first,
        &mut tokens,
        &mut pending,
    );
    let mut narrowest = 0.0f32;
    if !tokens.is_empty() {
        narrowest = intrinsic::min_content_width(&tokens, fonts);
    }
    let base = available.max(0.0);
    for child in crate::flow::inline_blocks::children(document, styles, node) {
        let computed = styles.get(child);
        if crate::scheme(computed) == crate::Scheme::Absolute {
            continue;
        }
        let margins = crate::margin_px(computed, PropertyId::MarginLeft, base)
            + crate::margin_px(computed, PropertyId::MarginRight, base);
        let metrics = crate::horizontal(computed, base, 0.0);
        let edges = metrics.horizontal_edges();
        let width = if crate::table::is_table(computed) {
            let minimum = crate::table::min_intrinsic_width(document, styles, child, base, fonts);
            let specified = match crate::length(computed, PropertyId::Width) {
                Some(crate::Length::Auto) | None => 0.0,
                Some(_) => metrics.content_width,
            };
            minimum.max(specified) + edges
        } else {
            match crate::length(computed, PropertyId::Width) {
                Some(crate::Length::Auto) | None => {
                    min_content_width(document, styles, child, base, fonts) + edges
                }
                Some(_) => metrics.content_width + edges,
            }
        };
        narrowest = narrowest.max(width + margins);
    }
    let computed = styles.get(node);
    if let Some(aspect) = crate::aspect::read(computed)
        && let Some(height) = crate::used_height_in(computed, None, None)
    {
        let height = crate::flow::clamp_height(computed, None, base, height);
        let metrics = crate::horizontal(computed, base, 0.0);
        let edges_x = metrics.horizontal_edges();
        let edges_y = metrics.vertical_edges();
        let derived =
            aspect.width_for_height(height, edges_x, edges_y, crate::border_box(computed));
        narrowest = narrowest.max(derived);
    }
    constrain_width(computed, narrowest, base).max(0.0)
}
