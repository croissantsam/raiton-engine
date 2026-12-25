//! A bounded cache of decoded images shared by the pages of an engine.
//!
//! Decoding a PNG or JPEG and rasterizing an SVG cost much more than painting
//! the decoded pixels. The cache keeps the result between renders and across
//! tabs so a page that paints again at the same size does not decode its images
//! again. Entries are shared with the painter through an `Arc`, so the cache
//! adds no copy of the pixels.
//!
//! The total size is bounded: when an insert would pass the limit, the oldest
//! entries leave first. Keys include a hash of the image bytes, so a new
//! navigation or another page with different bytes for the same URL does not
//! reuse a stale image.

use std::collections::{HashMap, VecDeque};
use std::sync::Arc;
use zip_paint::RgbaImage;

/// Largest number of decoded bytes the shared cache keeps.
const MAX_BYTES: usize = 16 * 1024 * 1024;

/// Decoded images, keyed by URL, content hash and, for SVG, render size.
#[derive(Default)]
pub(crate) struct ImageCache {
    entries: HashMap<String, Arc<RgbaImage>>,
    order: VecDeque<String>,
    bytes: usize,
}

impl ImageCache {
    /// Returns the number of decoded pixel bytes the cache holds.
    pub(crate) fn bytes(&self) -> usize {
        self.bytes
    }

    /// Returns the cached image for `key`, or `None`.
    pub(crate) fn get(&self, key: &str) -> Option<Arc<RgbaImage>> {
        self.entries.get(key).cloned()
    }

    /// Stores one image under `key`, dropping the oldest entries when the limit
    /// is reached. An image larger than the whole limit is not stored.
    pub(crate) fn insert(&mut self, key: String, image: Arc<RgbaImage>) {
        let size = image.pixels().len();
        if size > MAX_BYTES {
            return;
        }
        if let Some(previous) = self.entries.remove(&key) {
            self.bytes = self.bytes.saturating_sub(previous.pixels().len());
            if let Some(position) = self.order.iter().position(|entry| entry == &key) {
                self.order.remove(position);
            }
        }
        while self.bytes.saturating_add(size) > MAX_BYTES {
            let Some(oldest) = self.order.pop_front() else {
                break;
            };
            if let Some(removed) = self.entries.remove(&oldest) {
                self.bytes = self.bytes.saturating_sub(removed.pixels().len());
            }
        }
        self.bytes = self.bytes.saturating_add(size);
        self.order.push_back(key.clone());
        self.entries.insert(key, image);
    }
}
