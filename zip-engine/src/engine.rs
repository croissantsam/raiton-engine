//! The engine coordinator: contexts, pages, navigation and events.

use crate::context::{BrowserContext, ContextConfig};
use crate::error::EngineError;
use crate::event::EngineEvent;
use crate::ids::{ContextId, NavigationId, PageId, allocate};
use crate::navigation::{
    FinishedFetch, LoadedDocument, ResourceCache, fetch_document, frame_loader, script_loader,
};
use crate::net::{HttpNetwork, SharedNetwork};
use crate::page::{DocumentLifecycle, ImageCache, Page, PageMetrics, elapsed_us};
use crate::url::prepare_navigation;
use std::cell::RefCell;
use std::collections::{HashMap, VecDeque};
use std::rc::Rc;
use std::sync::Arc;
use std::sync::mpsc::{Receiver, Sender, channel};
use std::thread;
use zip_base::ViewportSize;

mod control;
mod windows;

/// The number of closed page identifiers the engine remembers.
///
/// A closed page stays queryable through [`Engine::is_page_closed`], because a
/// script keeps the handle of a window it closed. Older identifiers leave the
/// list first, so the memory stays bounded.
const CLOSED_LIMIT: usize = 256;

/// Engine-wide configuration.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct EngineConfig {
    /// Maximum number of browser contexts that may exist at once.
    pub max_contexts: usize,
    /// Maximum number of queued events before operations apply backpressure.
    ///
    /// The default is 4096. Operations that cannot queue all of their events
    /// return [`EngineError::EventQueueFull`] without changing state. Hosts
    /// must drain events regularly.
    pub max_events: usize,
}

impl Default for EngineConfig {
    fn default() -> Self {
        Self {
            max_contexts: 16,
            max_events: 4096,
        }
    }
}

/// Configuration for a new page.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub struct PageConfig {
    /// Initial viewport size.
    pub viewport: ViewportSize,
}

/// Owns browser contexts, pages and the engine event queue.
///
/// The engine is the only owner of pages. Context and page identifiers never
/// repeat during one engine lifetime. Dropping the engine releases all state;
/// call [`Engine::shutdown`] to do this explicitly.
///
/// # Current navigation behavior
///
/// [`Engine::navigate`] completes synchronously for `about:blank`, a
/// `data:text/html` URL in its percent or base64 form, and a `blob:` URL that
/// the page registered. An `http:` or `https:` navigation starts a worker
/// thread and returns at once; its events arrive as the host polls
/// [`Engine::next_event`].
pub struct Engine {
    config: EngineConfig,
    contexts: HashMap<ContextId, BrowserContext>,
    pages: HashMap<PageId, Page>,
    events: VecDeque<EngineEvent>,
    closed: VecDeque<PageId>,
    network: SharedNetwork,
    resources: ResourceCache,
    image_cache: Rc<RefCell<ImageCache>>,
    fetch_sender: Sender<FinishedFetch>,
    fetch_receiver: Receiver<FinishedFetch>,
    deferred_fetches: VecDeque<FinishedFetch>,
    deferred_reloads: VecDeque<(PageId, Result<LoadedDocument, EngineError>)>,
    next_context_id: u64,
    next_page_id: u64,
    next_navigation_id: u64,
    shutdown: bool,
    window_manager: crate::window_host::WindowManagerHost,
}

impl Engine {
    /// Creates an engine with the given limits.
    pub fn new(config: EngineConfig) -> Self {
        let network = HttpNetwork::new().shared();
        let resources = ResourceCache::new(network.clone());
        let (fetch_sender, fetch_receiver) = channel();
        Self {
            config,
            contexts: HashMap::new(),
            pages: HashMap::new(),
            events: VecDeque::new(),
            closed: VecDeque::new(),
            network,
            resources,
            image_cache: Rc::new(RefCell::new(ImageCache::default())),
            fetch_sender,
            fetch_receiver,
            deferred_fetches: VecDeque::new(),
            deferred_reloads: VecDeque::new(),
            next_context_id: 0,
            next_page_id: 0,
            next_navigation_id: 0,
            shutdown: false,
            window_manager: crate::window_host::WindowManagerHost::default(),
        }
    }

