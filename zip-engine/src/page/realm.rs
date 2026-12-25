//! The script realm of a page and its window requests.

use super::{DocumentLifecycle, Page};
use crate::error::EngineError;
use crate::window_host::{FormSubmission, WindowBridge, WindowRequest};
use std::rc::Rc;
use std::sync::Arc;
use zip_dom::Document;
use zip_js::{RealmHost, ScriptHost, ScriptOutcome, ScriptRealm};

/// Most timer callbacks one tick of a page runs.
const TICK_TIMER_BUDGET: usize = 64;

impl Page {
    /// Builds the host objects of a realm over this page.
    ///
    /// `window.history`, `window.name` and `window.open` read the page, so the
    /// realm gets the bridge of this page when it opens. The bridge stays on
    /// the page until the realm closes.
    fn realm_host(&mut self) -> RealmHost {
        let bridge = Arc::new(WindowBridge::new(self));
        self.window_host = Some(bridge.clone());
        RealmHost {
            viewport: Some((self.viewport.width(), self.viewport.height())),
            network: self.network.clone(),
            cookie_bridge: self.cookie_bridge.clone(),
            document_url: self.url.as_deref().unwrap_or("").to_owned(),
            window_host: Some(bridge),
            frame_loader: self.frame_loader.clone(),
            script_loader: self.script_loader.clone(),
            worker_script_loader: self.worker_script_loader.clone(),
            ice_bridge: Some(Rc::new(crate::ice::EngineIce::new())),
            cross_origin_isolated: self.cross_origin_isolated,
        }
    }

    /// Closes the persistent realm of the page, when it has one.
    ///
    /// The document stays on the page; the realm only releases its context,
    /// listeners, timers and window bridge.
    pub(crate) fn close_script_realm(&mut self) {
        if let Some(realm) = self.realm.take() {
            realm.close(self);
        }
        self.window_host = None;
    }

