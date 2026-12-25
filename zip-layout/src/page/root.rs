//! The root `html` box and the document lookups of the page layout.

use crate::*;
use std::collections::HashMap;
use zip_base::ViewportSize;
use zip_dom::{Document, NodeId};
use zip_style::{ComputedStyle, PropertyId};

/// The decoded size of one image resource, in image pixels.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct ImageSize {
    /// Width of the image in pixels.
    pub width: u32,
    /// Height of the image in pixels.
    pub height: u32,
    /// Whether the intrinsic width is absent (an SVG without a pixel width).
    pub width_auto: bool,
    /// Whether the intrinsic height is absent (an SVG without a pixel height).
    pub height_auto: bool,
    /// Intrinsic width-to-height ratio, when the image has one.
    pub ratio: Option<f32>,
}

/// Builds the box of the root `html` element.
///
/// The user agent gives the root no margin, so it starts at the viewport
/// origin. Its `height: auto` covers the body box, and its `width: auto` the
/// viewport.
pub(super) fn html_box(
    node: zip_dom::NodeId,
    style: Option<&ComputedStyle<'_>>,
    viewport: ViewportSize,
    body: BlockBox,
    image_sizes: &HashMap<String, ImageSize>,
    image_urls: &mut Vec<String>,
) -> BlockBox {
    let viewport_width = viewport.width() as f32;
    let viewport_height = viewport.height() as f32;
    let width = length_px_in(style, PropertyId::Width, viewport_width, Some(viewport))
        .unwrap_or(viewport_width);
    let height = used_height_in(style, Some(viewport_height), Some(viewport))
        .unwrap_or((body.y + body.height).max(0.0));
    let uniform = uniform_border(style);
    let (border_width, border_color) =
        uniform.map_or((0.0, None), |(width, color, _)| (width, Some(color)));
    let frame = [0.0, 0.0, width, height];
    let box_radius = radius(style, width, height);
    let shape = corner_shape(style);
    let background_image = background_layer(
        style,
        crate::image::BackgroundLayer {
            image: PropertyId::BackgroundImage,
            repeat: PropertyId::BackgroundRepeat,
            position: PropertyId::BackgroundPosition,
            size: PropertyId::BackgroundSize,
            clip: PropertyId::BackgroundClip,
            origin: PropertyId::BackgroundOrigin,
            attachment: Some(PropertyId::BackgroundAttachment),
            x: 0.0,
            y: 0.0,
            width,
            height,
            frame,
            radius: box_radius,
            corner_shape: shape,
        },
        image_sizes,
        image_urls,
    );
    let background_image2 = background_layer(
        style,
        crate::image::BackgroundLayer {
            image: PropertyId::BackgroundImage2,
            repeat: PropertyId::BackgroundRepeat2,
            position: PropertyId::BackgroundPosition2,
            size: PropertyId::BackgroundSize2,
            clip: PropertyId::BackgroundClip2,
            origin: PropertyId::BackgroundOrigin2,
            attachment: Some(PropertyId::BackgroundAttachment2),
            x: 0.0,
            y: 0.0,
            width,
            height,
            frame,
            radius: box_radius,
            corner_shape: shape,
        },
        image_sizes,
        image_urls,
    );
    BlockBox {
        node: Some(node),
        x: 0.0,
        y: 0.0,
        width,
        height,
        floating: false,
        background: background(style),
        border_width,
        border_color,
        border_style: border_kind(style),
        border_radius: box_radius,
        corner_shape: corner_shape(style),
        border_radii: border_radii(style, width, height),
        filter: filter_ops(style, PropertyId::Filter),
        backdrop_filter: filter_ops(style, PropertyId::BackdropFilter),
        blend_mode: blend_mode(style),
        opacity: opacity(style),
        transform_box: transform_box(style),
        mask_gradient: mask_gradient(style, width, height),
        mask_layer: None,
        mask_luminance: false,
        clip_path: clip_path(style, width, height),
        gradient: gradient(style, width, height),
        gradient2: gradient2(style, width, height),
        layer: layer(style, 0.0, 0.0, width, height),
        layer2: layer2(style, 0.0, 0.0, width, height),
        background_clip_text: background_clip_text(style),
        shadow: shadow::box_shadow(style),
        outline: shadow::outline(style),
        clip: None,
        clips: clips(style),
        clips_y: clips_y(style),
        transform: transform(
            style,
            Place {
                x: 0.0,
                y: 0.0,
                width,
                height,
                font: style.map_or(16.0, font_size_px),
                containing: Some([0.0, 0.0, viewport_width, viewport_height]),
            },
        ),
        z_index: z_index(style),
        transformed_ancestor: false,
        positioned: false,
        stacking_context: false,
        svg_range: (0, 0),
        containing_block: ContainingBlock::Flow,
        overflow_clip: None,
        border_left: None,
        border_right: None,
        border_top: None,
        border_bottom: None,
        background_image,
        background_image2,
        content_image: None,
    }
}

