//! Laying out one block box and its variants.

use super::layout_block_inner;
use super::relative::relative_offsets;
use super::types::{BlockPlace, BlockSize, Flow};
use crate::*;
use zip_dom::{Document, NodeId};
use zip_style::ComputedStyles;

/// Lays out one block box and its descendants, and returns its used height.
///
/// `border_top` is the top edge of the border box. The box is pushed before its
/// children, which keeps paint order: a parent paints under its children.
pub(crate) fn layout_block(
    document: &Document,
    node: NodeId,
    styles: &ComputedStyles<'_>,
    place: BlockPlace,
    flow: &mut Flow<'_>,
) -> f32 {
    layout_block_sized(document, node, styles, place, None, flow)
}

/// Lays out one grid or flex item, whose margins never collapse with its
/// children.
pub(crate) fn layout_block_item(
    document: &Document,
    node: NodeId,
    styles: &ComputedStyles<'_>,
    place: BlockPlace,
    flow: &mut Flow<'_>,
) -> f32 {
    layout_block_inner(
        document,
        node,
        styles,
        place,
        BlockSize {
            width: None,
            height: None,
        },
        &float::Floats::new(),
        flow,
        true,
    )
}

/// Lays out one grid or flex item with an imposed border-box height.
pub(crate) fn layout_block_item_bounded(
    document: &Document,
    node: NodeId,
    styles: &ComputedStyles<'_>,
    place: BlockPlace,
    size: BlockSize,
    flow: &mut Flow<'_>,
) -> f32 {
    layout_block_inner(
        document,
        node,
        styles,
        place,
        size,
        &float::Floats::new(),
        flow,
        true,
    )
}

/// Reports whether a box lets its content overflow visually, so its automatic
/// minimum size is content based.
pub(super) fn overflow_visible(style: Option<&ComputedStyle<'_>>) -> bool {
    style.is_none_or(|computed| {
        computed
            .get(PropertyId::Overflow)
            .trim()
            .eq_ignore_ascii_case("visible")
            && computed
                .get(PropertyId::OverflowY)
                .trim()
                .eq_ignore_ascii_case("visible")
    })
}

/// Recomputes the horizontal `auto` margins of a box after its content width
/// changed.
pub(super) fn horizontal_auto_margins(
    style: Option<&ComputedStyle<'_>>,
    base: f32,
    edges: f32,
    metrics: &mut Horizontal,
) {
    let left = margin(style, PropertyId::MarginLeft, base, 0.0);
    let right = margin(style, PropertyId::MarginRight, base, 0.0);
    let free = (base - metrics.content_width - edges - left.unwrap_or(0.0) - right.unwrap_or(0.0))
        .max(0.0);
    metrics.margin_left = match (left, right) {
        (Some(left), _) => left,
        (None, Some(_)) => free,
        (None, None) => free / 2.0,
    };
}

/// Returns the bottom margin of the last block child in flow, if any.
pub(super) fn last_block_margin_bottom(
    document: &Document,
    styles: &ComputedStyles<'_>,
    node: NodeId,
    base: f32,
) -> f32 {
    inline_blocks::children(document, styles, node)
        .into_iter()
        .rev()
        .find(|child| {
            (is_block_child(document, *child, styles)
                || flex::is_flex(styles.get(*child))
                || grid::is_grid(styles.get(*child)))
                && scheme(styles.get(*child)) != Scheme::Absolute
                && float::side(styles.get(*child)).is_none()
        })
        .map_or(0.0, |child| {
            vertical_margin(styles.get(child), PropertyId::MarginBottom, base)
        })
}

/// Lays out one block box whose line boxes keep clear of the floats of its
/// parent container.
pub(crate) fn layout_block_beside(
    document: &Document,
    node: NodeId,
    styles: &ComputedStyles<'_>,
    place: BlockPlace,
    outside: &float::Floats,
    flow: &mut Flow<'_>,
) -> f32 {
    layout_block_inner(
        document,
        node,
        styles,
        place,
        BlockSize {
            width: None,
            height: None,
        },
        outside,
        flow,
        false,
    )
}

/// Lays out one block box with an imposed content width.
///
/// `Some(width)` takes the place of the `width` read from the style, which a
/// `flex-shrink` factor and a `min-content` size both need. `None` is the
/// normal block flow.
pub(crate) fn layout_block_sized(
    document: &Document,
    node: NodeId,
    styles: &ComputedStyles<'_>,
    place: BlockPlace,
    width: Option<f32>,
    flow: &mut Flow<'_>,
) -> f32 {
    layout_block_bounded(
        document,
        node,
        styles,
        place,
        BlockSize {
            width,
            height: None,
        },
        flow,
    )
}

