//! Bounded session history of one page.

use crate::error::EngineError;
use crate::navigation::fetch_document;
use crate::page::{DocumentLifecycle, Page, PendingReload};
use crate::url::prepare_navigation;
use std::sync::Arc;
use std::sync::mpsc::channel;
use std::thread;
use zip_net::Url;

/// The number of entries a page keeps.
pub(crate) const HISTORY_LIMIT: usize = 50;

/// One entry of a page's session history.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct HistoryEntry {
    /// The entry URL.
    pub url: Arc<str>,
    /// Serialized state, when the entry has one.
    pub state: Option<Arc<str>>,
}

impl HistoryEntry {
    fn new(url: Arc<str>, state: Option<Arc<str>>) -> Self {
        Self { url, state }
    }
}

/// The bounded session history of one page.
#[derive(Debug)]
pub(crate) struct SessionHistory {
    entries: Vec<HistoryEntry>,
    index: usize,
}

impl SessionHistory {
    pub(crate) fn new() -> Self {
        Self {
            entries: Vec::new(),
            index: 0,
        }
    }

    pub(crate) fn with_entry(url: Arc<str>) -> Self {
        Self {
            entries: vec![HistoryEntry::new(url, None)],
            index: 0,
        }
    }

    pub(crate) fn length(&self) -> usize {
        self.entries.len()
    }

    pub(crate) fn entries(&self) -> &[HistoryEntry] {
        &self.entries
    }

    pub(crate) fn index(&self) -> usize {
        self.index
    }

    pub(crate) fn current(&self) -> Option<&HistoryEntry> {
        self.entries.get(self.index)
    }

    pub(crate) fn url(&self) -> Option<&str> {
        self.current().map(|entry| entry.url.as_ref())
    }

    pub(crate) fn state(&self) -> Option<&str> {
        self.current().and_then(|entry| entry.state.as_deref())
    }

    pub(crate) fn push(&mut self, url: Arc<str>) {
        self.push_entry(HistoryEntry::new(url, None));
    }

    pub(crate) fn push_state(&mut self, url: Arc<str>, state: Option<Arc<str>>) {
        self.push_entry(HistoryEntry::new(url, state));
    }

    pub(crate) fn replace_state(&mut self, url: Arc<str>, state: Option<Arc<str>>) {
        if let Some(entry) = self.entries.get_mut(self.index) {
            *entry = HistoryEntry::new(url, state);
        } else {
            self.push_entry(HistoryEntry::new(url, state));
        }
    }

    pub(crate) fn go(&mut self, delta: isize) -> Option<HistoryEntry> {
        if self.entries.is_empty() || delta == 0 {
            return None;
        }
        let last = (self.entries.len() - 1) as isize;
        let target = (self.index as isize + delta).clamp(0, last) as usize;
        if target == self.index {
            return None;
        }
        self.index = target;
        self.current().cloned()
    }

    fn push_entry(&mut self, entry: HistoryEntry) {
        if !self.entries.is_empty() {
            self.entries.truncate(self.index + 1);
        }
        self.entries.push(entry);
        while self.entries.len() > HISTORY_LIMIT {
            self.entries.remove(0);
        }
        self.index = self.entries.len().saturating_sub(1);
    }
}

/// Resolves a history URL against the page's current entry.
///
/// A relative reference needs a base. A URL with another origin is rejected:
/// `pushState` and `replaceState` cannot move a page to another origin.
pub(crate) fn resolve_history_url(base: Option<&str>, raw: &str) -> Result<Arc<str>, EngineError> {
    let base = base.filter(|value| !value.is_empty());
    let target = Url::parse_with_base(base, raw).map_err(|_| EngineError::InvalidUrl {
        url: raw.to_owned(),
    })?;
    if let Some(base) = base {
        if let Ok(base) = Url::parse(base) {
            if let (Some(base_origin), Some(target_origin)) = (base.origin(), target.origin()) {
                if base_origin != target_origin {
                    return Err(EngineError::HistorySecurityError {
                        url: raw.to_owned(),
                    });
                }
            }
        }
    }
    Ok(Arc::from(target.as_str()))
}

impl Page {
    /// Returns the number of entries in the page's session history.
    ///
    /// A page made by [`Page::from_html`] or [`Page::from_document`] starts
    /// with one entry. A page made by the engine starts with no entry until
    /// its first navigation commits. The history keeps at most 50 entries.
    #[must_use]
    pub fn history_length(&self) -> usize {
        self.history.length()
    }

    /// Returns the URL of the current history entry.
    #[must_use]
    pub fn history_url(&self) -> Option<&str> {
        self.history.url()
    }

    /// Returns the state of the current history entry, when it has one.
    ///
    /// The state is the serialized text the host gave to
    /// [`Page::push_history_state`] or [`Page::replace_history_state`].
    #[must_use]
    pub fn history_state(&self) -> Option<&str> {
        self.history.state()
    }

    /// Adds a session-history entry without loading a document.
    ///
    /// `url` resolves against the current entry URL. A relative reference
    /// needs a base, and a URL with another origin is rejected. The page URL
    /// and `document.URL` change, but the document stays the same.
    pub fn push_history_state(
        &mut self,
        url: &str,
        state: Option<String>,
    ) -> Result<(), EngineError> {
        let base = self.url.as_deref().or_else(|| self.history.url());
        let url = resolve_history_url(base, url)?;
        self.history
            .push_state(url.clone(), state.map(Arc::<str>::from));
        self.url = Some(url.clone());
        Ok(())
    }

