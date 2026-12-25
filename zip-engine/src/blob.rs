//! The documents behind `blob:` URLs.
//!
//! A page script makes a blob URL with `URL.createObjectURL`, and the realm
//! keeps the blob. This store is the engine side of the same idea: a host
//! registers the bytes under the URL the script gave, and a later navigation or
//! frame load to that URL reads them here. The store holds text documents only,
//! because the engine parses a document and does not paint an image yet.
//!
//! A store is bounded. The oldest document leaves first, so a page that makes
//! thousands of object URLs keeps a fixed amount of memory.

use crate::error::EngineError;
use std::collections::{HashMap, VecDeque};
use std::fmt;
use std::sync::{Arc, Mutex};
use zip_net::Url;

/// The number of documents one store keeps.
const BLOB_LIMIT: usize = 64;

/// One document held by a [`BlobStore`].
#[derive(Clone, Debug)]
pub struct BlobDocument {
    media_type: Arc<str>,
    bytes: Arc<[u8]>,
}

impl BlobDocument {
    /// Returns the media type the host gave, as it wrote it.
    #[must_use]
    pub fn media_type(&self) -> &str {
        &self.media_type
    }

    /// Returns the bytes of the document.
    #[must_use]
    pub fn bytes(&self) -> &[u8] {
        &self.bytes
    }
}

/// The documents behind the `blob:` URLs of one page.
///
/// A clone shares the same documents, so a frame or a window made from a page
/// still resolves the object URLs of that page. Cloning is cheap.
#[derive(Clone, Default)]
pub struct BlobStore {
    inner: Arc<Mutex<Inner>>,
}

/// The documents and the order they arrived in.
#[derive(Default)]
struct Inner {
    documents: HashMap<String, BlobDocument>,
    order: VecDeque<String>,
}

impl fmt::Debug for BlobStore {
    fn fmt(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        formatter
            .debug_struct("BlobStore")
            .field("len", &self.len())
            .finish()
    }
}

impl BlobStore {
    /// Creates an empty store.
    #[must_use]
    pub fn new() -> Self {
        Self::default()
    }

    /// Stores the bytes of one document under `url`, and replaces an earlier
    /// document of that URL.
    ///
    /// The URL must be a `blob:` URL, and the document must be `text/html`,
    /// because a navigation parses an HTML document from it.
    ///
    /// # Errors
    ///
    /// Returns [`EngineError::InvalidUrl`] when the URL does not parse or has
    /// another scheme, and [`EngineError::UnsupportedUrl`] for another media
    /// type.
    pub fn insert(&self, url: &str, media_type: &str, bytes: Vec<u8>) -> Result<(), EngineError> {
        let parsed = Url::parse(url).map_err(|_| EngineError::InvalidUrl {
            url: url.to_owned(),
        })?;
        if parsed.scheme() != "blob" {
            return Err(EngineError::InvalidUrl {
                url: url.to_owned(),
            });
        }
        if !is_html_media_type(media_type) {
            return Err(EngineError::UnsupportedUrl {
                url: url.to_owned(),
            });
        }
        let Ok(mut inner) = self.inner.lock() else {
            return Ok(());
        };
        let key = parsed.as_str().to_owned();
        inner.documents.insert(
            key.clone(),
            BlobDocument {
                media_type: Arc::from(media_type),
                bytes: Arc::from(bytes),
            },
        );
        inner.order.retain(|existing| *existing != key);
        inner.order.push_back(key);
        while inner.order.len() > BLOB_LIMIT {
            if let Some(oldest) = inner.order.pop_front() {
                inner.documents.remove(&oldest);
            }
        }
        Ok(())
    }

    /// Returns the document behind `url`, when the store holds one.
    #[must_use]
    pub fn get(&self, url: &str) -> Option<BlobDocument> {
        let inner = self.inner.lock().ok()?;
        inner.documents.get(url).cloned()
    }

    /// Removes the document behind `url`, as `URL.revokeObjectURL` does.
    ///
    /// Returns whether the store held that URL.
    pub fn remove(&self, url: &str) -> bool {
        let Ok(mut inner) = self.inner.lock() else {
            return false;
        };
        inner.order.retain(|existing| existing != url);
        inner.documents.remove(url).is_some()
    }

    /// Returns the number of documents the store holds.
    #[must_use]
    pub fn len(&self) -> usize {
        self.inner
            .lock()
            .map(|inner| inner.documents.len())
            .unwrap_or(0)
    }

    /// Returns `true` when the store holds no document.
    #[must_use]
    pub fn is_empty(&self) -> bool {
        self.len() == 0
    }
}

/// Reports whether a media type names an HTML document to parse.
///
/// The comparison ignores case and parameters, so `Text/HTML;charset=utf-8`
/// counts. XHTML is not HTML here: the engine has no XML document entry point
/// in a navigation yet.
pub(crate) fn is_html_media_type(media_type: &str) -> bool {
    media_type
        .split(';')
        .next()
        .is_some_and(|name| name.trim().eq_ignore_ascii_case("text/html"))
}