    /// Returns the engine configuration.
    pub fn config(&self) -> EngineConfig {
        self.config
    }

    /// Stores the screen list of the host. Every page of the engine shares
    /// the list, past 64 screens the rest are dropped.
    pub fn set_screens(&self, screens: Vec<zip_js::WindowScreen>) {
        self.window_manager.set_screens(screens);
    }

    /// Returns the screen list of the host.
    #[must_use]
    pub fn screens(&self) -> Vec<zip_js::WindowScreen> {
        self.window_manager.screens()
    }

    /// Creates a browser context.
    pub fn create_context(&mut self, config: ContextConfig) -> Result<ContextId, EngineError> {
        if self.shutdown {
            return Err(EngineError::Shutdown);
        }
        if self.contexts.len() >= self.config.max_contexts {
            return Err(EngineError::ContextLimitReached {
                limit: self.config.max_contexts,
            });
        }

        let raw = allocate(&mut self.next_context_id).ok_or(EngineError::IdSpaceExhausted)?;
        let id = ContextId::from_non_zero(raw);
        self.contexts.insert(
            id,
            BrowserContext {
                id,
                name: config.name,
                max_pages: config.max_pages,
                pages: Vec::new(),
            },
        );
        Ok(id)
    }

    /// Closes a browser context and all pages that it owns.
    ///
    /// Pending events for those pages are discarded. One `PageClosed` event is
    /// queued per page.
    pub fn close_context(&mut self, context_id: ContextId) -> Result<(), EngineError> {
        if self.shutdown {
            return Err(EngineError::Shutdown);
        }
        let Some(context) = self.contexts.get(&context_id) else {
            return Err(EngineError::UnknownContext(context_id));
        };
        self.ensure_capacity_after_discard(&context.pages, context.pages.len())?;
        let context = self
            .contexts
            .remove(&context_id)
            .ok_or(EngineError::UnknownContext(context_id))?;

        for page_id in context.pages {
            if self.pages.remove(&page_id).is_some() {
                self.discard_events_for_page(page_id);
                self.record_closed(page_id);
                self.events.push_back(EngineEvent::PageClosed {
                    page: page_id,
                    context: context_id,
                });
            }
        }
        Ok(())
    }

    /// Returns a browser context.
    pub fn context(&self, context_id: ContextId) -> Option<&BrowserContext> {
        self.contexts.get(&context_id)
    }

    /// Returns the number of open browser contexts.
    pub fn context_count(&self) -> usize {
        self.contexts.len()
    }

    /// Creates a page in a browser context.
    pub fn create_page(
        &mut self,
        context_id: ContextId,
        config: PageConfig,
    ) -> Result<PageId, EngineError> {
        if self.shutdown {
            return Err(EngineError::Shutdown);
        }
        let context = self
            .contexts
            .get(&context_id)
            .ok_or(EngineError::UnknownContext(context_id))?;
        if context.pages.len() >= context.max_pages {
            return Err(EngineError::PageLimitReached {
                context: context_id,
                limit: context.max_pages,
            });
        }
        self.ensure_event_capacity(1)?;

        let raw = allocate(&mut self.next_page_id).ok_or(EngineError::IdSpaceExhausted)?;
        let id = PageId::from_non_zero(raw);
        let mut page = Page::new(id, context_id, config.viewport);
        page.window_manager = self.window_manager.clone();
        page.image_cache = Rc::clone(&self.image_cache);
        page.set_network(Some(Box::new(self.network.clone())));
        page.document_resources = Some(self.resources.clone());
        page.set_resource_loader(Some(self.resources.loader()));
        page.set_frame_loader(Some(frame_loader(self.network.clone())));
        page.set_script_loader(Some(script_loader(self.network.clone())));
        page.set_worker_script_loader(Some(script_loader(self.network.clone())));
        self.pages.insert(id, page);
        if let Some(context) = self.contexts.get_mut(&context_id) {
            context.pages.push(id);
        }
        self.events.push_back(EngineEvent::PageCreated {
            page: id,
            context: context_id,
        });
        Ok(id)
    }