    /// Replaces the current session-history entry without loading a document.
    ///
    /// The URL rules are the same as for [`Page::push_history_state`].
    pub fn replace_history_state(
        &mut self,
        url: &str,
        state: Option<String>,
    ) -> Result<(), EngineError> {
        let base = self.url.as_deref().or_else(|| self.history.url());
        let url = resolve_history_url(base, url)?;
        self.history
            .replace_state(url.clone(), state.map(Arc::<str>::from));
        self.url = Some(url.clone());
        Ok(())
    }

    /// Moves through the session history and returns the new entry.
    ///
    /// A positive `delta` goes forward, a negative one goes back, and a move
    /// past either end changes nothing. A move leaves a `popstate` payload
    /// that the host reads with [`Page::take_popstate`]; the document is not
    /// reloaded, and the page URL takes the entry URL.
    ///
    /// `0` reloads the current entry, as `history.go(0)` does in a browser,
    /// and leaves no `popstate`.
    pub fn go_history(&mut self, delta: isize) -> Option<HistoryEntry> {
        if delta == 0 {
            return self
                .reload()
                .ok()
                .and_then(|()| self.history.current().cloned());
        }
        let entry = self.history.go(delta)?;
        self.url = Some(entry.url.clone());
        self.pending_popstate = Some(entry.clone());
        Some(entry)
    }

    /// Goes back one entry. Shorthand for [`Page::go_history`] with `-1`.
    pub fn go_back(&mut self) -> Option<HistoryEntry> {
        self.go_history(-1)
    }

    /// Goes forward one entry. Shorthand for [`Page::go_history`] with `1`.
    pub fn go_forward(&mut self) -> Option<HistoryEntry> {
        self.go_history(1)
    }

    /// Takes the `popstate` payload of the last traversal, when one is pending.
    ///
    /// The engine records the payload and does not dispatch it, because the
    /// page events belong to the `zip-js` realm. The host reads it here and
    /// dispatches a `PopStateEvent` with the state and the new URL, in a task
    /// of its own event loop. A second traversal before delivery replaces the
    /// payload, and a page keeps one payload at a time.
    pub fn take_popstate(&mut self) -> Option<HistoryEntry> {
        self.pending_popstate.take()
    }

    /// Reloads the document of the current entry.
    ///
    /// The engine prepares the entry URL again, so `about:blank`, a
    /// `data:text/html` URL and a `blob:` URL the page still holds reload at
    /// once. An `http:` or `https:` URL starts one worker thread and returns
    /// with the lifecycle at [`DocumentLifecycle::Loading`]; the document
    /// arrives when the host polls [`Engine::next_event`](crate::Engine::next_event).
    /// The history entry stays the same, and the document loses the changes a
    /// script made.
    ///
    /// # Errors
    ///
    /// Returns [`EngineError::InvalidUrl`] when the page has no address, and
    /// the error of `prepare_navigation` when the address cannot reload. An
    /// `http:` or `https:` reload of a page with no network returns
    /// [`EngineError::NetworkError`].
    pub fn reload(&mut self) -> Result<(), EngineError> {
        let url = self
            .url
            .as_deref()
            .or_else(|| self.history.url())
            .map(str::to_owned)
            .filter(|url| !url.is_empty())
            .ok_or_else(|| EngineError::InvalidUrl { url: String::new() })?;
        let target = prepare_navigation(&url, &self.blobs)?;
        if target.network {
            let Some(resources) = self.document_resources.clone() else {
                return Err(EngineError::NetworkError {
                    url: target.url.to_string(),
                    message: "the page has no network".to_owned(),
                });
            };
            let (sender, receiver) = channel();
            let fetch_url = target.url.to_string();
            let spawned = thread::Builder::new()
                .name("zip-reload".to_owned())
                .spawn(move || {
                    let result = fetch_document(&resources, &fetch_url);
                    let _ = sender.send(result);
                });
            if spawned.is_err() {
                return Err(EngineError::NetworkError {
                    url: target.url.to_string(),
                    message: "cannot start the reload worker".to_owned(),
                });
            }
            self.reload_receiver = Some(PendingReload {
                receiver,
                url: target.url.to_string(),
            });
            self.navigation_error = None;
            self.lifecycle = DocumentLifecycle::Loading;
            return Ok(());
        }
        let document = zip_dom::parse_document(target.html.as_deref().unwrap_or_default());
        self.close_script_realm();
        self.title = document.title();
        self.document = Some(document);
        self.clear_image_cache();
        self.url = Some(target.url);
        self.navigation_error = None;
        self.lifecycle = DocumentLifecycle::Complete;
        self.run_navigation_scripts();
        Ok(())
    }

    /// Returns the finished result of a network reload, when one arrived.
    pub(crate) fn take_reload_result(
        &mut self,
    ) -> Option<Result<crate::navigation::LoadedDocument, EngineError>> {
        let pending = self.reload_receiver.as_ref()?;
        match pending.receiver.try_recv() {
            Ok(result) => {
                self.reload_receiver = None;
                Some(result)
            }
            Err(std::sync::mpsc::TryRecvError::Empty) => None,
            Err(std::sync::mpsc::TryRecvError::Disconnected) => {
                let url = self
                    .reload_receiver
                    .take()
                    .map_or_else(String::new, |pending| pending.url);
                Some(Err(EngineError::NetworkError {
                    url,
                    message: "the reload worker stopped".to_owned(),
                }))
            }
        }
    }
}
