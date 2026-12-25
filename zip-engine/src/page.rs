//! Page state exposed by the embedding API.

mod construct;
mod image_cache;
mod input;
mod loaders;
mod metrics;
mod realm;
mod render;

pub(crate) use image_cache::ImageCache;
pub use loaders::FontKind;
pub use metrics::PageMetrics;
pub(crate) use metrics::elapsed_us;

use crate::blob::BlobStore;
use crate::error::EngineError;
use crate::frame::FrameDocuments;
use crate::history::{HistoryEntry, SessionHistory};
use crate::ids::{ContextId, PageId};
use crate::navigation::{LoadedDocument, ResourceCache};
use crate::window_host::{
    AppBadge, AppBadgeHost, ColorPickerHost, FormSubmission, VirtualKeyboardHost, WindowBridge,
    WindowManagerHost, WindowRequest, WindowSlot,
};
use std::cell::RefCell;
use std::collections::HashMap;
use std::fmt;
use std::rc::Rc;
use std::sync::Arc;
use zip_base::ViewportSize;
use zip_dom::{Document, NodeId};
use zip_js::{CookieBridge, Network, SharedFrameLoader, SharedScriptLoader};
use zip_layout::FontSet;

/// Lifecycle state of the document in a page.
#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord, Hash)]
pub enum DocumentLifecycle {
    /// No document is loaded.
    Empty,
    /// A document is loading.
    Loading,
    /// The document is parsed but subresources may still be loading.
    Interactive,
    /// The document and its subresources are complete.
    Complete,
}

impl fmt::Display for DocumentLifecycle {
    fn fmt(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        let name = match self {
            Self::Empty => "empty",
            Self::Loading => "loading",
            Self::Interactive => "interactive",
            Self::Complete => "complete",
        };
        formatter.write_str(name)
    }
}

/// One reload that a worker thread is fetching.
pub(crate) struct PendingReload {
    pub(crate) receiver: std::sync::mpsc::Receiver<Result<LoadedDocument, EngineError>>,
    pub(crate) url: String,
}