    /// Opens a JavaScript realm over the page's private document.
    ///
    /// The realm keeps its globals and microtask queue between evaluations.
    /// Drop it to write its document changes back to the page. Each realm gets
    /// its own host objects, so another page can have its realm open on the
    /// same thread. The document stays private. A persistent realm of a loaded
    /// page closes first, because two realms over one document would share
    /// node wrappers.
    pub fn open_script_realm(&mut self) -> Result<ScriptRealm<'_>, EngineError> {
        self.close_script_realm();
        let host = self.realm_host();
        ScriptRealm::open_with(self, host).map_err(EngineError::from)
    }

    /// Takes the windows that the last realm asked to open.
    ///
    /// A realm cannot create a page, so `window.open` notes the request and
    /// returns `null`. A host that can open a window reads the requests here
    /// and calls [`Engine::open_window`](crate::Engine::open_window), which
    /// keeps the opener and the target name. The page keeps at most 16
    /// requests and drops the oldest first.
    #[must_use]
    pub fn take_window_requests(&mut self) -> Vec<WindowRequest> {
        std::mem::take(&mut self.window_requests)
    }

    /// Takes the form submissions that the last realm asked for.
    ///
    /// A realm builds the entry list but cannot navigate the page, so
    /// `form.submit()` and `form.requestSubmit()` note the request there. A
    /// host that can send it reads the requests here. The page keeps at most
    /// 16 of them and drops the oldest first.
    #[must_use]
    pub fn take_form_submissions(&mut self) -> Vec<FormSubmission> {
        std::mem::take(&mut self.form_submissions)
    }

    /// Runs a script against the page's private document.
    ///
    /// The script sees a `document` global with `write`, `title`, `body`,
    /// `createElement` and `getElementById`. When the loaded document has a
    /// live realm, the script runs in it and keeps its listeners and timers;
    /// otherwise the script runs in a realm that lives for this call only. The
    /// document stays private; the result carries only safe summaries. Every
    /// failure is a typed [`EngineError`].
    pub fn run_script(&mut self, source: &str) -> Result<ScriptOutcome, EngineError> {
        if let Some(mut realm) = self.realm.take() {
            let evaluation = realm.eval(self, source);
            self.realm = Some(realm);
            let evaluation = evaluation.map_err(EngineError::from)?;
            return Ok(ScriptOutcome {
                completion: evaluation.completion,
                document_writes: evaluation.document_writes,
                bytes_written: evaluation.bytes_written,
                nodes_added: evaluation.nodes_added,
            });
        }
        let mut realm = self.open_script_realm()?;
        let evaluation = realm.eval(source).map_err(EngineError::from)?;
        drop(realm);
        Ok(ScriptOutcome {
            completion: evaluation.completion,
            document_writes: evaluation.document_writes,
            bytes_written: evaluation.bytes_written,
            nodes_added: evaluation.nodes_added,
        })
    }

    /// Runs one bounded turn of the live page realm.
    ///
    /// The turn drains finished network responses, runs the timers whose delay
    /// passed and runs the microtasks they queued, at most 64 timer callbacks.
    /// The document changes reach the page. Returns `true` when the turn did
    /// any work, so the host knows to copy a new frame. A page with no live
    /// realm does nothing and returns `false`.
    pub fn run_pending_scripts(&mut self) -> bool {
        let Some(mut realm) = self.realm.take() else {
            return false;
        };
        let work = realm.tick(self, TICK_TIMER_BUDGET);
        self.realm = Some(realm);
        if work > 0 {
            self.title = self.document.as_ref().and_then(Document::title);
            *self.render_cache.borrow_mut() = None;
        }
        work > 0
    }

    /// Runs the script elements of a freshly loaded top-level document once.
    ///
    /// Every loaded page opens a persistent realm, even one without a script
    /// element, because page input needs the DOM event path and the link and
    /// control activation behavior that live in the realm. The realm stays
    /// alive, so its listeners, timers and globals survive until the next
    /// navigation or reload. A frame document runs its scripts inside the
    /// realm of its parent page. The caller closes an older realm before it
    /// replaces the document.
    pub(crate) fn run_navigation_scripts(&mut self) {
        if self.parent_frame.is_some() {
            return;
        }
        let host = self.realm_host();
        match zip_js::PersistentRealm::open(self, host) {
            Ok(mut realm) => {
                realm.run_document_scripts(self);
                self.realm = Some(realm);
            }
            Err(_) => {
                self.window_host = None;
            }
        }
        self.title = self.document.as_ref().and_then(Document::title);
        self.clear_image_cache();
    }

    /// Creates the empty document that a page script needs, when missing.
    pub(crate) fn ensure_script_document(&mut self) {
        if self.document.is_none() {
            let document = zip_dom::parse_document("");
            self.title = document.title();
            self.document = Some(document);
            if self.lifecycle == DocumentLifecycle::Empty {
                self.lifecycle = DocumentLifecycle::Complete;
            }
        }
    }
}

impl ScriptHost for Page {
    fn take_document(&mut self) -> Option<Document> {
        self.ensure_script_document();
        self.document.take()
    }

    fn restore_document(&mut self, document: Document) {
        self.document = Some(document);
        self.title = self.document.as_ref().and_then(Document::title);
        // The realm borrowed the document, so its history writes apply here.
        self.apply_window_writes();
    }

    fn set_svg_animations(&mut self, values: Vec<(u32, String, String)>) {
        let mut animations = zip_layout::SvgAnimations::default();
        for (node, name, value) in values {
            animations.insert(node, &name, value);
        }
        *self.svg_animations.borrow_mut() = animations;
        self.svg_animations_revision = self.svg_animations_revision.wrapping_add(1);
    }

    fn set_webvtt_snapshot(&mut self, snapshot: zip_js::WebVttSnapshot) {
        *self.webvtt_snapshot.borrow_mut() = snapshot;
        self.webvtt_revision = self.webvtt_revision.wrapping_add(1);
    }
}
