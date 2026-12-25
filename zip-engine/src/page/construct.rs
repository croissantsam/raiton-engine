//! Constructors of a page from markup or a document.

use super::{DocumentLifecycle, Page, PageMetrics};
use crate::blob::BlobStore;
use crate::error::EngineError;
use crate::history::SessionHistory;
use crate::ids::{ContextId, PageId};
use crate::window_host::{AppBadgeHost, ColorPickerHost, VirtualKeyboardHost, WindowManagerHost};
use std::cell::RefCell;
use std::num::NonZeroU64;
use std::rc::Rc;
use std::sync::Arc;
use zip_base::ViewportSize;
use zip_dom::Document;
use zip_layout::FontSet;

impl Page {
    pub(crate) fn new(id: PageId, context_id: ContextId, viewport: ViewportSize) -> Self {
        Self {
            id,
            context_id,
            viewport,
            url: None,
            lifecycle: DocumentLifecycle::Empty,
            document: None,
            realm: None,
            title: None,
            history: SessionHistory::new(),
            opener: None,
            window_name: None,
            parent_frame: None,
            frames: Vec::new(),
            pending_popstate: None,
            pending_navigation: None,
            pressed_node: None,
            navigation_error: None,
            document_resources: None,
            reload_receiver: None,
            blobs: BlobStore::new(),
            window_host: None,
            color_picker: ColorPickerHost::new(),
            virtual_keyboard: VirtualKeyboardHost::new(),
            app_badge: AppBadgeHost::new(),
            window_manager: WindowManagerHost::default(),
            window_requests: Vec::new(),
            form_submissions: Vec::new(),
            windows: Vec::new(),
            next_window_id: 1,
            fonts: RefCell::new(FontSet::new()),
            image_cache: Rc::new(RefCell::new(Default::default())),
            resource_bytes: RefCell::new(std::collections::HashMap::new()),
            render_cache: RefCell::new(None),
            svg_animations: RefCell::new(zip_layout::SvgAnimations::default()),
            svg_animations_revision: 0,
            webvtt_snapshot: RefCell::new(zip_js::WebVttSnapshot::default()),
            webvtt_revision: 0,
            fonts_revision: 0,
            device_scale: 1.0,
            resource_loader: None,
            frame_loader: None,
            script_loader: None,
            worker_script_loader: None,
            network: None,
            cross_origin_isolated: false,
            cookie_bridge: None,
            metrics: RefCell::new(PageMetrics::default()),
            navigation_started: None,
        }
    }

    /// Creates a page with a parsed HTML document but without an engine.
    ///
    /// This constructor lets a host drive one page directly. The page gets the
    /// fixed diagnostic identifiers one and no URL; [`Engine`](crate::Engine)
    /// normally creates pages and assigns their identifiers.
    pub fn from_html(html: &str, viewport: ViewportSize) -> Self {
        let html = html.strip_prefix('\u{feff}').unwrap_or(html);
        let document = zip_dom::parse_document(html);
        let title = document.title();
        Self {
            id: PageId::from_non_zero(NonZeroU64::MIN),
            context_id: ContextId::from_non_zero(NonZeroU64::MIN),
            viewport,
            url: None,
            lifecycle: DocumentLifecycle::Complete,
            document: Some(document),
            realm: None,
            title,
            history: SessionHistory::with_entry(Arc::from("")),
            opener: None,
            window_name: None,
            parent_frame: None,
            frames: Vec::new(),
            pending_popstate: None,
            pending_navigation: None,
            pressed_node: None,
            navigation_error: None,
            document_resources: None,
            reload_receiver: None,
            blobs: BlobStore::new(),
            window_host: None,
            color_picker: ColorPickerHost::new(),
            virtual_keyboard: VirtualKeyboardHost::new(),
            app_badge: AppBadgeHost::new(),
            window_manager: WindowManagerHost::default(),
            window_requests: Vec::new(),
            form_submissions: Vec::new(),
            windows: Vec::new(),
            next_window_id: 1,
            fonts: RefCell::new(FontSet::new()),
            image_cache: Rc::new(RefCell::new(Default::default())),
            resource_bytes: RefCell::new(std::collections::HashMap::new()),
            render_cache: RefCell::new(None),
            svg_animations: RefCell::new(zip_layout::SvgAnimations::default()),
            svg_animations_revision: 0,
            webvtt_snapshot: RefCell::new(zip_js::WebVttSnapshot::default()),
            webvtt_revision: 0,
            fonts_revision: 0,
            device_scale: 1.0,
            resource_loader: None,
            frame_loader: None,
            script_loader: None,
            worker_script_loader: None,
            network: None,
            cross_origin_isolated: false,
            cookie_bridge: None,
            metrics: RefCell::new(PageMetrics::default()),
            navigation_started: None,
        }
    }

