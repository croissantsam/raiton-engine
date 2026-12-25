//! Emission of the boxes that stand inside a line: controls and inline blocks.

use super::super::control::Control;
use super::super::inline_box::InlineBox;
use super::super::lines;
use super::super::style::Indent;
use super::frame::{Frame, Sink};
use super::runs::meet_clip;
use crate::font::FontSet;
use crate::{Containing, ContainingBlock, ContentRect, TextRun};
use zip_dom::Document;
use zip_style::{ComputedStyles, PropertyId};

/// Emits one `textarea` control in its line box.
#[allow(clippy::too_many_arguments)]
pub(super) fn emit_control<'f>(
    control: &Control,
    left: f32,
    top: f32,
    frame: &Frame,
    document: &Document,
    styles: &ComputedStyles<'_>,
    fonts: &FontSet,
    sink: &mut Sink<'_, 'f>,
) {
    // A control is a box of its own inside the line. Its border
    // box paints first, then its text is laid out inside its
    // content box, with its own width, alignment and direction.
    let outer_width = control.outer_width();
    let outer_height = control.outer_height();
    if let Some(paint) = control.paint.filter(|_| control.style.visible) {
        let mut paint_frame = paint;
        // The box already includes its borders. The fragment painter grows
        // the rectangle it gets by the border widths, so hand it the content
        // rectangle and let it grow back to the border box.
        paint_frame.padding = [0.0; 4];
        let [border_top, border_right, border_bottom, border_left] = paint_frame.border_widths;
        let border_left = border_left.max(0.0);
        let border_right = border_right.max(0.0);
        let border_top = border_top.max(0.0);
        let border_bottom = border_bottom.max(0.0);
        sink.runs().push(TextRun {
            node: zip_dom::NodeId::from_raw(control.node.get()),
            x: left + border_left,
            y: top + border_top,
            width: (outer_width - border_left - border_right).max(0.0),
            height: (outer_height - border_top - border_bottom).max(0.0),
            glyph: None,
            color: [0, 0, 0, 0],
            decoration: None,
            clip: frame.clip,
            paint: Some(paint_frame),
            z_index: frame.z_index,
            owner: None,
        });
    }
    let (across, down) = control.inner_origin();
    let inner_width = control.width.max(0.0);
    let inner = lines::build_hanging_last(
        &control.tokens(fonts),
        inner_width,
        Indent::none(),
        0.0,
        fonts,
    );
    let clip = if control.clips() {
        let border = control.border();
        Some(meet_clip(
            frame.clip,
            [
                left + border[3],
                top + border[0],
                left + outer_width - border[1],
                top + outer_height - border[2],
            ],
        ))
    } else {
        frame.clip
    };
    let inner_frame = Frame {
        x: left + across,
        y: top + down,
        width: inner_width,
        align: control.align,
        last_align: control.align,
        rtl: control.rtl,
        plaintext: false,
        base_kind: control.style.bidi,
        base_rtl: control.style.rtl,
        line_height: control.style.line_height,
        trim_start: false,
        trim_end: false,
        containing: frame.containing,
        z_index: frame.z_index,
        clip,
        obstacles: Vec::new(),
        vertical: None,
    };
    super::emit(&inner, &inner_frame, document, styles, fonts, sink);
}

