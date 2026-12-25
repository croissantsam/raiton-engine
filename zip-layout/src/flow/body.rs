//! The body of one block box: box creation, containing block and children pass.

use super::block_sizing::{BlockSizing, resolve_block_size};
use super::body_finish::finish_block;
use super::children::{layout_children_floating, layout_children_range_floating};
use super::inline_blocks;
use super::inline_content::{has_leading_inline_content, inline_segment_split, mark_runs};
use crate::*;
use zip_dom::{Document, NodeId};
use zip_style::ComputedStyles;

#[allow(clippy::too_many_arguments)]
pub(super) fn layout_block_body(
    document: &Document,
    node: NodeId,
    styles: &ComputedStyles<'_>,
    place: BlockPlace,
    size: BlockSize,
    outside: &float::Floats,
    flow: &mut Flow<'_>,
    independent: bool,
) -> f32 {
    let BlockPlace {
        border_top,
        parent,
        containing,
    } = place;
    let BlockSize { height, .. } = size;
    let style = styles.get(node);
    let BlockSizing {
        metrics,
        is_image,
        is_svg,
        ratio_height,
        replaced_height,
    } = resolve_block_size(document, node, styles, style, parent, size, flow);
    let x = parent.x + metrics.margin_left;
    let width = metrics.content_width + metrics.horizontal_edges();
    let index = flow.boxes.len();
    let run_start = flow.runs.len();
    let (paint_z, transformed_ancestor) = stacking_info(document, styles, node);
    let positioned = !matches!(scheme(style), Scheme::Flow);
    let stacking_context = creates_stacking_context(document, styles, node);
    let uniform = uniform_border(style);
    let border_width = uniform.map_or(0.0, |(width, _, _)| width);
    let border_color = uniform.map(|(_, color, _)| color);
    let border_style = uniform.map_or(BorderStyle::None, |(_, _, kind)| kind);
    let sides = border_sides(style);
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
    let border_left = side_slot(3);
    let border_right = side_slot(1);
    let border_top_side = side_slot(0);
    let border_bottom = side_slot(2);
    flow.boxes.push(BlockBox {
        node: Some(node),
        x,
        y: border_top,
        width,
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
        positioned,
        stacking_context,
        svg_range: (0, 0),
        containing_block: ContainingBlock::Flow,
        overflow_clip: None,
        border_left,
        border_right,
        border_top: border_top_side,
        border_bottom,
        background_image: None,
        background_image2: None,
        content_image: None,
    });

    let collapse_first = !independent
        && metrics.border_top == 0.0
        && metrics.padding_top == 0.0
        && !float::establishes(style)
        && !has_leading_inline_content(document, styles, node);
    let content_height = height
        .map(|outer| (outer - metrics.vertical_edges()).max(0.0))
        .or(replaced_height)
        .or(ratio_height)
        .or_else(|| used_height_in(style, parent.height, Some(flow.viewport)))
        .map(|resolved| clamp_height(style, parent.height, parent.width, resolved));
    // A positioned box becomes the containing block of its absolute
    // descendants. Its height is known when the box has one, otherwise it is
    // not yet, so a `bottom` offset against it counts as `auto`.
    let contained = style.is_some_and(|computed| {
        let display = computed.get(PropertyId::Display).trim();
        let inline = display.eq_ignore_ascii_case("inline")
            || display.eq_ignore_ascii_case("contents")
            || display.eq_ignore_ascii_case("none");
        !inline
            && computed
                .get(PropertyId::Contain)
                .split_whitespace()
                .any(|word| {
                    word.eq_ignore_ascii_case("layout")
                        || word.eq_ignore_ascii_case("paint")
                        || word.eq_ignore_ascii_case("strict")
                        || word.eq_ignore_ascii_case("content")
                })
    });
    let inside = if matches!(scheme(style), Scheme::Relative | Scheme::Absolute) || contained {
        Containing {
            x: x + metrics.border_left,
            y: border_top + metrics.border_top,
            width: (metrics.content_width + metrics.padding_left + metrics.padding_right).max(0.0),
            height: content_height
                .map(|value| value + metrics.padding_top + metrics.padding_bottom),
            owner: ContainingBlock::Box(index),
        }
    } else {
        containing
    };
    let content = ContentRect {
        x: x + metrics.border_left + metrics.padding_left,
        y: border_top + metrics.border_top + metrics.padding_top,
        width: metrics.content_width,
        height: content_height,
    };
    // A block whose inline content sits around lifted block children lays out
    // each anonymous inline segment in its place: before the first block,
    // between the blocks and after the last one.
    let block_children = inline_blocks::children(document, styles, node);
    // A block whose only block children are out of flow places those boxes
    // against the inline content it will lay out later. A scratch inline pass
    // records where each inline-level box would stand, before the children
    // pass places the absolute boxes in document order.
    let only_absolute = !block_children.is_empty()
        && block_children
            .iter()
            .all(|child| scheme(styles.get(*child)) == Scheme::Absolute);
    if only_absolute {
        let mut boxes = Vec::new();
        let mut runs = Vec::new();
        let mut rules = Vec::new();
        let mut urls = Vec::new();
        let mut svg = Vec::new();
        let mut scratch = Flow {
            boxes: &mut boxes,
            runs: &mut runs,
            rules: &mut rules,
            side_borders: false,
            defer_absolute: false,
            viewport: flow.viewport,
            fonts: flow.fonts,
            image_sizes: flow.image_sizes,
            image_urls: &mut urls,
            svg: &mut svg,
            clamp: ClampFlow::default(),
            static_positions: Vec::new(),
        };
        let inline_content = text::InlineContent {
            document,
            styles,
            node,
            x: content.x,
            y: content.y,
            width: content.width,
            fonts: flow.fonts,
            images: Some(flow.image_sizes),
        };
        text::layout_inline_in(
            inline_content,
            inside,
            &float::Floats::new(),
            &float::Floats::new(),
            None,
            &mut scratch,
        );
        flow.static_positions = scratch.static_positions.clone();
    }
    let segment_count =
        if is_svg || table::is_table(style) || multicol::handles_inline(document, node, styles) {
            1
        } else {
            text::inline_segment_count(document, styles, node, flow.fonts, Some(flow.image_sizes))
        };
    let direct_blocks = document
        .node(node)
        .map(|current| {
            current
                .children()
                .iter()
                .filter(|child| {
                    document
                        .node(**child)
                        .is_some_and(|inner| inner.as_element().is_some())
                        && is_block_child(document, **child, styles)
                })
                .count()
        })
        .unwrap_or(0);
    let general = !is_svg
        && !table::is_table(style)
        && !multicol::handles_inline(document, node, styles)
        && !block_children.is_empty()
        && direct_blocks != block_children.len()
        && segment_count == block_children.len() + 1;
    let before_only = !general
        && !is_svg
        && !table::is_table(style)
        && has_leading_inline_content(document, styles, node)
        && !crate::margin::has_trailing_inline_content(document, styles, node);
    let mut before_height = 0.0;
    let mut child_content = content;
    if before_only {
        let inline = text::InlineContent {
            document,
            styles,
            node,
            x: content.x,
            y: content.y,
            width: content.width,
            fonts: flow.fonts,
            images: Some(flow.image_sizes),
        };
        let before_start = flow.runs.len();
        before_height =
            text::layout_inline_in(inline, inside, &float::Floats::new(), outside, None, flow);
        mark_runs(flow.runs, before_start, index);
        child_content.y += before_height;
    }
    let middle_split = if general
        || before_only
        || is_svg
        || table::is_table(style)
        || multicol::handles_inline(document, node, styles)
    {
        None
    } else {
        inline_segment_split(document, styles, node)
    };
    let mut middle_inline_height = 0.0;
    let (children_height, floats) = if general {
        let empty_segments =
            text::inline_segments_empty(document, styles, node, flow.fonts, Some(flow.image_sizes));
        let mut top = content.y;
        let mut pending_margin = 0.0f32;
        let mut placed_floats = float::Floats::new();
        for segment in 0..=block_children.len() {
            let empty = empty_segments.get(segment).copied().unwrap_or(true);
            if empty {
                if segment == block_children.len() && pending_margin != 0.0 {
                    top += pending_margin;
                }
            } else {
                if pending_margin != 0.0 {
                    top += pending_margin;
                }
                pending_margin = 0.0;
                let inline_content = text::InlineContent {
                    document,
                    styles,
                    node,
                    x: content.x,
                    y: top,
                    width: content.width,
                    fonts: flow.fonts,
                    images: Some(flow.image_sizes),
                };
                let segment_start = flow.runs.len();
                let height = text::layout_inline_segment_in(
                    inline_content,
                    segment,
                    inside,
                    &placed_floats,
                    outside,
                    None,
                    flow,
                );
                mark_runs(flow.runs, segment_start, index);
                top += height;
            }
            if segment < block_children.len() {
                let child_content = ContentRect { y: top, ..content };
                let (block_height, block_pending, block_floats) = layout_children_range_floating(
                    document,
                    node,
                    styles,
                    child_content,
                    collapse_first && top == content.y && pending_margin == 0.0,
                    inside,
                    flow,
                    independent,
                    pending_margin,
                    Some((segment, segment + 1)),
                    outside,
                );
                top += block_height;
                pending_margin = block_pending;
                placed_floats = placed_floats.merged(&block_floats);
            }
        }
        (top - content.y, placed_floats)
    } else if is_svg {
        (0.0, float::Floats::new())
    } else if let Some(split) = middle_split {
        let block_count = inline_blocks::children(document, styles, node).len();
        let (before_height_blocks, _, before_floats) = layout_children_range_floating(
            document,
            node,
            styles,
            child_content,
            collapse_first && !before_only,
            inside,
            flow,
            independent,
            0.0,
            Some((0, split)),
            outside,
        );
        let inline_content = text::InlineContent {
            document,
            styles,
            node,
            x: content.x,
            y: content.y + before_height + before_height_blocks,
            width: content.width,
            fonts: flow.fonts,
            images: Some(flow.image_sizes),
        };
        let middle_start = flow.runs.len();
        middle_inline_height =
            text::layout_inline_in(inline_content, inside, &before_floats, outside, None, flow);
        mark_runs(flow.runs, middle_start, index);
        let after_content = ContentRect {
            y: child_content.y + before_height_blocks + middle_inline_height,
            ..child_content
        };
        let (after_height, _, after_floats) = if split < block_count {
            layout_children_range_floating(
                document,
                node,
                styles,
                after_content,
                false,
                inside,
                flow,
                independent,
                0.0,
                Some((split, block_count)),
                outside,
            )
        } else {
            (0.0, 0.0, before_floats)
        };
        (
            before_height_blocks + middle_inline_height + after_height,
            after_floats,
        )
    } else {
        layout_children_floating(
            document,
            node,
            styles,
            child_content,
            collapse_first && !before_only,
            inside,
            flow,
            independent,
            outside,
        )
    };
    finish_block(
        document,
        node,
        styles,
        parent,
        border_top,
        x,
        width,
        index,
        run_start,
        style,
        &metrics,
        is_image,
        is_svg,
        ratio_height,
        content,
        general,
        before_only,
        middle_split.is_some(),
        before_height,
        middle_inline_height,
        children_height,
        floats,
        outside,
        inside,
        flow,
    )
}
