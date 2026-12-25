//! Painting of layout boxes into pixels.
//!
//! The painter reads a [`Layout`] from `zip-layout` and writes an image. It
//! needs no document, no cascade and no page: a box carries its geometry, its
//! background, its border, its corner radius and its gradient. That keeps the
//! paint step testable on its own.
//!
//! Composite steps that paint styles, images and a real font, and the display
//! list that orders them, arrive with later milestones. This slice paints the
//! background, the background gradient, the border and the text of each box,
//! with the corner radius of the box clipping the three box layers. The text is
//! Ahem, the test font of WPT, whose glyphs are filled squares.
//!
//! What layout fills decides what a box paints: a zero radius is square, no
//! gradient keeps the color, and a border style of `none` paints nothing. A
//! border style the painter does not draw yet, such as `double` or `inset`,
//! paints solid.

#![forbid(unsafe_code)]

mod asset;
mod border;
mod box_layers;
mod canvas;
mod clip;
mod clip_text;
mod corner;
mod decode;
mod decor;
mod filter;
mod font;
mod gap;
mod gradient;
mod image;
mod outline;
mod playback;
mod record;
mod rect;
mod shadow;
mod svg;
mod text;
mod tile;
mod transform;

pub use decode::{
    ApngAnimation, AvifAnimation, GifAnimation, decode_apng_animation, decode_avif_animation,
    decode_gif_animation, decode_image,
};
pub use image::RgbaImage;
pub use playback::paint_display_list;
pub use record::record;

use canvas::paint_with_assets;
use std::collections::HashMap;
use std::sync::Arc;
use zip_base::ViewportSize;
use zip_layout::{FontSet, Layout};

/// Paints one laid-out page into a new canvas.
///
/// The canvas is white, then takes the background of the root box over the
/// whole canvas, or the body background when the root box has none, which is
/// what CSS propagates. Each box then paints its background color, its
/// gradient, linear or radial, and its border frame, in that order, in
/// `border_width` pixels, and a translucent color blends over what is below
/// it.
///
/// A corner radius clips the background, the gradient and the border of its
/// box. A `dashed` or a `dotted` border paints its pattern along each side; a
/// solid one fills its four bands. The text runs of the page paint last, after
/// every box: Ahem, the test font, draws each glyph as a filled square. Images
/// are not painted. Returns `None` when the viewport has a zero side or the
/// buffer does not fit in memory.
#[must_use]
pub fn paint(layout: &Layout, viewport: ViewportSize, fonts: &FontSet) -> Option<RgbaImage> {
    let images = HashMap::new();
    paint_recorded(layout, viewport, fonts, &images)
}

/// Paints the shapes of one SVG document onto a transparent canvas.
///
/// Unlike [`paint`], the canvas starts transparent, so an SVG image used as a
/// resource keeps its empty background and blends over what is behind it.
#[must_use]
pub fn paint_svg_image(layout: &Layout, viewport: ViewportSize) -> Option<RgbaImage> {
    let mut image = RgbaImage::new(viewport.width(), viewport.height())?;
    let images = HashMap::new();
    let assets = asset::Assets {
        urls: layout.image_urls(),
        images: &images,
    };
    svg::paint(
        &mut image,
        layout.svg_shapes(),
        &FontSet::default(),
        &assets,
    );
    Some(image)
}

/// Paints one laid-out page with its decoded image resources.
///
/// `images` maps each URL that the layout names to its decoded RGBA canvas.
/// A URL that is absent paints nothing, which is what a failed image load
/// does. The page goes through [`paint_recorded`].
#[must_use]
pub fn paint_with_images(
    layout: &Layout,
    viewport: ViewportSize,
    fonts: &FontSet,
    images: &HashMap<String, Arc<RgbaImage>>,
) -> Option<RgbaImage> {
    paint_recorded(layout, viewport, fonts, images)
}

/// Paints one laid-out page through the display list and its CPU executor.
///
/// This path records the page into a [`zip_gfx::DisplayList`] and plays it
/// back with the CPU routines. A page with a feature that the command list
/// cannot express yet (a transform, a filter, a `backdrop-filter`, a
/// `clip-path`, an inherited overflow or corner clip, a mask, a blend mode,
/// group opacity below one or any SVG shape) keeps the direct painter as its
/// fallback, so no page loses pixels while the command set grows.
#[must_use]
pub fn paint_recorded(
    layout: &Layout,
    viewport: ViewportSize,
    fonts: &FontSet,
    images: &HashMap<String, Arc<RgbaImage>>,
) -> Option<RgbaImage> {
    if let Some(list) = record(layout, viewport, images) {
        return paint_display_list(&list, viewport, fonts, images);
    }
    paint_with_assets(
        layout,
        viewport,
        fonts,
        &asset::Assets {
            urls: layout.image_urls(),
            images,
        },
    )
}
