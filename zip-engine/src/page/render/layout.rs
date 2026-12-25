//! Layout and image loading for one render.

use std::collections::HashMap;
use std::sync::Arc;

use super::resources::{
    collect_resources, content_hash, css_size, css_urls, font_faces, image_targets,
    resolve_resource,
};
use super::srcset::{apply_srcset, uses_srcset};
use super::types::{AnimatedSvg, ImageAnimation, RenderInputs, has_svg_animation};
use crate::page::Page;

impl Page {
    /// Returns the element under a viewport point in CSS pixels.
    pub(crate) fn hit_test_node(&self, x: f32, y: f32) -> Option<zip_dom::NodeId> {
        let (layout, ..) = self.layout_and_images();
        layout.hit_test(x, y)
    }

    /// Lays out the page and loads the fonts and images that painting reads.
    pub(super) fn layout_and_images(&self) -> RenderInputs {
        let mut fonts = self.fonts.borrow().clone();
        let mut images = HashMap::new();
        let mut animations: HashMap<String, ImageAnimation> = HashMap::new();
        let mut sizes = HashMap::new();
        let mut svg_sources: HashMap<String, Vec<u8>> = HashMap::new();
        let mut animated_svgs: HashMap<String, AnimatedSvg> = HashMap::new();
        let mut resolved = None;
        let mut densities: HashMap<String, f32> = HashMap::new();
        let mut layout = match self.document.as_ref() {
            Some(original) => {
                let external_svg = crate::svg_resources::has_external_svg_reference(original)
                    && self.resource_loader.is_some();
                let srcset = uses_srcset(original);
                let webvtt = self.webvtt_snapshot.borrow().clone();
                let has_cues = !webvtt.cues.is_empty();
                let document = if external_svg || srcset || has_cues {
                    let mut copy = original.clone();
                    if has_cues {
                        crate::webvtt_render::decorate(&mut copy, &webvtt);
                    }
                    if external_svg && let Some(loader) = self.resource_loader.as_ref() {
                        let load = |url: &str| (loader.0)(url);
                        crate::svg_resources::inline_external_svg_resources(&mut copy, &load);
                    }
                    if srcset {
                        apply_srcset(
                            &mut copy,
                            self.device_scale,
                            self.viewport.width(),
                            &mut densities,
                        );
                    }
                    &*resolved.insert(copy)
                } else {
                    original
                };
                if let Some(loader) = self.resource_loader.as_ref() {
                    let mut urls = Vec::new();
                    let mut styles = Vec::new();
                    collect_resources(document, document.root(), &mut urls, &mut styles);
                    for css in &styles {
                        for (family, url, weight, italic, oblique) in font_faces(css) {
                            let requested = resolve_resource(self.url.as_deref(), &url);
                            if let Some(bytes) = self.load_resource_cached(loader, &requested) {
                                fonts.add_face_styled(&family, &bytes, weight, italic, oblique);
                            }
                        }
                        urls.extend(css_urls(css));
                    }
                    for url in urls {
                        if images.contains_key(&url) {
                            continue;
                        }
                        let requested = resolve_resource(self.url.as_deref(), &url);
                        let Some(bytes) = self.load_resource_cached(loader, &requested) else {
                            continue;
                        };
                        let load = |resource: &str| {
                            self.load_resource_cached(
                                loader,
                                &resolve_resource(Some(&requested), resource),
                            )
                        };
                        let content = content_hash(&bytes);
                        let animation =
                            if bytes.starts_with(b"GIF87a") || bytes.starts_with(b"GIF89a") {
                                zip_paint::decode_gif_animation(&bytes)
                                    .map(|animation| ImageAnimation::Gif(Arc::new(animation)))
                            } else if bytes.starts_with(b"\x89PNG\r\n\x1a\n") {
                                zip_paint::decode_apng_animation(&bytes)
                                    .map(|animation| ImageAnimation::Png(Arc::new(animation)))
                            } else {
                                zip_paint::decode_avif_animation(&bytes)
                                    .map(|animation| ImageAnimation::Avif(Arc::new(animation)))
                            };
                        let svg_key = format!("s:{url}#{content:016x}");
                        let bitmap_key = format!("b:{url}#{content:016x}");
                        let cached_svg = self.image_cache.borrow().get(&svg_key);
                        let cached_bitmap = if cached_svg.is_none() {
                            self.image_cache.borrow().get(&bitmap_key)
                        } else {
                            None
                        };
                        if let Some(decoded) = cached_svg.as_ref().or(cached_bitmap.as_ref()) {
                            let is_svg = cached_svg.is_some();
                            let descriptor = if is_svg {
                                crate::svg_image::intrinsic_descriptor(&bytes, &url)
                            } else {
                                None
                            };
                            let (width_auto, height_auto, ratio) = descriptor.unwrap_or((
                                false,
                                false,
                                (decoded.width() > 0 && decoded.height() > 0)
                                    .then(|| decoded.width() as f32 / decoded.height() as f32),
                            ));
                            let density = densities.get(&url).copied().unwrap_or(1.0);
                            sizes.insert(
                                url.clone(),
                                zip_layout::ImageSize {
                                    width: css_size(decoded.width(), density),
                                    height: css_size(decoded.height(), density),
                                    width_auto,
                                    height_auto,
                                    ratio,
                                },
                            );
                            if is_svg {
                                svg_sources.insert(url.clone(), bytes);
                            }
                            if let Some(animation) = animation {
                                animations.insert(url.clone(), animation);
                            }
                            images.insert(url, Arc::clone(decoded));
                            continue;
                        }
                        let mut decoded = match &animation {
                            Some(animation) => animation.frame_at(0),
                            None => zip_paint::decode_image(&bytes),
                        };
                        let is_svg =
                            decoded.is_none() && crate::svg_image::looks_like_svg_bytes(&bytes);
                        if is_svg {
                            decoded = crate::svg_image::decode_svg_image(
                                &bytes, &url, &load, None, None, None,
                            );
                        }
                        let Some(decoded) = decoded else {
                            continue;
                        };
                        let descriptor = if is_svg {
                            crate::svg_image::intrinsic_descriptor(&bytes, &url)
                        } else {
                            None
                        };
                        let (width_auto, height_auto, ratio) = descriptor.unwrap_or((
                            false,
                            false,
                            (decoded.width() > 0 && decoded.height() > 0)
                                .then(|| decoded.width() as f32 / decoded.height() as f32),
                        ));
                        let density = densities.get(&url).copied().unwrap_or(1.0);
                        sizes.insert(
                            url.clone(),
                            zip_layout::ImageSize {
                                width: css_size(decoded.width(), density),
                                height: css_size(decoded.height(), density),
                                width_auto,
                                height_auto,
                                ratio,
                            },
                        );
                        let shared = Arc::new(decoded);
                        let key = if is_svg {
                            svg_sources.insert(url.clone(), bytes);
                            svg_key
                        } else {
                            bitmap_key
                        };
                        self.image_cache
                            .borrow_mut()
                            .insert(key, Arc::clone(&shared));
                        if let Some(animation) = animation {
                            animations.insert(url.clone(), animation);
                        }
                        images.insert(url, shared);
                    }
                }
                zip_layout::layout_page_with_animations(
                    document,
                    self.viewport,
                    &fonts,
                    &sizes,
                    &self.svg_animations.borrow(),
                )
            }
            None => zip_layout::Layout::default(),
        };
        // Bitmaps stay decoded at their native size: the painter samples them
        // into the device-pixel rectangle, so one copy serves every render and
        // every scale. SVG shapes have no native pixels, so each is rasterized
        // at the size it paints at in device pixels.
        let scale = self.device_scale;
        if !svg_sources.is_empty()
            && let Some(loader) = self.resource_loader.as_ref()
        {
            for target in image_targets(&mut layout, scale) {
                let loaded;
                let requested = resolve_resource(self.url.as_deref(), &target.url);
                let bytes = if let Some(bytes) = svg_sources.get(&target.url) {
                    bytes.as_slice()
                } else {
                    let Some(bytes) = self.load_resource_cached(loader, &requested) else {
                        if let Some(original) = images.get(&target.url).cloned() {
                            images.insert(target.lookup.clone(), original);
                        }
                        continue;
                    };
                    loaded = bytes;
                    loaded.as_slice()
                };
                let preserve_key = target.preserve.as_deref().unwrap_or("");
                let key = format!(
                    "s:{}#{:016x}@{}x{}@{preserve_key}",
                    target.url,
                    content_hash(bytes),
                    target.width,
                    target.height
                );
                if let Some(cached) = self.image_cache.borrow().get(&key) {
                    images.insert(target.lookup.clone(), cached);
                    continue;
                }
                let load = |resource: &str| {
                    self.load_resource_cached(loader, &resolve_resource(Some(&requested), resource))
                };
                if !svg_sources.contains_key(&target.url)
                    && !crate::svg_image::looks_like_svg_bytes(bytes)
                {
                    if let Some(original) = images.get(&target.url).cloned() {
                        images.insert(target.lookup.clone(), original);
                    }
                    continue;
                }
                if has_svg_animation(bytes) {
                    animated_svgs.insert(
                        target.lookup.clone(),
                        AnimatedSvg {
                            bytes: bytes.to_vec(),
                            url: target.url.clone(),
                            requested: requested.clone(),
                            width: target.width,
                            height: target.height,
                            preserve: target.preserve.clone(),
                        },
                    );
                }
                if let Some(image) = crate::svg_image::decode_svg_image(
                    bytes,
                    &target.url,
                    &load,
                    Some((target.width, target.height)),
                    target.preserve.as_deref(),
                    None,
                ) {
                    let shared = Arc::new(image);
                    self.image_cache
                        .borrow_mut()
                        .insert(key, Arc::clone(&shared));
                    images.insert(target.lookup, shared);
                } else if let Some(original) = images.get(&target.url).cloned() {
                    images.insert(target.lookup.clone(), original);
                }
            }
        }
        (layout, fonts, images, animations, animated_svgs)
    }
}