/// Returns the text of every `<style>` element, in document order.
pub(super) fn style_texts(document: &Document) -> Vec<String> {
    let mut texts = Vec::new();
    let mut pending = vec![document.root()];
    while let Some(node) = pending.pop() {
        let Some(current) = document.node(node) else {
            continue;
        };
        if current
            .as_element()
            .is_some_and(|element| element.qualified_name().eq_ignore_ascii_case("style"))
        {
            let mut text = String::new();
            for child in current.children() {
                if let Some(data) = document.node(*child).and_then(|node| node.data().as_text()) {
                    text.push_str(data);
                }
            }
            texts.push(text);
        }
        for child in current.children().iter().rev() {
            pending.push(*child);
        }
    }
    texts
}

/// Returns the first `body` element of a document, in tree order.
pub(super) fn find_body(document: &Document) -> Option<NodeId> {
    find_element(document, "body")
}

/// Returns the first element of a document with one qualified name, in tree
/// order.
pub(super) fn find_element(document: &Document, name: &str) -> Option<NodeId> {
    let mut pending = vec![document.root()];
    while let Some(node) = pending.pop() {
        let Some(current) = document.node(node) else {
            continue;
        };
        if current
            .as_element()
            .is_some_and(|element| element.qualified_name().eq_ignore_ascii_case(name))
        {
            return Some(node);
        }
        for child in current.children().iter().rev() {
            pending.push(*child);
        }
    }
    None
}

/// Restricts the descendants and the runs of the body to its overflow clip.
pub(super) fn restrict_body_clip(
    body_box: &BlockBox,
    children: &mut [BlockBox],
    runs: &mut [TextRun],
) {
    // A box whose `overflow` is not `visible` clips its content to its padding
    // box, so the descendants and the runs that lie inside it carry the clip.
    if body_box.clips || body_box.clips_y {
        let left = body_box
            .border_left
            .map_or(body_box.border_width, |(width, _)| width)
            .max(0.0);
        let right = body_box
            .border_right
            .map_or(body_box.border_width, |(width, _)| width)
            .max(0.0);
        let top = body_box
            .border_top
            .map_or(body_box.border_width, |(width, _)| width)
            .max(0.0);
        let bottom = body_box
            .border_bottom
            .map_or(body_box.border_width, |(width, _)| width)
            .max(0.0);
        let area = [
            if body_box.clips {
                body_box.x + left
            } else {
                -1.0e7
            },
            if body_box.clips_y {
                body_box.y + top
            } else {
                -1.0e7
            },
            if body_box.clips {
                body_box.x + body_box.width - right
            } else {
                1.0e7
            },
            if body_box.clips_y {
                body_box.y + body_box.height - bottom
            } else {
                1.0e7
            },
        ];
        crate::clip::restrict(area, None, children, runs);
    }
}
