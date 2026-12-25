//! Document loading for a frame, from the schemes that need no socket.
//!
//! A frame asks its host for the text of its `src` through the frame loader of
//! `zip-js`. [`FrameDocuments`] is the engine half of that call for the
//! addresses the engine can answer on its own: `about:blank`, `data:` and the
//! `blob:` URLs a host registered on the page. It answers `None` for a network
//! URL, because a load over a socket must not block the thread that runs page
//! scripts; the host answers those through its own asynchronous path.
//!
//! A clone shares the blob documents of the page, so a host moves one into the
//! loader closure and keeps the page.

use crate::blob::BlobStore;
use crate::url::prepare_navigation;

/// The frame documents of one page.
#[derive(Clone, Debug)]
pub struct FrameDocuments {
    blobs: BlobStore,
}

impl FrameDocuments {
    /// Creates the loader view of a page's blob documents.
    pub(crate) fn new(blobs: BlobStore) -> Self {
        Self { blobs }
    }

    /// Returns the text of a frame document, or `None` when the host must load
    /// it itself.
    ///
    /// `about:blank` gives an empty document, a `data:text/html` or `blob:`
    /// URL gives its decoded text, and a network URL gives `None`. An address
    /// the engine cannot parse also gives `None`, so a frame with a broken
    /// `src` stays empty instead of failing the page.
    #[must_use]
    pub fn load(&self, url: &str) -> Option<String> {
        let target = prepare_navigation(url, &self.blobs).ok()?;
        if target.network {
            return None;
        }
        Some(target.html.unwrap_or_default())
    }
}