/// Emits one inline-block box in its line box.
#[allow(clippy::too_many_arguments)]
pub(super) fn emit_inline_box<'f>(
    inside: &InlineBox,
    left: f32,
    top: f32,
    vertical_offset: f32,
    frame: &Frame,
    document: &Document,
    styles: &ComputedStyles<'_>,
    fonts: &FontSet,
    sink: &mut Sink<'_, 'f>,
) {
    // An inline-block box paints its own border and background,
    // then its content is laid out inside its content box, at its
    // own width, alignment and direction.
    let outer_width = inside.box_width(fonts);
    let outer_height = inside.box_height(fonts);
    let style = styles.get(inside.node());
    let (dx, dy) = if crate::scheme(style) == crate::Scheme::Relative {
        crate::flow::relative_shift(style, frame.width, None)
    } else {
        (0.0, 0.0)
    };
    let box_left = left + inside.margin_left() + dx;
    let box_top = top + vertical_offset + inside.margin_top() + dy;
    // A background image, a gradient or a mask layer of an inline-block is a
    // full box layer the inline fragment painter cannot draw, so the box is
    // emitted as a block box. Its border, background color and outline paint
    // there, and the inner content follows it.
    let mut painted_as_box = false;
    if inside.image().is_none()
        && let Sink::Flow(flow) = sink
    {
        let frame_rect = [
            box_left,
            box_top,
            box_left + outer_width,
            box_top + outer_height,
        ];
        let radius = crate::radius(style, outer_width, outer_height);
        let shape = crate::corner_shape(style);
        let background_image = crate::image::background_layer(
            style,
            crate::image::BackgroundLayer {
                image: PropertyId::BackgroundImage,
                repeat: PropertyId::BackgroundRepeat,
                position: PropertyId::BackgroundPosition,
                size: PropertyId::BackgroundSize,
                clip: PropertyId::BackgroundClip,
                origin: PropertyId::BackgroundOrigin,
                attachment: Some(PropertyId::BackgroundAttachment),
                x: box_left,
                y: box_top,
                width: outer_width,
                height: outer_height,
                frame: frame_rect,
                radius,
                corner_shape: shape,
            },
            flow.image_sizes,
            flow.image_urls,
        );
        let background_image2 = crate::image::background_layer(
            style,
            crate::image::BackgroundLayer {
                image: PropertyId::BackgroundImage2,
                repeat: PropertyId::BackgroundRepeat2,
                position: PropertyId::BackgroundPosition2,
                size: PropertyId::BackgroundSize2,
                clip: PropertyId::BackgroundClip2,
                origin: PropertyId::BackgroundOrigin2,
                attachment: Some(PropertyId::BackgroundAttachment2),
                x: box_left,
                y: box_top,
                width: outer_width,
                height: outer_height,
                frame: frame_rect,
                radius,
                corner_shape: shape,
            },
            flow.image_sizes,
            flow.image_urls,
        );
        let mask_layer = crate::image::background_layer(
            style,
            crate::image::BackgroundLayer {
                image: PropertyId::MaskImage,
                repeat: PropertyId::MaskRepeat,
                position: PropertyId::MaskPosition,
                size: PropertyId::MaskSize,
                clip: PropertyId::MaskClip,
                origin: PropertyId::MaskOrigin,
                attachment: None,
                x: box_left,
                y: box_top,
                width: outer_width,
                height: outer_height,
                frame: frame_rect,
                radius,
                corner_shape: shape,
            },
            flow.image_sizes,
            flow.image_urls,
        );
        let gradient = crate::gradient(style, outer_width, outer_height);
        let gradient2 = crate::gradient2(style, outer_width, outer_height);
        if background_image.is_some()
            || background_image2.is_some()
            || mask_layer.is_some()
            || gradient.is_some()
            || gradient2.is_some()
            || radius > 0.0
            || inside.has_absolute_blocks(styles)
        {
            painted_as_box = true;
            let paint = inside.paint;
            let background = paint
                .and_then(|paint| paint.background)
                .filter(|color| color[3] > 0);
            let uniform = crate::style::uniform_border(style);
            let border_width = uniform.map_or(0.0, |(width, _, _)| width);
            let border_color = uniform.map(|(_, color, _)| color);
            let border_style = uniform.map_or(crate::BorderStyle::None, |(_, _, kind)| kind);
            let sides = crate::style::border_sides(style);
            let side_slot = |index: usize| {
                if uniform.is_some() {
                    return None;
                }
                let side = sides[index];
                (side.width > 0.0)
                    .then(|| side.color.map(|color| (side.width, color)))
                    .flatten()
            };
            let transform = crate::transform(
                style,
                crate::Place {
                    x: box_left,
                    y: box_top,
                    width: outer_width,
                    height: outer_height,
                    font: style.map_or(16.0, crate::font_size_px),
                    containing: frame.containing.height.map(|height| {
                        [
                            frame.containing.x,
                            frame.containing.y,
                            frame.containing.width,
                            height,
                        ]
                    }),
                },
            );
            flow.boxes.push(crate::BlockBox {
                node: Some(inside.node()),
                x: box_left,
                y: box_top,
                width: outer_width,
                height: outer_height,
                floating: false,
                background,
                border_width,
                border_color,
                border_style,
                border_radius: radius,
                corner_shape: shape,
                border_radii: crate::style::border_radii(style, outer_width, outer_height),
                filter: crate::style::filter_ops(style, PropertyId::Filter),
                backdrop_filter: crate::style::filter_ops(style, PropertyId::BackdropFilter),
                blend_mode: crate::style::blend_mode(style),
                opacity: crate::style::opacity(style),
                transform_box: crate::style::transform_box(style),
                mask_gradient: crate::style::mask_gradient(style, outer_width, outer_height),
                mask_layer,
                mask_luminance: crate::style::mask_luminance(style),
                clip_path: crate::clip::clip_path(style, outer_width, outer_height),
                gradient,
                gradient2,
                layer: crate::layer(style, box_left, box_top, outer_width, outer_height),
                layer2: crate::layer2(style, box_left, box_top, outer_width, outer_height),
                background_clip_text: crate::style::background_clip_text(style),
                shadow: crate::shadow::box_shadow(style),
                outline: crate::shadow::outline(style),
                clip: frame.clip,
                clips: inside.clips(),
                clips_y: crate::clips_y(style),
                transform,
                z_index: frame.z_index,
                transformed_ancestor: false,
                positioned: inside.positioned(),
                stacking_context: false,
                svg_range: (0, 0),
                containing_block: ContainingBlock::Flow,
                overflow_clip: None,
                border_left: side_slot(3),
                border_right: side_slot(1),
                border_top: side_slot(0),
                border_bottom: side_slot(2),
                background_image,
                background_image2,
                content_image: None,
            });
        }
    }
    if let Some(paint) = inside.paint
        && inside.image().is_none()
        && !painted_as_box
    {
        let mut paint_frame = paint;
        paint_frame.padding = [0.0; 4];
        paint_frame.owner = inside.node().get();
        // The box already includes its borders. The fragment painter grows
        // the rectangle it gets by the border widths, so hand it the content
        // rectangle and let it grow back to the border box.
        let [border_top, border_right, border_bottom, border_left] = paint_frame.border_widths;
        let border_left = border_left.max(0.0);
        let border_right = border_right.max(0.0);
        let border_top = border_top.max(0.0);
        let border_bottom = border_bottom.max(0.0);
        sink.runs().push(TextRun {
            node: Some(inside.node()),
            x: box_left + border_left,
            y: box_top + border_top,
            width: (outer_width - border_left - border_right).max(0.0),
            height: (outer_height - border_top - border_bottom).max(0.0),
            glyph: None,
            color: [0, 0, 0, 0],
            decoration: None,
            clip: frame.clip,
            paint: Some(paint_frame),
            z_index: frame.z_index,
            owner: None,
        });
    }
    let (across, down) = inside.inner_origin();
    let inner_width = inside.width(fonts).max(0.0);
    let border = inside.border();
    let declared_height = inside.declared_height();
    if let Some((url, intrinsic, _)) = inside.image() {
        if let Sink::Flow(flow) = sink {
            let style = styles.get(inside.node());
            let content = [
                box_left + across,
                box_top + down,
                inner_width,
                declared_height.unwrap_or(0.0),
            ];
            let layer = crate::image::content_layer(
                style,
                crate::image::ContentImage {
                    content,
                    intrinsic: *intrinsic,
                    url: url.clone(),
                    frame: [
                        box_left,
                        box_top,
                        box_left + outer_width,
                        box_top + outer_height,
                    ],
                    radius: 0.0,
                    corner_shape: crate::CornerShape::Round,
                },
                flow.image_urls,
            );
            let paint = inside.paint;
            let background = paint
                .and_then(|paint| paint.background)
                .filter(|color| color[3] > 0);
            let border_width = paint.map_or(0.0, |paint| paint.border_widths[0]);
            let border_color = paint.and_then(|paint| paint.border_colors[0]);
            let border_style =
                paint.map_or(crate::BorderStyle::None, |paint| paint.border_styles[0]);
            let transform = crate::transform(
                style,
                crate::Place {
                    x: box_left,
                    y: box_top,
                    width: outer_width,
                    height: outer_height,
                    font: style.map_or(16.0, crate::font_size_px),
                    containing: frame.containing.height.map(|height| {
                        [
                            frame.containing.x,
                            frame.containing.y,
                            frame.containing.width,
                            height,
                        ]
                    }),
                },
            );
            flow.boxes.push(crate::BlockBox {
                node: Some(inside.node()),
                x: box_left,
                y: box_top,
                width: outer_width,
                height: outer_height,
                floating: false,
                background,
                border_width,
                border_color,
                border_style,
                border_radius: crate::radius(style, outer_width, outer_height),
                corner_shape: crate::corner_shape(style),
                border_radii: crate::style::border_radii(style, outer_width, outer_height),
                filter: crate::style::filter_ops(style, zip_style::PropertyId::Filter),
                backdrop_filter: crate::style::filter_ops(
                    style,
                    zip_style::PropertyId::BackdropFilter,
                ),
                blend_mode: crate::style::blend_mode(style),
                opacity: crate::style::opacity(style),
                transform_box: crate::style::transform_box(style),
                mask_gradient: crate::style::mask_gradient(style, outer_width, outer_height),
                mask_layer: None,
                mask_luminance: false,
                clip_path: crate::clip::clip_path(style, outer_width, outer_height),
                gradient: crate::gradient(style, outer_width, outer_height),
                gradient2: crate::gradient2(style, outer_width, outer_height),
                layer: crate::layer(style, box_left, box_top, outer_width, outer_height),
                layer2: crate::layer2(style, box_left, box_top, outer_width, outer_height),
                background_clip_text: crate::style::background_clip_text(style),
                shadow: crate::shadow::box_shadow(style),
                outline: crate::shadow::outline(style),
                clip: frame.clip,
                clips: false,
                clips_y: false,
                transform,
                z_index: frame.z_index,
                transformed_ancestor: false,
                positioned: inside.positioned(),
                stacking_context: false,
                svg_range: (0, 0),
                containing_block: ContainingBlock::Flow,
                overflow_clip: None,
                border_left: None,
                border_right: None,
                border_top: None,
                border_bottom: None,
                background_image: None,
                background_image2: None,
                content_image: layer,
            });
        }
        return;
    }
    // A positioned inline-block is the containing block of its
    // positioned descendants; a static one leaves them to the
    // containing block of the block it stands in.
    let inner_containing = if inside.positioned() {
        Containing {
            x: box_left + border[3],
            y: box_top + border[0],
            width: (outer_width - border[1] - border[3]).max(0.0),
            // A declared height gives the padding box a definite height, so a
            // child with both `top` and `bottom` resolves against it.
            height: declared_height.map(|_| (outer_height - border[0] - border[2]).max(0.0)),
            owner: ContainingBlock::Flow,
        }
    } else {
        frame.containing
    };
    // The block children of the element take its content box, at
    // the width of the inline box, and give the box its height.
    let mut blocks_height = 0.0;
    if inside.has_blocks()
        && let Sink::Flow(flow) = sink
    {
        let content = ContentRect {
            x: box_left + across,
            y: box_top + down,
            width: inner_width,
            height: declared_height,
        };
        blocks_height = crate::layout_children(
            document,
            inside.node(),
            styles,
            content,
            false,
            inner_containing,
            flow,
        );
    }
    let inner = inside.lines(fonts);
    let clip = if inside.clips() {
        Some(meet_clip(
            frame.clip,
            [
                box_left + border[3],
                box_top + border[0],
                box_left + outer_width - border[1],
                box_top + outer_height - border[2],
            ],
        ))
    } else {
        frame.clip
    };
    let inner_frame = Frame {
        x: box_left + across,
        y: box_top + down + blocks_height,
        width: inner_width,
        align: inside.align,
        last_align: inside.align,
        rtl: inside.rtl,
        plaintext: false,
        base_kind: inside.style.bidi,
        base_rtl: inside.style.rtl,
        line_height: inside.style.line_height,
        trim_start: false,
        trim_end: false,
        containing: inner_containing,
        z_index: frame.z_index,
        clip,
        obstacles: Vec::new(),
        vertical: None,
    };
    super::emit(&inner, &inner_frame, document, styles, fonts, sink);
}
