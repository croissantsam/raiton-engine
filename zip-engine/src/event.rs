//! Engine events delivered to embedders.

use crate::ids::{ContextId, NavigationId, PageId};
use crate::page::DocumentLifecycle;
use std::sync::Arc;
use zip_base::ViewportSize;

/// A state change produced by the engine.
///
/// Events are queued in order and removed with
/// [`Engine::next_event`](crate::Engine::next_event). Hosts must drain the
/// queue regularly. Navigation produces several events.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum EngineEvent {
    /// A page was created in a browser context.
    PageCreated {
        /// New page.
        page: PageId,
        /// Context that owns the page.
        context: ContextId,
    },
    /// A page was closed. Its identifier is now unknown.
    PageClosed {
        /// Closed page.
        page: PageId,
        /// Context that owned the page.
        context: ContextId,
    },
    /// A navigation started. The page still shows its previous document.
    NavigationStarted {
        /// Page being navigated.
        page: PageId,
        /// Navigation attempt.
        navigation: NavigationId,
        /// Requested URL, normalized.
        url: Arc<str>,
    },
    /// A navigation committed and installed a new document URL.
    NavigationCommitted {
        /// Page being navigated.
        page: PageId,
        /// Navigation attempt.
        navigation: NavigationId,
        /// Committed URL.
        url: Arc<str>,
    },
    /// A navigation finished and the document reached `Complete`.
    NavigationFinished {
        /// Page being navigated.
        page: PageId,
        /// Navigation attempt.
        navigation: NavigationId,
        /// Final URL.
        url: Arc<str>,
    },
    /// A network navigation failed before a new document committed.
    NavigationFailed {
        /// Page that was navigating.
        page: PageId,
        /// Navigation attempt.
        navigation: NavigationId,
        /// Requested URL, normalized.
        url: Arc<str>,
        /// Readable failure reason.
        message: String,
    },
    /// The document lifecycle changed.
    LifecycleChanged {
        /// Affected page.
        page: PageId,
        /// New lifecycle state.
        lifecycle: DocumentLifecycle,
    },
    /// The page viewport changed.
    ViewportChanged {
        /// Affected page.
        page: PageId,
        /// New viewport.
        viewport: ViewportSize,
    },
}

impl EngineEvent {
    /// Returns the page that produced this event.
    pub fn page(&self) -> PageId {
        match self {
            Self::PageCreated { page, .. }
            | Self::PageClosed { page, .. }
            | Self::NavigationStarted { page, .. }
            | Self::NavigationCommitted { page, .. }
            | Self::NavigationFinished { page, .. }
            | Self::NavigationFailed { page, .. }
            | Self::LifecycleChanged { page, .. }
            | Self::ViewportChanged { page, .. } => *page,
        }
    }
}
