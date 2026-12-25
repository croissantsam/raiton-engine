//! Placement and sizing of an absolutely positioned box.

use super::align;
use super::anchor;
use super::constraints::{Dimension, clamp_dimension, overflow_visible};
use super::containing::used_containing;
use super::paint;
use super::sizing::{Dimensions, resolve_dimensions};
use crate::*;
use zip_dom::{Document, NodeId};
use zip_style::{ComputedStyle, ComputedStyles, PropertyId};

/// Lays out one absolutely positioned box, with an optional `@position-try`
/// style that overrides the cascaded one.
#[allow(clippy::too_many_arguments)]
pub(super) fn layout_absolute_styled(
    document: &Document,
    node: NodeId,
    parent_node: NodeId,
    styles: &ComputedStyles<'_>,
    static_top: f32,
    parent: ContentRect,
    containing: Containing,
    static_position: Option<(f32, f32)>,
    forced_style: Option<&ComputedStyle<'_>>,
    flow: &mut Flow<'_>,
) {
    let static_x = static_position.map(|position| position.0);
    let static_y = static_position.map_or(static_top, |position| position.1);
    let style = forced_style.or_else(|| styles.get(node));
    let containing = used_containing(document, node, styles, containing, flow);
    let is_image = is_image_element(document, node);
    let is_svg = is_svg_element(document, node);
    let aspect = crate::aspect::read(style);
    let base = containing.width;
    let uniform = uniform_border(style);
    let border_width = uniform.map_or(0.0, |(width, _, _)| width);
    let border_color = uniform.map(|(_, color, _)| color);
    let border_style = uniform.map_or(BorderStyle::None, |(_, _, kind)| kind);
    let sides = border_sides(style);
    let left_width = sides[3].width;
    let right_width = sides[1].width;
    let top_width = sides[0].width;
    let bottom_width = sides[2].width;
    let side = |index: usize| {
        if uniform.is_some() || !flow.side_borders {
            return None;
        }
        let side = sides[index];
        if side.width <= 0.0 {
            return None;
        }
        side.color.map(|color| (side.width, color))
    };
    let border_left = side(3);
    let border_right = side(1);
    let border_top = side(0);
    let border_bottom = side(2);
    let viewport = Some(flow.viewport);
    let padding_left = length_px_in(style, PropertyId::PaddingLeft, base, viewport).unwrap_or(0.0);
    let padding_right =
        length_px_in(style, PropertyId::PaddingRight, base, viewport).unwrap_or(0.0);
    let padding_top = length_px_in(style, PropertyId::PaddingTop, base, viewport).unwrap_or(0.0);
    let padding_bottom =
        length_px_in(style, PropertyId::PaddingBottom, base, viewport).unwrap_or(0.0);
    let mut margin_left = margin_px(style, PropertyId::MarginLeft, base);
    let mut margin_right = margin_px(style, PropertyId::MarginRight, base);
    let mut margin_top = margin_px(style, PropertyId::MarginTop, base);
    let mut margin_bottom = margin_px(style, PropertyId::MarginBottom, base);
    let margin_left_auto = matches!(length(style, PropertyId::MarginLeft), Some(Length::Auto));
    let margin_right_auto = matches!(length(style, PropertyId::MarginRight), Some(Length::Auto));
    let margin_top_auto = matches!(length(style, PropertyId::MarginTop), Some(Length::Auto));
    let margin_bottom_auto = matches!(length(style, PropertyId::MarginBottom), Some(Length::Auto));
    let edges_x = padding_left + padding_right + left_width + right_width;
    let edges_y = padding_top + padding_bottom + top_width + bottom_width;
    let area = anchor::area_for(
        document,
        styles,
        flow,
        node,
        parent_node,
        parent,
        containing,
    );
    let raw_containing = containing;
    let containing = area.map_or(containing, |area| Containing {
        x: area.region_x(),
        y: area.region_y(),
        width: area.region_width(),
        height: Some(area.region_height()),
        owner: raw_containing.owner,
    });
    let base = containing.width;
    let mut offsets = offsets(style, base, containing.height);
    for (property, slot) in [
        (PropertyId::Left, &mut offsets.left),
        (PropertyId::Right, &mut offsets.right),
        (PropertyId::Top, &mut offsets.top),
        (PropertyId::Bottom, &mut offsets.bottom),
    ] {
        if anchor::inset_uses_anchor(style, property) {
            let rect = anchor::anchor_for_property(
                document,
                styles,
                flow,
                node,
                parent_node,
                parent,
                containing,
                property,
            );
            if let Some(value) = anchor::inset(style, property, rect, containing) {
                *slot = Some(value);
            }
        }
    }
    let width_auto = matches!(length(style, PropertyId::Width), Some(Length::Auto) | None);
    // Static position and over-constrained offsets follow the containing
    // block's direction, not the direction of the positioned box itself.
    let rtl = styles.get(parent_node).is_some_and(|computed| {
        computed
            .get(PropertyId::Direction)
            .trim()
            .eq_ignore_ascii_case("rtl")
    });

    let Dimensions {
        content_width,
        declared_height,
        aspect_height_derived,
    } = resolve_dimensions(
        document,
        node,
        parent_node,
        parent,
        styles,
        style,
        flow,
        containing,
        base,
        viewport,
        is_image,
        is_svg,
        aspect,
        edges_x,
        edges_y,
        offsets,
        margin_left,
        margin_right,
        margin_top,
        margin_bottom,
    );
    let box_width = content_width + edges_x;

    let index = flow.boxes.len();
    let run_start = flow.runs.len();
    let (paint_z, transformed_ancestor) = crate::flow::stacking_info(document, styles, node);
    let stacking_context = crate::flow::creates_stacking_context(document, styles, node);
    flow.boxes.push(BlockBox {
        node: Some(node),
        x: static_x.unwrap_or(parent.x) + margin_left,
        y: static_y,
        width: box_width,
        height: 0.0,
        floating: false,
        background: background(style),
        border_width,
        border_color,
        border_style,
        border_radius: 0.0,
        corner_shape: CornerShape::Round,
        border_radii: [[0.0; 2]; 4],
        filter: [FilterOp::None; 4],
        backdrop_filter: [FilterOp::None; 4],
        blend_mode: BlendMode::Normal,
        opacity: 1.0,
        transform_box: TransformBox::ViewBox,
        mask_gradient: None,
        mask_layer: None,
        mask_luminance: false,
        clip_path: None,
        gradient: None,
        gradient2: None,
        layer: None,
        layer2: None,
        background_clip_text: background_clip_text(style),
        shadow: shadow::box_shadow(style),
        outline: shadow::outline(style),
        clip: None,
        clips: clips(style),
        clips_y: clips_y(style),
        transform: None,
        z_index: paint_z,
        transformed_ancestor,
        positioned: true,
        stacking_context,
        svg_range: (0, 0),
        containing_block: containing.owner,
        overflow_clip: None,
        border_left,
        border_right,
        border_top,
        border_bottom,
        background_image: None,
        background_image2: None,
        content_image: None,
    });

    let inside = Containing {
        x: static_x.unwrap_or(parent.x) + margin_left + left_width,
        y: static_y + top_width,
        width: content_width + padding_left + padding_right,
        height: declared_height.map(|height| height + padding_top + padding_bottom),
        owner: ContainingBlock::Box(index),
    };
    let content = ContentRect {
        x: inside.x + padding_left,
        y: inside.y + padding_top,
        width: content_width,
        height: declared_height,
    };
    let (children_height, text_height) = if is_svg {
        (0.0, 0.0)
    } else {
        let children_height = crate::flow::layout_children_contained(
            document, node, styles, content, false, inside, flow,
        );
        let text_height = if crate::multicol::handles_inline(document, node, styles) {
            // The multi-column pass already laid out the inline content.
            0.0
        } else {
            text::layout_inline(
                text::InlineContent {
                    document,
                    styles,
                    node,
                    x: content.x,
                    y: content.y + children_height,
                    width: content.width,
                    fonts: flow.fonts,
                    images: Some(flow.image_sizes),
                },
                flow.runs,
            )
        };
        (children_height, text_height)
    };
    let natural_content_height = children_height + text_height;
    let automatic_height = style.is_none_or(|computed| {
        let text = computed.get(PropertyId::MinHeight).trim();
        text.is_empty() || text.eq_ignore_ascii_case("auto")
    });
    let height_keyword = style.is_some_and(|computed| {
        let height = computed.get(PropertyId::Height).trim();
        height.eq_ignore_ascii_case("min-content")
            || height.eq_ignore_ascii_case("max-content")
            || height.eq_ignore_ascii_case("fit-content")
    });
    let raw_height = match declared_height {
        Some(value) => {
            if aspect_height_derived && overflow_visible(style) && automatic_height {
                value.max(natural_content_height)
            } else {
                value
            }
        }
        None if height_keyword => natural_content_height,
        None => match (offsets.top, offsets.bottom, containing.height) {
            (Some(top), Some(bottom), Some(base)) if !crate::table::is_table(style) => {
                (base - top - bottom - edges_y - margin_top - margin_bottom).max(0.0)
            }
            _ => natural_content_height,
        },
    };
    let height = clamp_dimension(
        style,
        Dimension {
            value: raw_height,
            minimum: PropertyId::MinHeight,
            maximum: PropertyId::MaxHeight,
            base: containing.height,
            edges: edges_y,
            viewport: Some(flow.viewport),
            border_box: border_box(style),
            content: Some(natural_content_height),
        },
    ) + edges_y;

    // An absolutely positioned box solves its `auto` margins against the
    // containing block when both offsets and the box size are definite. Two
    // `auto` margins share the free space; one takes all of it.
    if let (Some(left), Some(right)) = (offsets.left, offsets.right) {
        let free = containing.width - left - right - box_width - margin_left - margin_right;
        match (margin_left_auto, margin_right_auto) {
            (true, true) => {
                if free >= 0.0 {
                    margin_left = free / 2.0;
                    margin_right = free / 2.0;
                } else {
                    if rtl {
                        margin_right = 0.0;
                        margin_left = free;
                    } else {
                        margin_left = 0.0;
                        margin_right = free;
                    }
                }
            }
            (true, false) => margin_left = free,
            (false, true) => margin_right = free,
            (false, false) => {}
        }
    }
    if let (Some(top), Some(bottom), Some(base)) = (offsets.top, offsets.bottom, containing.height)
    {
        let free = base - top - bottom - height - margin_top - margin_bottom;
        match (margin_top_auto, margin_bottom_auto) {
            (true, true) => {
                margin_top = free / 2.0;
                margin_bottom = free / 2.0;
            }
            (true, false) => margin_top = free,
            (false, true) => margin_bottom = free,
            (false, false) => {}
        }
    }
    let mut x = match (offsets.left, offsets.right) {
        (Some(_), Some(right)) if !width_auto && rtl => {
            containing.x + containing.width - right - margin_right - box_width
        }
        (Some(left), _) => containing.x + left + margin_left,
        (None, Some(right)) => containing.x + containing.width - right - margin_right - box_width,
        (None, None) if static_x.is_some() => static_x.unwrap_or(parent.x) + margin_left,
        (None, None) if rtl => parent.x + parent.width - margin_right - box_width,
        (None, None) => parent.x + margin_left,
    };
    let mut y = match (offsets.top, offsets.bottom) {
        (Some(top), _) => containing.y + top + margin_top,
        (None, Some(bottom)) => match containing.height {
            Some(base) => containing.y + base - bottom - margin_bottom - height,
            None => static_y,
        },
        (None, None) => static_y,
    };
    if let Some(area) = area
        && offsets.left.is_none()
        && offsets.right.is_none()
        && offsets.top.is_none()
        && offsets.bottom.is_none()
    {
        let (placed_x, placed_y) = area.place(
            style,
            box_width,
            height,
            [margin_left, margin_top, margin_right, margin_bottom],
        );
        x = placed_x;
        y = placed_y;
    }
    // A simple `flip-block` / `flip-inline` fallback moves a box that
    // overflows its containing block to the other side of its anchor.
    let (x, y) = align::adjust(
        document,
        styles,
        flow,
        node,
        parent_node,
        parent,
        containing,
        style,
        offsets,
        x,
        y,
        box_width,
        height,
        margin_left,
        margin_right,
        margin_top,
        margin_bottom,
    );
    // `position-visibility: no-overflow` hides the box when it overflows its
    // containing block. The opacity group hides its descendants as well.
    let hidden = style.is_some_and(|computed| {
        computed
            .get(PropertyId::PositionVisibility)
            .split_whitespace()
            .any(|word| word.eq_ignore_ascii_case("no-overflow"))
    }) && raw_containing.height.is_some_and(|extent| {
        let epsilon = 0.5;
        x < raw_containing.x - epsilon
            || y < raw_containing.y - epsilon
            || x + box_width > raw_containing.x + raw_containing.width + epsilon
            || y + height > raw_containing.y + extent + epsilon
    });

    paint::finish(
        document,
        styles,
        node,
        style,
        flow,
        index,
        run_start,
        x,
        y,
        box_width,
        height,
        content_width,
        left_width,
        top_width,
        padding_left,
        padding_top,
        edges_y,
        containing,
        hidden,
        border_left,
        border_right,
        border_top,
        border_bottom,
        is_image,
        is_svg,
    )
}
