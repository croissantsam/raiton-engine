//! Render cache and animated resource types.

use std::collections::HashMap;
use std::sync::Arc;

use zip_base::ViewportSize;
use zip_layout::{FontSet, Layout};
use zip_paint::{ApngAnimation, AvifAnimation, GifAnimation, RgbaImage};

/// One animated image of a page, selected by the paint time.
#[derive(Clone)]
pub(super) enum ImageAnimation {
    Gif(Arc<GifAnimation>),
    Avif(Arc<AvifAnimation>),
    Png(Arc<ApngAnimation>),
}

impl ImageAnimation {
    /// Returns the frame shown at one page time.
    pub(super) fn frame_at(&self, milliseconds: u64) -> Option<RgbaImage> {
        match self {
            Self::Gif(animation) => animation.frame_at(milliseconds),
            Self::Avif(animation) => animation.frame_at(milliseconds),
            Self::Png(animation) => animation.frame_at(milliseconds),
        }
    }
}

/// One SVG image resource that carries SMIL animations.
///
/// The image is re-decoded at the page time of each render, so a `<set>` or
/// `<animate>` inside the SVG advances with the page clock.
#[derive(Clone)]
pub(super) struct AnimatedSvg {
    pub(super) bytes: Vec<u8>,
    pub(super) url: String,
    pub(super) requested: String,
    pub(super) width: u32,
    pub(super) height: u32,
    pub(super) preserve: Option<String>,
}

/// Returns true when SVG bytes hold at least one SMIL animation element.
pub(super) fn has_svg_animation(bytes: &[u8]) -> bool {
    let text = String::from_utf8_lossy(bytes);
    text.contains("<set") || text.contains("<animate")
}

/// The layout, fonts, still images and animations of one render.
pub(super) type RenderInputs = (
    Layout,
    FontSet,
    HashMap<String, Arc<RgbaImage>>,
    HashMap<String, ImageAnimation>,
    HashMap<String, AnimatedSvg>,
);

/// The layout and decoded resources of the last render of a page.
pub(crate) struct RenderCache {
    pub(crate) fingerprint: u64,
    pub(crate) viewport: ViewportSize,
    pub(crate) device_scale: f32,
    pub(crate) fonts_revision: u64,
    pub(crate) layout: Layout,
    pub(crate) fonts: FontSet,
    pub(crate) images: HashMap<String, Arc<RgbaImage>>,
    pub(super) animations: HashMap<String, ImageAnimation>,
    pub(super) animated_svgs: HashMap<String, AnimatedSvg>,
}

/// The largest canvas height, in device pixels, that [`Page::render_full`]
/// allocates.
///
/// The cap bounds memory: a 900 pixel wide page at this height takes about
/// 59 MiB at scale 1. A page taller than this scrolls only up to the cap.
pub(crate) const MAX_FULL_HEIGHT: u32 = 16_384;