/// Lays out a block box with imposed content width and border-box height.
pub(crate) fn layout_block_bounded(
    document: &Document,
    node: NodeId,
    styles: &ComputedStyles<'_>,
    place: BlockPlace,
    size: BlockSize,
    flow: &mut Flow<'_>,
) -> f32 {
    layout_block_inner(
        document,
        node,
        styles,
        place,
        size,
        &float::Floats::new(),
        flow,
        false,
    )
}

/// Pushes one box of a table part: a row group, a row, a column group or a
/// column. The table pass gives its border box; the part paints its own
/// background, outline, shadow and corners, and holds no content of its own.
#[allow(clippy::too_many_arguments)]
pub(crate) fn layout_part(
    document: &Document,
    styles: &ComputedStyles<'_>,
    node: NodeId,
    x: f32,
    y: f32,
    width: f32,
    height: f32,
    flow: &mut Flow<'_>,
) {
    let style = styles.get(node);
    let sides = border_sides(style);
    let border_left = sides[3].width;
    let border_right = sides[1].width;
    let border_top = sides[0].width;
    let border_bottom = sides[2].width;
    // The border box of a table part holds its borders: the area the table
    // pass gives it is the inner area, and the borders paint at its edges.
    let width = width + border_left + border_right;
    let height = height + border_top + border_bottom;
    let layers = super::backgrounds::block_layers(
        document,
        node,
        style,
        false,
        flow.image_sizes,
        flow.image_urls,
        super::backgrounds::Geometry {
            x,
            border_top: y,
            width,
            height,
            content: ContentRect {
                x,
                y,
                width,
                height: Some(height),
            },
            content_width: width,
            content_height: height,
        },
    );
    let (paint_z, transformed_ancestor) = super::stacking::stacking_info(document, styles, node);
    let uniform = uniform_border(style);
    let border_width = uniform.map_or(0.0, |(width, _, _)| width);
    let border_color = uniform.map(|(_, color, _)| color);
    let border_style = uniform.map_or(BorderStyle::None, |(_, _, kind)| kind);
    let side_slot = |index: usize| {
        if uniform.is_some() {
            return None;
        }
        let side = sides[index];
        if side.width <= 0.0 {
            return None;
        }
        side.color.map(|color| (side.width, color))
    };
    let border_left_slot = side_slot(3);
    let border_right_slot = side_slot(1);
    let border_top_slot = side_slot(0);
    let border_bottom_slot = side_slot(2);
    flow.boxes.push(BlockBox {
        node: Some(node),
        x,
        y,
        width,
        height,
        floating: false,
        background: background(style),
        border_width,
        border_color,
        border_style,
        border_radius: layers.radius,
        corner_shape: layers.shape,
        border_radii: border_radii(style, width, height),
        filter: filter_ops(style, PropertyId::Filter),
        backdrop_filter: filter_ops(style, PropertyId::BackdropFilter),
        blend_mode: blend_mode(style),
        opacity: opacity(style),
        transform_box: transform_box(style),
        mask_gradient: mask_gradient(style, width, height),
        mask_layer: None,
        mask_luminance: false,
        clip_path: None,
        gradient: gradient(style, width, height),
        gradient2: gradient2(style, width, height),
        layer: layer(style, x, y, width, height),
        layer2: layer2(style, x, y, width, height),
        background_clip_text: false,
        shadow: shadow::box_shadow(style),
        outline: part_outline(style),
        clip: None,
        clips: false,
        clips_y: false,
        transform: None,
        z_index: paint_z,
        transformed_ancestor,
        positioned: false,
        stacking_context: false,
        svg_range: (0, 0),
        containing_block: ContainingBlock::Flow,
        overflow_clip: None,
        border_left: border_left_slot,
        border_right: border_right_slot,
        border_top: border_top_slot,
        border_bottom: border_bottom_slot,
        background_image: layers.background_image,
        background_image2: layers.background_image2,
        content_image: layers.content_image,
    });
}

/// Returns the outline of a table part, where `outline` does not apply to a
/// column or column group.
fn part_outline(style: Option<&ComputedStyle<'_>>) -> Option<Outline> {
    let style = style?;
    let display = style.get(PropertyId::Display).trim();
    if display.eq_ignore_ascii_case("table-column")
        || display.eq_ignore_ascii_case("table-column-group")
    {
        return None;
    }
    shadow::outline(Some(style))
}

/// Returns the pixel shift of a `position: relative` box.
pub(crate) fn relative_shift(
    style: Option<&zip_style::ComputedStyle<'_>>,
    width: f32,
    height: Option<f32>,
) -> (f32, f32) {
    relative_delta(&relative_offsets(style, width, height))
}
