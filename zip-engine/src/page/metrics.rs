//! Timing and memory counters of a page.
//!
//! The counters are wall-clock microseconds and byte totals of the last load
//! and render of one page. Every phase that did not run keeps zero. The values
//! are exact snapshots, not samples: the timing comes from [`Instant`] around
//! the phase and the byte totals come from the caches the page already keeps.

use super::Page;
use std::time::Duration;

/// Timing and memory counters of the last load and render of a page.
///
/// All durations are wall-clock microseconds. A phase that did not run keeps
/// zero. [`style_layout_us`](Self::style_layout_us) covers loading and
/// decoding the resources the page names, parsing the style sheets, resolving
/// the computed styles and laying out the page, because `zip-layout` exposes
/// style and layout as one call. Raster and composite times are zero until
/// those phases exist as separate steps.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub struct PageMetrics {
    /// Wall time from navigation start to the document reaching `complete`.
    pub navigation_us: u64,
    /// Time spent parsing the document.
    pub parse_us: u64,
    /// Time spent loading resources, computing style and laying out the page.
    pub style_layout_us: u64,
    /// Time spent painting the last render.
    pub paint_us: u64,
    /// Decoded image pixels held by the image cache shared by the engine.
    pub decoded_images_bytes: u64,
    /// Resource bytes the page keeps in its own cache between renders.
    pub cached_resources_bytes: u64,
}

impl Page {
    /// Returns the timing and memory counters of the page.
    ///
    /// The memory fields are read live from the caches, so they show the state
    /// at the call. The image cache is shared by every page of one engine, so
    /// its byte total is engine-wide; the cached resource bytes are per page.
    #[must_use]
    pub fn metrics(&self) -> PageMetrics {
        let mut metrics = *self.metrics.borrow();
        metrics.decoded_images_bytes = self.image_cache.borrow().bytes() as u64;
        metrics.cached_resources_bytes = self
            .resource_bytes
            .borrow()
            .values()
            .filter_map(Option::as_ref)
            .map(|bytes| bytes.len() as u64)
            .sum();
        metrics
    }
}

/// Converts one duration to whole microseconds, saturating at the maximum.
pub(crate) fn elapsed_us(duration: Duration) -> u64 {
    u64::try_from(duration.as_micros()).unwrap_or(u64::MAX)
}