    /// Closes a page and discards its pending events.
    pub fn close_page(&mut self, page_id: PageId) -> Result<(), EngineError> {
        if self.shutdown {
            return Err(EngineError::Shutdown);
        }
        if !self.pages.contains_key(&page_id) {
            return Err(EngineError::UnknownPage(page_id));
        }
        self.ensure_capacity_after_discard(&[page_id], 1)?;
        let page = self
            .pages
            .remove(&page_id)
            .ok_or(EngineError::UnknownPage(page_id))?;
        let context_id = page.context_id();
        if let Some(opener) = page.opener
            && let Some(opener_page) = self.pages.get_mut(&opener)
        {
            opener_page.mark_opened_page_closed(page_id);
        }
        self.detach_frame(page.parent_frame, page_id);
        if let Some(context) = self.contexts.get_mut(&context_id) {
            context.pages.retain(|open| *open != page_id);
        }
        self.discard_events_for_page(page_id);
        self.record_closed(page_id);
        self.events.push_back(EngineEvent::PageClosed {
            page: page_id,
            context: context_id,
        });
        Ok(())
    }

    /// Returns a page.
    pub fn page(&self, page_id: PageId) -> Option<&Page> {
        self.pages.get(&page_id)
    }

    /// Returns the number of open pages across all contexts.
    pub fn page_count(&self) -> usize {
        self.pages.len()
    }

    /// Starts a navigation and returns its identifier.
    ///
    /// A document that needs no socket is parsed before this function returns.
    /// An `http:` or `https:` URL starts one worker thread and returns after
    /// queueing `NavigationStarted` and the `Loading` lifecycle; the remaining
    /// events arrive as the host polls [`Engine::next_event`].
    pub fn navigate(&mut self, page_id: PageId, url: &str) -> Result<NavigationId, EngineError> {
        if self.shutdown {
            return Err(EngineError::Shutdown);
        }
        let blobs = self
            .pages
            .get(&page_id)
            .ok_or(EngineError::UnknownPage(page_id))?
            .blobs
            .clone();
        let target = prepare_navigation(url, &blobs)?;
        let requested_url = target.url.clone();
        self.ensure_event_capacity(6)?;
        let raw = allocate(&mut self.next_navigation_id).ok_or(EngineError::IdSpaceExhausted)?;
        let navigation = NavigationId::from_non_zero(raw);
        if target.network {
            return self.start_network_navigation(page_id, navigation, requested_url);
        }
        self.begin_navigation(page_id, navigation, requested_url);
        let parse_started = std::time::Instant::now();
        let document = zip_dom::parse_document(target.html.as_deref().unwrap_or_default());
        let parse_us = elapsed_us(parse_started.elapsed());
        let loaded = LoadedDocument {
            url: target.url,
            document,
            parse_us,
        };
        self.apply_loaded(page_id, navigation, loaded);
        Ok(navigation)
    }

    /// Starts the worker thread of one network navigation.
    fn start_network_navigation(
        &mut self,
        page_id: PageId,
        navigation: NavigationId,
        requested_url: Arc<str>,
    ) -> Result<NavigationId, EngineError> {
        let sender = self.fetch_sender.clone();
        let resources = self.resources.clone();
        let worker_url = requested_url.to_string();
        let fetch_url = worker_url.clone();
        let url_for_result = requested_url.clone();
        let spawned = thread::Builder::new()
            .name("zip-navigate".to_owned())
            .spawn(move || {
                let result = fetch_document(&resources, &fetch_url);
                let _ = sender.send(FinishedFetch {
                    page: page_id,
                    navigation,
                    url: url_for_result,
                    result,
                });
            });
        if spawned.is_err() {
            return Err(EngineError::NetworkError {
                url: worker_url,
                message: "cannot start the navigation worker".to_owned(),
            });
        }
        self.begin_navigation(page_id, navigation, requested_url);
        Ok(navigation)
    }