/// A host closure that resolves a resource URL to its bytes.
#[allow(clippy::type_complexity)]
pub(crate) struct ResourceLoader(Box<dyn Fn(&str) -> Option<Vec<u8>> + Send + Sync + 'static>);

impl fmt::Debug for ResourceLoader {
    fn fmt(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        formatter.write_str("ResourceLoader")
    }
}

/// A web page owned by the engine.
///
/// A page is not a DOM document, but it owns one after a navigation commits.
/// The document is an internal implementation detail; embedders can read safe
/// summary information such as the title through this type.
pub struct Page {
    pub(crate) id: PageId,
    pub(crate) context_id: ContextId,
    pub(crate) viewport: ViewportSize,
    pub(crate) url: Option<Arc<str>>,
    pub(crate) lifecycle: DocumentLifecycle,
    pub(crate) document: Option<Document>,
    /// The live realm of the loaded document, when it has scripts.
    pub(crate) realm: Option<zip_js::PersistentRealm>,
    pub(crate) title: Option<String>,
    pub(crate) history: SessionHistory,
    pub(crate) opener: Option<PageId>,
    pub(crate) window_name: Option<String>,
    pub(crate) parent_frame: Option<PageId>,
    pub(crate) frames: Vec<PageId>,
    pub(crate) pending_popstate: Option<HistoryEntry>,
    /// A cross-document address that the live realm committed and the engine
    /// must load on its next turn.
    pub(crate) pending_navigation: Option<String>,
    /// The element under the last pointer press, when a button is down.
    pub(crate) pressed_node: Option<NodeId>,
    pub(crate) navigation_error: Option<String>,
    pub(crate) document_resources: Option<ResourceCache>,
    pub(crate) reload_receiver: Option<PendingReload>,
    pub(crate) blobs: BlobStore,
    pub(crate) window_host: Option<Arc<WindowBridge>>,
    pub(crate) color_picker: ColorPickerHost,
    pub(crate) virtual_keyboard: VirtualKeyboardHost,
    pub(crate) app_badge: AppBadgeHost,
    pub(crate) window_manager: WindowManagerHost,
    pub(crate) window_requests: Vec<WindowRequest>,
    pub(crate) form_submissions: Vec<FormSubmission>,
    pub(crate) windows: Vec<WindowSlot>,
    pub(crate) next_window_id: u64,
    fonts: RefCell<FontSet>,
    pub(crate) image_cache: Rc<RefCell<image_cache::ImageCache>>,
    pub(crate) resource_bytes: RefCell<HashMap<String, Option<Vec<u8>>>>,
    pub(crate) render_cache: RefCell<Option<render::RenderCache>>,
    pub(crate) svg_animations: RefCell<zip_layout::SvgAnimations>,
    pub(crate) svg_animations_revision: u64,
    pub(crate) webvtt_snapshot: RefCell<zip_js::WebVttSnapshot>,
    pub(crate) webvtt_revision: u64,
    pub(crate) fonts_revision: u64,
    pub(crate) device_scale: f32,
    resource_loader: Option<ResourceLoader>,
    frame_loader: Option<SharedFrameLoader>,
    script_loader: Option<SharedScriptLoader>,
    worker_script_loader: Option<SharedScriptLoader>,
    pub(crate) network: Option<std::sync::Arc<dyn Network>>,
    pub(crate) cross_origin_isolated: bool,
    cookie_bridge: Option<Arc<dyn CookieBridge>>,
    pub(crate) metrics: RefCell<PageMetrics>,
    pub(crate) navigation_started: Option<std::time::Instant>,
}

impl fmt::Debug for Page {
    fn fmt(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        formatter
            .debug_struct("Page")
            .field("id", &self.id)
            .field("title", &self.title)
            .finish_non_exhaustive()
    }
}

impl Page {
    /// Returns the page that opened this page with [`Engine::open_window`].
    ///
    /// [`Engine::open_window`]: crate::Engine::open_window
    #[must_use]
    pub fn opener(&self) -> Option<PageId> {
        self.opener
    }

    /// Returns the target name this page was opened with.
    ///
    /// A reserved name such as `_blank` gives `None`, because it never names a
    /// window that a later `window.open` can reuse.
    #[must_use]
    pub fn window_name(&self) -> Option<&str> {
        self.window_name.as_deref()
    }

    /// Returns the frames the engine created under this page.
    ///
    /// Each identifier is a page of its own, made by
    /// [`Engine::open_frame`](crate::Engine::open_frame) in the context of
    /// this page.
    #[must_use]
    pub fn frame_ids(&self) -> &[PageId] {
        &self.frames
    }

    /// Returns the number of child browsing contexts of the page.
    ///
    /// This is the engine side of `window.length`. The engine frame list wins
    /// while it holds a frame; before the frame builder registers one, the
    /// count falls back to the `iframe` and `frame` elements of the document.
    #[must_use]
    pub fn frame_count(&self) -> usize {
        if !self.frames.is_empty() {
            return self.frames.len();
        }
        self.document_frame_count()
    }

    /// Registers the document behind a `blob:` URL.
    ///
    /// A page script makes the URL with `URL.createObjectURL`, and the host
    /// hands the same URL and the bytes of the blob to this call. A later
    /// navigation or frame load to that URL parses the document here, so a
    /// `blob:` page works without a socket. The store keeps at most 64
    /// documents and drops the oldest first.
    ///
    /// # Errors
    ///
    /// Returns [`EngineError::InvalidUrl`] when the URL is not a `blob:` URL,
    /// and [`EngineError::UnsupportedUrl`] for a media type other than
    /// `text/html`.
    pub fn register_blob_document(
        &self,
        url: &str,
        media_type: &str,
        bytes: Vec<u8>,
    ) -> Result<(), EngineError> {
        self.blobs.insert(url, media_type, bytes)
    }

    /// Removes the document behind a `blob:` URL, as `revokeObjectURL` does.
    ///
    /// Returns whether the page held that URL.
    pub fn revoke_blob_document(&self, url: &str) -> bool {
        self.blobs.remove(url)
    }

    /// Returns the documents behind the `blob:` URLs of the page.
    #[must_use]
    pub fn blob_store(&self) -> &BlobStore {
        &self.blobs
    }

    /// Returns the loader for the frame documents that need no socket.
    ///
    /// Hand it to [`Page::set_frame_loader`] through a clone: the closure may
    /// not borrow the page that owns it.
    #[must_use]
    pub fn frame_documents(&self) -> FrameDocuments {
        FrameDocuments::new(self.blobs.clone())
    }
    /// Adds the entry of a committed navigation and drops the forward entries.
    pub(crate) fn commit_navigation(&mut self, url: Arc<str>) {
        self.history.push(url);
    }

    /// Returns the page identifier.
    pub fn id(&self) -> PageId {
        self.id
    }

    /// Returns the context that owns the page.
    pub fn context_id(&self) -> ContextId {
        self.context_id
    }

    /// Returns the current viewport.
    pub fn viewport(&self) -> ViewportSize {
        self.viewport
    }

    /// Returns the device pixel ratio used for painting.
    #[must_use]
    pub fn device_scale(&self) -> f32 {
        self.device_scale
    }

    /// Sets the device pixel ratio used for painting, such as 2.0 on a Retina
    /// screen.
    ///
    /// The viewport stays in CSS pixels; each render then produces an image
    /// whose width and height are the viewport multiplied by the ratio, and
    /// text, borders and shadows paint at that resolution. Returns false when
    /// the ratio is not finite or outside 0.5 to 4.0, which leaves the page
    /// unchanged.
    /// Sets whether the document is cross-origin isolated.
    pub fn set_cross_origin_isolated(&mut self, value: bool) {
        self.cross_origin_isolated = value;
    }

    /// Sets the device scale factor of the page and returns whether it changed.
    pub fn set_device_scale(&mut self, scale: f32) -> bool {
        if !scale.is_finite() || !(0.5..=4.0).contains(&scale) {
            return false;
        }
        self.device_scale = scale;
        true
    }

    /// Returns the committed URL, or `None` before the first commit.
    pub fn url(&self) -> Option<&str> {
        self.url.as_deref()
    }

    /// Returns the current document lifecycle.
    pub fn lifecycle(&self) -> DocumentLifecycle {
        self.lifecycle
    }

    /// Returns `true` after a document has been attached to the page.
    pub fn has_document(&self) -> bool {
        self.document.is_some()
    }

    /// Returns the number of `iframe` and `frame` elements in the document.
    ///
    /// This is the fallback of [`Page::frame_count`]. It counts the frame
    /// elements of the page document, not the frames of a child document.
    #[must_use]
    fn document_frame_count(&self) -> usize {
        self.document
            .as_ref()
            .map_or(0, |document| count_frames(document, document.root()))
    }

    /// Returns the reason of the last failed network navigation, if any.
    #[must_use]
    pub fn navigation_error(&self) -> Option<&str> {
        self.navigation_error.as_deref()
    }

    /// Returns the document title, when the document has one.
    pub fn title(&self) -> Option<&str> {
        self.title.as_deref()
    }

    /// Returns the app badge that the page scripts set, when the page has
    /// one. The Swift shell shows it on the Dock tile.
    #[must_use]
    pub fn app_badge(&self) -> AppBadge {
        self.app_badge.get()
    }

    /// Returns the window bounds that the page scripts asked for, when a
    /// host reported any. The Swift shell applies them to its window.
    #[must_use]
    pub fn window_geometry(&self) -> Option<zip_js::WindowGeometry> {
        self.window_manager.window(self.id)
    }

    /// Stores the real bounds of the page window, as the host reported them.
    pub fn set_window_geometry(&self, geometry: zip_js::WindowGeometry) {
        self.window_manager.set_window(self.id, geometry);
    }

    /// Stores the screen list of the host for this page and the engine.
    pub fn set_screens(&self, screens: Vec<zip_js::WindowScreen>) {
        self.window_manager.set_screens(screens);
    }
}

/// Counts the frame elements under `node` in `document`.
fn count_frames(document: &Document, node: NodeId) -> usize {
    let Some(current) = document.node(node) else {
        return 0;
    };
    let own = usize::from(document.element_name(node).is_some_and(|name| {
        name.eq_ignore_ascii_case("iframe") || name.eq_ignore_ascii_case("frame")
    }));
    own + current
        .children()
        .iter()
        .map(|child| count_frames(document, *child))
        .sum::<usize>()
}
