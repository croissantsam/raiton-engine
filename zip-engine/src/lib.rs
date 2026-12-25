//! Embedding API and lifecycle core of the Zip web engine.
//!
//! The engine is platform independent. It owns browser contexts, pages,
//! navigation state and engine events. Hosts create pages, start navigation
//! and drain events through [`Engine`]. Hosts never receive DOM, layout or
//! rendering internals.
//!
//! # Current scope
//!
//! - Contexts and pages with explicit, non-reused identifiers.
//! - Bounded contexts, pages and event queues.
//! - Absolute URL parsing through `zip-net` for navigation validation.
//! - Synchronous navigation for `about:blank`, `data:text/html` URLs in their
//!   percent or base64 form, and the documents a host registers behind a
//!   `blob:` URL, with HTML parsing through `html5lib-parser`. An `http:` or
//!   `https:` navigation and reload run on a worker thread; their results
//!   arrive through [`Engine::next_event`]. The worker inlines linked
//!   stylesheets and prefetches images through the engine network.
//! - Pages own their parsed `zip-dom` document. Embedders can read only safe
//!   document summaries such as the title; internal DOM types never cross the
//!   API boundary.
//! - Ordered lifecycle and navigation events, including
//!   [`EngineEvent::NavigationFailed`] for a network failure.
//! - Bounded session history on a page: entries, state and traversal without a
//!   document reload. A traversal records a `popstate` payload that the host
//!   takes with [`Page::take_popstate`], and `history.go(0)` reloads the entry.
//!   [`Engine::open_window`] opens another page in the same context for
//!   `about:blank` and `data:` URLs, with its opener and target name, and
//!   [`Engine::open_frame`] opens a child browsing context.
//! - `window.history`, `window.name`, `window.length` and `window.open` reach
//!   the page through the `WindowHost` bridge of `zip-js`. A realm notes its
//!   writes and the page applies them when the realm closes; a `window.open`
//!   request gets a proxy identifier at once, and a host opens the page with
//!   [`Engine::open_window_requests`] and links it to the proxy. A form
//!   submission the realm cannot perform waits for the host in
//!   [`Page::take_form_submissions`].
//! - [`PageMetrics`]: timing and memory counters of the last load and render
//!   of a page, such as navigation, parse, style and layout, and paint time,
//!   and the bytes held by the image and resource caches. The counters feed
//!   the WPT benchmark in `tests/tools/wpt-bench`.
//! - Page scripts through V8, in the `zip-js` crate. A host
//!   calls [`Page::run_script`] for one script, or [`Page::open_script_realm`]
//!   for a realm that keeps its globals and microtask queue across
//!   evaluations. The document stays private; an evaluation reports only a
//!   [`ScriptEvaluation`]: the completion text, the `document.write` counts and
//!   the number of nodes added. Navigation runs the script elements of a
//!   loaded top-level document once, in tree order, and keeps the realm open:
//!   its globals, listeners and timers survive until the next navigation,
//!   reload or close. [`Page::run_pending_scripts`] and [`Engine::tick_page`]
//!   run one bounded turn of network responses, timers and microtasks, and
//!   return whether the turn did work so the host copies a new frame.
//!
//! CSS, layout and real paint follow later milestones. [`Page::render`] returns the canvas of the viewport
//! as an [`RgbaImage`], so a host has pixels to show while the rest arrives.
//! Block layout lives in the `zip-layout` crate, and computed styles in
//! `zip-style`; both stay private to the engine.

#![forbid(unsafe_code)]

mod blob;
mod context;
mod engine;
mod error;
mod event;
mod frame;
mod history;
mod ice;
mod ids;
mod navigation;
mod net;
mod page;
mod svg_image;
mod svg_resources;
mod url;
mod webvtt_render;
mod window_host;

/// Decodes a script body with the `charset` attribute of its element, when
/// that attribute names UTF-16. Other labels and absent ones fall back to
/// UTF-8 replacement, as the fetch of a script does.
pub fn decode_script_body(body: &[u8], charset: Option<&str>) -> String {
    let label = charset.unwrap_or("").trim().to_ascii_lowercase();
    if !matches!(label.as_str(), "utf-16" | "utf-16le" | "utf-16be") {
        return String::from_utf8_lossy(body).into_owned();
    }
    let little_endian =
        label != "utf-16be" && !(body.len() >= 2 && body[0] == 0xfe && body[1] == 0xff);
    let units: Vec<u16> = body
        .chunks_exact(2)
        .map(|pair| {
            if little_endian {
                u16::from_le_bytes([pair[0], pair[1]])
            } else {
                u16::from_be_bytes([pair[0], pair[1]])
            }
        })
        .collect();
    String::from_utf16_lossy(&units)
}

pub use blob::{BlobDocument, BlobStore};
pub use context::{BrowserContext, ContextConfig};
pub use engine::{Engine, EngineConfig, PageConfig};
pub use error::EngineError;
pub use event::EngineEvent;
pub use frame::FrameDocuments;
pub use history::HistoryEntry;
pub use ids::{ContextId, NavigationId, PageId};
pub use net::{HttpNetwork, SharedNetwork};
pub use page::{DocumentLifecycle, FontKind, Page, PageMetrics};
pub use window_host::{
    AppBadge, ColorPickerHost, FormSubmission, VirtualKeyboardHost, WindowManagerHost,
    WindowRequest,
};
pub use zip_base::ViewportSize;
pub use zip_js::{
    FrameLoader, FrameRequest, FrameSource, ScriptAbort, ScriptEvaluation, ScriptLoader,
    ScriptOutcome, ScriptRealm, ScriptRequest, ScriptSource,
};
pub use zip_js::{NetError, Network, Request, RequestId, Response};
pub use zip_js::{WindowGeometry, WindowScreen};
pub use zip_paint::RgbaImage;
