//! Page render entry points and the render cache lookup.

use std::sync::Arc;
use std::time::Instant;

use zip_base::ViewportSize;
use zip_paint::RgbaImage;

use super::fingerprint::document_fingerprint;
use super::resources::{resolve_resource, scaled_dim};
use super::types::{MAX_FULL_HEIGHT, RenderCache, RenderInputs};
use crate::page::{Page, elapsed_us};

impl Page {
    /// Renders the page into a new image at the current viewport size.
    ///
    /// The image comes from `zip-paint`: it paints the white canvas, the
    /// background of the root element or of the body, which CSS propagates, and
    /// the background and border frame of each box. The document stays private;
    /// only pixels leave. Returns `None` when the viewport has a zero side or
    /// the buffer does not fit.
    #[must_use]
    pub fn render(&self) -> Option<RgbaImage> {
        self.render_at(0)
    }

    /// Renders the page at one page time, in milliseconds.
    ///
    /// The image of an animated GIF is the frame shown at that time; a still
    /// image ignores the time. [`Page::render`] is `render_at(0)`. The time is
    /// page time, not wall-clock time: the host chooses it.
    #[must_use]
    pub fn render_at(&self, milliseconds: u64) -> Option<RgbaImage> {
        let (mut layout, fonts, mut images, animations, animated_svgs) = self.render_inputs();
        for (url, animation) in &animations {
            if let Some(frame) = animation.frame_at(milliseconds) {
                images.insert(url.clone(), Arc::new(frame));
            }
        }
        // An animated SVG image follows the page clock. Re-decode each one at
        // this time; the still image in the cache stays the base frame.
        if let Some(loader) = self.resource_loader.as_ref() {
            for (lookup, svg) in &animated_svgs {
                let load = |resource: &str| {
                    self.load_resource_cached(
                        loader,
                        &resolve_resource(Some(&svg.requested), resource),
                    )
                };
                if let Some(image) = crate::svg_image::decode_svg_image(
                    &svg.bytes,
                    &svg.url,
                    &load,
                    Some((svg.width, svg.height)),
                    svg.preserve.as_deref(),
                    Some(milliseconds as f64 / 1000.0),
                ) {
                    images.insert(lookup.clone(), Arc::new(image));
                }
            }
        }
        let scale = self.device_scale;
        layout.scale(scale);
        let size = ViewportSize::new(
            scaled_dim(self.viewport.width(), scale),
            scaled_dim(self.viewport.height(), scale),
        );
        let started = Instant::now();
        let painted = zip_paint::paint_recorded(&layout, size, &fonts, &images);
        self.metrics.borrow_mut().paint_us = elapsed_us(started.elapsed());
        painted
    }

    /// Renders the whole page, not only the viewport.
    ///
    /// The image is as wide as the viewport and as tall as the page content,
    /// at least the viewport height and at most [`MAX_FULL_HEIGHT`] pixels. A
    /// host shows a window on this image and scrolls it. Returns `None` when
    /// the viewport has a zero side or the buffer does not fit.
    #[must_use]
    pub fn render_full(&self) -> Option<RgbaImage> {
        let (mut layout, fonts, images, _animations, _animated_svgs) = self.render_inputs();
        let scale = self.device_scale;
        let height =
            scaled_dim(layout.content_height(self.viewport.height()), scale).min(MAX_FULL_HEIGHT);
        layout.scale(scale);
        let size = ViewportSize::new(scaled_dim(self.viewport.width(), scale), height);
        let started = Instant::now();
        let painted = zip_paint::paint_recorded(&layout, size, &fonts, &images);
        self.metrics.borrow_mut().paint_us = elapsed_us(started.elapsed());
        painted
    }

    /// Returns the layout, fonts and images of the page, from the render cache
    /// when the document, viewport, device scale and fonts did not change.
    fn render_inputs(&self) -> RenderInputs {
        let fingerprint = self
            .document
            .as_ref()
            .map(document_fingerprint)
            .unwrap_or(0)
            ^ self
                .svg_animations_revision
                .wrapping_mul(0x9e37_79b9_7f4a_7c15)
            ^ self.webvtt_revision.wrapping_mul(0x517c_c1b7_2722_0a95);
        if let Some(cached) = self.render_cache.borrow().as_ref()
            && cached.fingerprint == fingerprint
            && cached.viewport == self.viewport
            && cached.device_scale == self.device_scale
            && cached.fonts_revision == self.fonts_revision
        {
            return (
                cached.layout.clone(),
                cached.fonts.clone(),
                cached.images.clone(),
                cached.animations.clone(),
                cached.animated_svgs.clone(),
            );
        }
        let started = Instant::now();
        let (layout, fonts, images, animations, animated_svgs) = self.layout_and_images();
        self.metrics.borrow_mut().style_layout_us = elapsed_us(started.elapsed());
        *self.render_cache.borrow_mut() = Some(RenderCache {
            fingerprint,
            viewport: self.viewport,
            device_scale: self.device_scale,
            fonts_revision: self.fonts_revision,
            layout: layout.clone(),
            fonts: fonts.clone(),
            images: images.clone(),
            animations: animations.clone(),
            animated_svgs: animated_svgs.clone(),
        });
        (layout, fonts, images, animations, animated_svgs)
    }
}