    /// Sets the page to `Loading` and queues the first two navigation events.
    fn begin_navigation(&mut self, page_id: PageId, navigation: NavigationId, url: Arc<str>) {
        if let Some(page) = self.pages.get_mut(&page_id) {
            page.lifecycle = DocumentLifecycle::Loading;
            page.navigation_error = None;
            page.navigation_started = Some(std::time::Instant::now());
            *page.metrics.borrow_mut() = PageMetrics::default();
        }
        self.events.push_back(EngineEvent::NavigationStarted {
            page: page_id,
            navigation,
            url,
        });
        self.events.push_back(EngineEvent::LifecycleChanged {
            page: page_id,
            lifecycle: DocumentLifecycle::Loading,
        });
    }

    /// Installs a loaded document and queues the remaining navigation events.
    fn apply_loaded(&mut self, page_id: PageId, navigation: NavigationId, loaded: LoadedDocument) {
        let url = loaded.url;
        if let Some(page) = self.pages.get_mut(&page_id) {
            page.close_script_realm();
            page.title = loaded.document.title();
            page.document = Some(loaded.document);
            page.clear_image_cache();
            page.url = Some(url.clone());
            page.commit_navigation(url.clone());
            page.navigation_error = None;
            page.lifecycle = DocumentLifecycle::Interactive;
            page.run_navigation_scripts();
            let started = page.navigation_started.take();
            let mut metrics = page.metrics.borrow_mut();
            metrics.parse_us = loaded.parse_us;
            if let Some(started) = started {
                metrics.navigation_us = elapsed_us(started.elapsed());
            }
        }
        self.events.push_back(EngineEvent::NavigationCommitted {
            page: page_id,
            navigation,
            url: url.clone(),
        });
        self.events.push_back(EngineEvent::LifecycleChanged {
            page: page_id,
            lifecycle: DocumentLifecycle::Interactive,
        });
        if let Some(page) = self.pages.get_mut(&page_id) {
            page.lifecycle = DocumentLifecycle::Complete;
        }
        self.events.push_back(EngineEvent::LifecycleChanged {
            page: page_id,
            lifecycle: DocumentLifecycle::Complete,
        });
        self.events.push_back(EngineEvent::NavigationFinished {
            page: page_id,
            navigation,
            url,
        });
    }

    /// Moves finished network navigations into the page state and event queue.
    pub(super) fn collect_finished(&mut self) {
        loop {
            let finished = match self.deferred_fetches.pop_front() {
                Some(finished) => finished,
                None => match self.fetch_receiver.try_recv() {
                    Ok(finished) => finished,
                    Err(_) => break,
                },
            };
            if let Err(finished) = self.try_apply_finished(finished) {
                self.deferred_fetches.push_front(finished);
                break;
            }
        }
        self.collect_reloads();
    }

    /// Moves finished network reloads into the page state and event queue.
    fn collect_reloads(&mut self) {
        let page_ids: Vec<PageId> = self.pages.keys().copied().collect();
        for page_id in page_ids {
            let Some(result) = self
                .pages
                .get_mut(&page_id)
                .and_then(Page::take_reload_result)
            else {
                continue;
            };
            if self.events.len().saturating_add(1) > self.config.max_events {
                self.deferred_reloads.push_back((page_id, result));
                continue;
            }
            self.apply_reload(page_id, result);
        }
        while let Some((page_id, result)) = self.deferred_reloads.pop_front() {
            if !self.pages.contains_key(&page_id) {
                continue;
            }
            if self.events.len().saturating_add(1) > self.config.max_events {
                self.deferred_reloads.push_front((page_id, result));
                break;
            }
            self.apply_reload(page_id, result);
        }
    }

