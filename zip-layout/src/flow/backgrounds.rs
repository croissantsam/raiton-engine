//! Background layers and content images of one block box.

use std::collections::HashMap;

use crate::{
    ContentRect, ImageLayer, ImageSize, background_layer, content_layer, corner_shape,
    image_source, radius,
};
use zip_dom::{Document, NodeId};
use zip_style::{ComputedStyle, PropertyId};

/// The geometry of one block box for its background and content layers.
pub(super) struct Geometry {
    pub(super) x: f32,
    pub(super) border_top: f32,
    pub(super) width: f32,
    pub(super) height: f32,
    pub(super) content: ContentRect,
    pub(super) content_width: f32,
    pub(super) content_height: f32,
}

/// The layers of one block box.
pub(super) struct Layers {
    pub(super) radius: f32,
    pub(super) shape: crate::CornerShape,
    pub(super) background_image: Option<ImageLayer>,
    pub(super) background_image2: Option<ImageLayer>,
    pub(super) content_image: Option<ImageLayer>,
    pub(super) mask_layer: Option<ImageLayer>,
    pub(super) mask_luminance: bool,
}

/// Builds the background layers, corner radius, corner shape and content image
/// of one block box.
pub(super) fn block_layers(
    document: &Document,
    node: NodeId,
    style: Option<&ComputedStyle<'_>>,
    is_image: bool,
    image_sizes: &HashMap<String, ImageSize>,
    image_urls: &mut Vec<String>,
    geometry: Geometry,
) -> Layers {
    let Geometry {
        x,
        border_top,
        width,
        height,
        content,
        content_width,
        content_height,
    } = geometry;
    let block_radius = radius(style, width, height);
    let block_shape = corner_shape(style);
    let frame = [x, border_top, x + width, border_top + height];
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
            x,
            y: border_top,
            width,
            height,
            frame,
            radius: block_radius,
            corner_shape: block_shape,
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
            x,
            y: border_top,
            width,
            height,
            frame,
            radius: block_radius,
            corner_shape: block_shape,
        },
        image_sizes,
        image_urls,
    );
    let mask_layer = background_layer(
        style,
        crate::image::BackgroundLayer {
            image: PropertyId::MaskImage,
            repeat: PropertyId::MaskRepeat,
            position: PropertyId::MaskPosition,
            size: PropertyId::MaskSize,
            clip: PropertyId::MaskClip,
            origin: PropertyId::MaskOrigin,
            attachment: None,
            x,
            y: border_top,
            width,
            height,
            frame,
            radius: block_radius,
            corner_shape: block_shape,
        },
        image_sizes,
        image_urls,
    );
    let mask_luminance = crate::style::mask_luminance(style);
    let content_image = if is_image {
        image_source(document, node).and_then(|url| {
            let intrinsic = image_sizes.get(&url)?;
            content_layer(
                style,
                crate::image::ContentImage {
                    content: [content.x, content.y, content_width, content_height],
                    intrinsic: (intrinsic.width, intrinsic.height),
                    url,
                    frame,
                    radius: block_radius,
                    corner_shape: block_shape,
                },
                image_urls,
            )
        })
    } else {
        None
    };
    Layers {
        radius: block_radius,
        shape: block_shape,
        background_image,
        background_image2,
        content_image,
        mask_layer,
        mask_luminance,
    }
}
