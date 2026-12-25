//! Collection of the items of a flex container.

use super::super::intrinsic;
use super::sizing::{fit_content_size, keyword_width};
use super::{Item, automatic_minimum, is_auto, is_item, min_height_auto, min_width_auto, order};
use super::{minimum, replaced};
use crate::flex_style::{Align, Axis, collapsed, number};
use crate::*;
use zip_dom::Document;
use zip_style::{ComputedStyles, PropertyId};

/// Collects the items of the container, in the order they are laid out.
#[allow(clippy::too_many_arguments)]
pub(crate) fn collect(
    document: &Document,
    node: &zip_dom::Node,
    styles: &ComputedStyles<'_>,
    content: &ContentRect,
    fonts: &FontSet,
    axis: Axis,
    align: Align,
    viewport: ViewportSize,
    image_sizes: &std::collections::HashMap<String, crate::ImageSize>,
) -> Vec<Item> {
    let mut items = Vec::new();
    for child in node.children() {
        if !is_item(document, *child) {
            continue;
        }
        let style = styles.get(*child);
        if scheme(style) == Scheme::Absolute {
            continue;
        }
        let mut metrics = horizontal(style, content.width, 0.0);
        // An `auto` main margin absorbs free space in the line, not in the
        // block metrics, so it counts as zero here.
        if matches!(length(style, PropertyId::MarginLeft), Some(Length::Auto)) {
            metrics.margin_left = 0.0;
        }
        let declared_width = length(style, PropertyId::Width);
        let mut basis = length(style, PropertyId::FlexBasis).and_then(|declared| match declared {
            Length::Auto => None,
            Length::Px(value) => (value.is_finite() && value >= 0.0).then_some(value),
            Length::Percent(fraction) if axis.is_row() => Some(content.width * fraction),
            Length::Percent(fraction) => content.height.map(|height| height * fraction),
            declared if axis.is_row() => declared.resolve(content.width),
            declared => content.height.and_then(|height| declared.resolve(height)),
        });
        // A zero percentage `flex-basis` is zero against any main size, so it
        // also replaces the height of a column item whose container has no
        // definite height. A non-zero percentage there behaves as `auto`.
        let declared_basis = length(style, PropertyId::FlexBasis);
        if !axis.is_row() && content.height.is_none() {
            // A percentage or zero basis cannot resolve without a definite
            // height, so it behaves as `auto`; a positive length keeps its
            // definite main size. A zero basis with a definite height stays
            // zero, so percentage children of that item stay indefinite.
            let definite_height = matches!(
                length(style, PropertyId::Height),
                Some(height) if !matches!(height, Length::Auto)
            );
            let zero_declared = matches!(declared_basis, Some(Length::Percent(fraction)) if fraction == 0.0)
                || basis == Some(0.0);
            basis = if zero_declared {
                definite_height.then_some(0.0)
            } else {
                match basis {
                    Some(value) if value > 0.0 => {
                        (!matches!(declared_basis, Some(Length::Percent(_)))).then_some(value)
                    }
                    _ => None,
                }
            };
        }
        // `flex-basis` wins over `width` when it is not `auto`. The basis is
        // the content size of the item; a block size that the item is given
        // later replaces it after the free space is shared.
        let mut main = match (basis, declared_width) {
            (Some(basis), _) => basis,
            (None, Some(Length::Auto) | None) => 0.0,
            (None, Some(_)) => metrics.content_width,
        };
        let content_basis = style.is_some_and(|style| {
            style
                .get(PropertyId::FlexBasis)
                .trim()
                .eq_ignore_ascii_case("content")
        });
        let mut automatic = matches!(declared_width, Some(Length::Auto) | None) && basis.is_none();
        if axis.is_row() {
            let margins =
                metrics.margin_left + crate::flex_style::right_margin(style, content.width);
            let outer = margins + metrics.horizontal_edges();
            // `stretch()` and a fixed `fit-content()` argument size the
            // item's margin box, so its margins, padding and border come out
            // of the argument.
            if let Some(style) = style {
                let basis_text = style.get(PropertyId::FlexBasis);
                let basis_text = basis_text.trim();
                let lower = basis_text.to_ascii_lowercase();
                if basis.is_none() && lower.starts_with("stretch(") && basis_text.ends_with(')') {
                    let inside = &basis_text[8..basis_text.len() - 1];
                    let font_size =
                        length_px(Some(style), PropertyId::FontSize, content.width).unwrap_or(16.0);
                    if let Some(target) = Length::read(inside, font_size)
                        .and_then(|length| length.resolve(content.width))
                    {
                        let width = (target - outer).max(0.0);
                        basis = Some(width);
                        main = width;
                        automatic = false;
                    }
                }
            }
            if basis.is_none()
                && matches!(declared_width, Some(Length::Auto) | None)
                && let Some(width) = fit_content_size(
                    document,
                    styles,
                    *child,
                    style,
                    PropertyId::FlexBasis,
                    content.width,
                    fonts,
                    outer,
                )
            {
                basis = Some(width);
                main = width;
                automatic = false;
            }
            if let Some(width) = fit_content_size(
                document,
                styles,
                *child,
                style,
                PropertyId::Width,
                content.width,
                fonts,
                outer,
            ) {
                main = width;
                automatic = false;
                metrics.content_width = width;
            }
        }
        if !axis.is_row() && content_basis {
            automatic = false;
        }
        // A replaced item takes its own content size: the decoded image or the
        // SVG viewport, with the declared height transferred through the
        // intrinsic ratio. The text pass does not see replaced content.
        let replaced = crate::image::is_image_element(document, *child)
            || crate::image::is_svg_element(document, *child);
        // The width that a row item's aspect ratio transfers from a definite
        // cross size: its height, or the stretched height of the line.
        if axis.is_row() && (automatic || content_basis) {
            if let Some(width) = replaced::aspect_width(style, content, metrics) {
                main = width;
                automatic = false;
            } else if content.height.is_some()
                && (is_auto(style, PropertyId::MarginTop)
                    || is_auto(style, PropertyId::MarginBottom))
            {
                automatic = false;
            }
        }
        // A row item with an automatic flex base size takes its max-content
        // width, not a share of the free space. Only `flex-grow` shares that
        // space later. A declared minimum width is not part of that base size;
        // it applies as a minimum when the main sizes are resolved.
        if axis.is_row() && automatic {
            if replaced {
                main = replaced::auto_replaced_width(
                    document,
                    *child,
                    style,
                    content,
                    viewport,
                    metrics,
                    declared_width,
                    image_sizes,
                );
                automatic = false;
            } else {
                let auto_width = style;
                let raw = if crate::grid::is_grid(auto_width)
                    || crate::flex_style::is_flex(auto_width)
                {
                    intrinsic::intrinsic_width(document, styles, *child, content.width, fonts, true)
                } else {
                    crate::text::max_content_width_raw(
                        document,
                        styles,
                        *child,
                        content.width,
                        fonts,
                    )
                };
                main = raw.max(0.0);
                automatic = false;
            }
        }
        // Size containment gives an `auto`-width row item an intrinsic width,
        // which is its flex base size as well as its minimum size.
        if axis.is_row() && automatic {
            let intrinsic = crate::contain_intrinsic_size(style)
                .map(|(width, _)| width)
                .or_else(|| crate::contain_inline_width(style));
            if let Some(width) = intrinsic {
                main = width;
                automatic = false;
            }
        }
        // A definite `flex-basis` of a column item, even zero, is its main
        // size and replaces its height.
        let mut main_height = if !axis.is_row() { basis } else { None };
        if !axis.is_row()
            && content_basis
            && let Some(aspect) = crate::aspect::read(style)
            && matches!(declared_width, Some(length) if !matches!(length, Length::Auto))
        {
            let edges_x = metrics.horizontal_edges();
            let edges_y = metrics.vertical_edges();
            main =
                aspect.height_for_width(metrics.content_width, edges_x, edges_y, border_box(style));
            main_height = Some(main);
        }
        // The natural height of a replaced item, for its content-based minimum.
        // A column item's automatic minimum is its content height, capped by
        // its definite height: the item cannot shrink below its content
        // unless `min-height` is not `auto`.
        let column_minimum = if !axis.is_row()
            && min_height_auto(style)
            && automatic_minimum(style)
            && !crate::table::is_table(style)
        {
            minimum::column_minimum_content(
                document,
                styles,
                *child,
                style,
                declared_width,
                content,
                viewport,
                metrics,
                align,
                image_sizes,
                replaced,
            )
        } else {
            0.0
        };
        // A column item with a keyword `max-height` caps its used height.
        let max_main = if !axis.is_row() {
            let text = style
                .map_or("", |style| style.get(PropertyId::MaxHeight))
                .trim();
            (text.eq_ignore_ascii_case("min-content") || text.eq_ignore_ascii_case("max-content"))
                .then(|| intrinsic::content_height(document, styles, *child, content.width))
        } else {
            None
        };
        // The automatic minimum size is the content-based minimum, capped by
        // a definite specified size: a `width: 75px` item does not grow to
        // fit wider content, its content overflows instead.
        let mut minimum = if axis.is_row() && min_width_auto(style) && automatic_minimum(style) {
            minimum::row_minimum_content(
                document,
                styles,
                *child,
                style,
                declared_width,
                content,
                viewport,
                metrics,
                fonts,
                image_sizes,
                replaced,
            )
        } else {
            column_minimum
        };
        // An explicit `min-width` raises the minimum size on the main axis.
        if axis.is_row()
            && !min_width_auto(style)
            && let Some(minimum_width) = length_px(style, PropertyId::MinWidth, content.width)
            && minimum_width.is_finite()
        {
            let edges_x = metrics.horizontal_edges();
            let adjusted = if border_box(style) {
                (minimum_width - edges_x).max(0.0)
            } else {
                minimum_width.max(0.0)
            };
            minimum = minimum.max(adjusted);
        }
        // An explicit `min-height` raises the minimum size of a column item.
        if !axis.is_row()
            && !min_height_auto(style)
            && let Some(minimum_height) =
                length_px(style, PropertyId::MinHeight, content.height.unwrap_or(0.0))
            && minimum_height.is_finite()
        {
            let edges_y = metrics.vertical_edges();
            let adjusted = if border_box(style) {
                minimum_height.max(0.0)
            } else {
                minimum_height.max(0.0) + edges_y
            };
            minimum = minimum.max(adjusted);
        }
        // A table keeps its own used minimum width even with `min-width: 0`.
        if axis.is_row() && crate::table::is_table(style) {
            minimum = minimum.max(intrinsic::min_width(
                document,
                styles,
                *child,
                content.width,
                fonts,
            ));
        }
        let keyword_min = if !min_width_auto(style) {
            keyword_width(
                document,
                styles,
                *child,
                style,
                PropertyId::MinWidth,
                content.width,
                fonts,
            )
        } else {
            None
        };
        let keyword_max = keyword_width(
            document,
            styles,
            *child,
            style,
            PropertyId::MaxWidth,
            content.width,
            fonts,
        );
        items.push(Item {
            node: *child,
            metrics,
            main: if automatic { 0.0 } else { main },
            declared_height: length(style, PropertyId::Height),
            grow: number(style, PropertyId::FlexGrow, 0.0),
            shrink: number(style, PropertyId::FlexShrink, 1.0),
            minimum,
            collapsed: collapsed(style),
            replaced,
            automatic,
            auto_left: is_auto(style, PropertyId::MarginLeft),
            auto_right: is_auto(style, PropertyId::MarginRight),
            auto_top: is_auto(style, PropertyId::MarginTop),
            auto_bottom: is_auto(style, PropertyId::MarginBottom),
            start: 0,
            run: 0,
            height: 0.0,
            main_height,
            max_main,
            keyword_min,
            keyword_max,
        });
    }
    items.sort_by_key(|item| order(styles.get(item.node)));
    items
}