    /// Installs the result of one finished network reload.
    fn apply_reload(&mut self, page_id: PageId, result: Result<LoadedDocument, EngineError>) {
        let lifecycle = match result {
            Ok(loaded) => {
                if let Some(page) = self.pages.get_mut(&page_id) {
                    page.close_script_realm();
                    page.title = loaded.document.title();
                    page.document = Some(loaded.document);
                    page.clear_image_cache();
                    page.url = Some(loaded.url);
                    page.navigation_error = None;
                    page.run_navigation_scripts();
                    page.lifecycle = DocumentLifecycle::Complete;
                    page.metrics.borrow_mut().parse_us = loaded.parse_us;
                }
                DocumentLifecycle::Complete
            }
            Err(error) => {
                let message = error.to_string();
                if let Some(page) = self.pages.get_mut(&page_id) {
                    page.navigation_error = Some(message);
                    let restored = if page.document.is_some() {
                        DocumentLifecycle::Complete
                    } else {
                        DocumentLifecycle::Empty
                    };
                    page.lifecycle = restored;
                    restored
                } else {
                    DocumentLifecycle::Empty
                }
            }
        };
        self.events.push_back(EngineEvent::LifecycleChanged {
            page: page_id,
            lifecycle,
        });
    }

    /// Applies one finished navigation when the event queue has room.
    fn try_apply_finished(&mut self, finished: FinishedFetch) -> Result<(), FinishedFetch> {
        if !self.pages.contains_key(&finished.page) {
            return Ok(());
        }
        let needed = match &finished.result {
            Ok(_) => 4,
            Err(_) => 2,
        };
        if self.events.len().saturating_add(needed) > self.config.max_events {
            return Err(finished);
        }
        match finished.result {
            Ok(loaded) => self.apply_loaded(finished.page, finished.navigation, loaded),
            Err(error) => {
                let message = error.to_string();
                let lifecycle = if let Some(page) = self.pages.get_mut(&finished.page) {
                    page.navigation_error = Some(message.clone());
                    let restored = if page.document.is_some() {
                        DocumentLifecycle::Complete
                    } else {
                        DocumentLifecycle::Empty
                    };
                    page.lifecycle = restored;
                    restored
                } else {
                    DocumentLifecycle::Empty
                };
                self.events.push_back(EngineEvent::LifecycleChanged {
                    page: finished.page,
                    lifecycle,
                });
                self.events.push_back(EngineEvent::NavigationFailed {
                    page: finished.page,
                    navigation: finished.navigation,
                    url: finished.url,
                    message,
                });
            }
        }
        Ok(())
    }

    fn record_closed(&mut self, page_id: PageId) {
        if self.closed.len() == CLOSED_LIMIT {
            self.closed.pop_front();
        }
        self.closed.push_back(page_id);
    }

    fn ensure_event_capacity(&self, additional: usize) -> Result<(), EngineError> {
        if self.events.len().saturating_add(additional) > self.config.max_events {
            return Err(EngineError::EventQueueFull {
                limit: self.config.max_events,
            });
        }
        Ok(())
    }

    fn ensure_capacity_after_discard(
        &self,
        pages: &[PageId],
        additional: usize,
    ) -> Result<(), EngineError> {
        let discarded = self
            .events
            .iter()
            .filter(|event| pages.contains(&event.page()))
            .count();
        let remaining = self.events.len().saturating_sub(discarded);
        if remaining.saturating_add(additional) > self.config.max_events {
            return Err(EngineError::EventQueueFull {
                limit: self.config.max_events,
            });
        }
        Ok(())
    }

    fn discard_events_for_page(&mut self, page_id: PageId) {
        self.events.retain(|event| event.page() != page_id);
    }
}

impl Default for Engine {
    fn default() -> Self {
        Self::new(EngineConfig::default())
    }
}

impl Drop for Engine {
    fn drop(&mut self) {
        self.shutdown();
    }
}