    /// Creates a page with a parsed HTML document at a known URL.
    ///
    /// The URL becomes the address of the page and the first session-history
    /// entry, so a later `pushState` or `replaceState` resolves a relative
    /// reference against it. The URL must be absolute; a relative or invalid
    /// reference returns [`EngineError::InvalidUrl`].
    pub fn from_html_at_url(
        html: &str,
        viewport: ViewportSize,
        url: &str,
    ) -> Result<Self, EngineError> {
        let parsed = zip_net::Url::parse(url).map_err(|_| EngineError::InvalidUrl {
            url: url.to_owned(),
        })?;
        let mut page = Self::from_html(html, viewport);
        let address: Arc<str> = Arc::from(parsed.as_str());
        page.history = SessionHistory::with_entry(address.clone());
        page.url = Some(address);
        Ok(page)
    }

    /// Creates a page with a parsed XML document, such as an SVG image.
    ///
    /// Returns `None` when the source is not well-formed XML. The page has the
    /// same fixed diagnostic identifiers as [`Page::from_html`] and no URL.
    #[must_use]
    pub fn from_xml(source: &str, viewport: ViewportSize) -> Option<Self> {
        let source = source.strip_prefix('\u{feff}').unwrap_or(source);
        let document = zip_dom::xml::parse_xml(source)?;
        Some(Self::from_document(document, viewport))
    }

    /// Creates a page from a document the caller parsed.
    ///
    /// Use this for a document that is not HTML: parse the markup with
    /// `zip_dom` and hand the tree over. The page gets the same fixed
    /// diagnostic identifiers as [`Page::from_html`] and no URL.
    pub fn from_document(document: Document, viewport: ViewportSize) -> Self {
        let title = document.title();
        Self {
            id: PageId::from_non_zero(NonZeroU64::MIN),
            context_id: ContextId::from_non_zero(NonZeroU64::MIN),
            viewport,
            url: None,
            lifecycle: DocumentLifecycle::Complete,
            document: Some(document),
            realm: None,
            title,
            history: SessionHistory::with_entry(Arc::from("")),
            opener: None,
            window_name: None,
            parent_frame: None,
            frames: Vec::new(),
            pending_popstate: None,
            pending_navigation: None,
            pressed_node: None,
            navigation_error: None,
            document_resources: None,
            reload_receiver: None,
            blobs: BlobStore::new(),
            window_host: None,
            color_picker: ColorPickerHost::new(),
            virtual_keyboard: VirtualKeyboardHost::new(),
            app_badge: AppBadgeHost::new(),
            window_manager: WindowManagerHost::default(),
            window_requests: Vec::new(),
            form_submissions: Vec::new(),
            windows: Vec::new(),
            next_window_id: 1,
            fonts: RefCell::new(FontSet::new()),
            image_cache: Rc::new(RefCell::new(Default::default())),
            resource_bytes: RefCell::new(std::collections::HashMap::new()),
            render_cache: RefCell::new(None),
            svg_animations: RefCell::new(zip_layout::SvgAnimations::default()),
            svg_animations_revision: 0,
            webvtt_snapshot: RefCell::new(zip_js::WebVttSnapshot::default()),
            webvtt_revision: 0,
            fonts_revision: 0,
            device_scale: 1.0,
            resource_loader: None,
            frame_loader: None,
            script_loader: None,
            worker_script_loader: None,
            network: None,
            cross_origin_isolated: false,
            cookie_bridge: None,
            metrics: RefCell::new(PageMetrics::default()),
            navigation_started: None,
        }
    }
}
