//! Window, frame and history operations of the engine.

use super::{Engine, PageConfig};
use crate::error::EngineError;
use crate::ids::{ContextId, PageId};
use crate::page::Page;
use crate::url::prepare_navigation;

impl Engine {
    /// Opens a page in the same context and navigates it.
    ///
    /// This is the engine side of `window.open`. It accepts the same URLs as
    /// [`Engine::navigate`]: `about:blank`, `data:text/html` and `blob:`.
    /// The new page notes its opener and its target name, and the host owns its
    /// lifecycle. A name that an open page of the same context already has
    /// reuses that page and navigates it, as `window.open` does. A reserved
    /// name such as `_blank` always makes a new page and gives it no name. The
    /// call is atomic: a failed navigation closes the page it created.
    pub fn open_window(
        &mut self,
        opener: PageId,
        url: &str,
        name: Option<&str>,
    ) -> Result<PageId, EngineError> {
        if self.shutdown {
            return Err(EngineError::Shutdown);
        }
        let (context_id, viewport, blobs) = {
            let page = self
                .pages
                .get(&opener)
                .ok_or(EngineError::UnknownPage(opener))?;
            (page.context_id, page.viewport, page.blobs.clone())
        };
        let target = if url.is_empty() { "about:blank" } else { url };
        prepare_navigation(target, &blobs)?;
        // Only the four target keywords are reserved. Any other name that
        // starts with `_`, such as `_current`, names a window.
        let name = name.filter(|name| !name.is_empty() && !is_reserved_target(name));
        if let Some(page_id) = self.named_window(context_id, name) {
            // A navigation of an existing page queues six events.
            self.ensure_event_capacity(6)?;
            self.navigate(page_id, target)?;
            return Ok(page_id);
        }
        // One `PageCreated` event and the six events of a full navigation.
        self.ensure_event_capacity(7)?;
        let page_id = self.create_page(context_id, PageConfig { viewport })?;
        if let Some(page) = self.pages.get_mut(&page_id) {
            page.opener = Some(opener);
            page.window_name = name.map(str::to_owned);
            // A window opened by a page reads the object URLs of that page.
            page.blobs = blobs;
        }
        if let Err(error) = self.navigate(page_id, target) {
            let _ = self.close_page(page_id);
            return Err(error);
        }
        Ok(page_id)
    }

    /// Opens the windows that a script of `page` asked for with `window.open`.
    ///
    /// The engine drains the requests of the page and opens each one through
    /// [`Engine::open_window`]. The page links the proxy it gave the script to
    /// the opened page, so a later `closed` read follows [`Engine::close_page`].
    /// A request that the engine cannot open marks its proxy closed. Returns
    /// the opened page identifiers in request order.
    pub fn open_window_requests(&mut self, page: PageId) -> Result<Vec<PageId>, EngineError> {
        if self.shutdown {
            return Err(EngineError::Shutdown);
        }
        let requests = self.page_mut(page)?.take_window_requests();
        let mut opened = Vec::with_capacity(requests.len());
        for request in requests {
            let url = request.url.as_deref().unwrap_or("");
            let name = if request.target.is_empty() {
                None
            } else {
                Some(request.target.as_str())
            };
            match self.open_window(page, url, name) {
                Ok(window) => {
                    self.page_mut(page)?.attach_window(request.id, window);
                    opened.push(window);
                }
                Err(_) => self.page_mut(page)?.close_window(request.id),
            }
        }
        Ok(opened)
    }

    /// Opens a frame under a page and navigates it.
    ///
    /// This is the engine side of a child browsing context. A frame is a page
    /// of the same context, so it has its own document and its own history; the
    /// parent counts it in [`Page::frame_count`] and lists it in
    /// [`Page::frame_ids`]. The call is atomic: a failed navigation closes the
    /// frame it created.
    pub fn open_frame(&mut self, parent: PageId, url: &str) -> Result<PageId, EngineError> {
        if self.shutdown {
            return Err(EngineError::Shutdown);
        }
        let (context_id, viewport, blobs) = {
            let page = self
                .pages
                .get(&parent)
                .ok_or(EngineError::UnknownPage(parent))?;
            (page.context_id, page.viewport, page.blobs.clone())
        };
        let target = if url.is_empty() { "about:blank" } else { url };
        prepare_navigation(target, &blobs)?;
        // One `PageCreated` event and the six events of a full navigation.
        self.ensure_event_capacity(7)?;
        let page_id = self.create_page(context_id, PageConfig { viewport })?;
        if let Some(page) = self.pages.get_mut(&page_id) {
            page.parent_frame = Some(parent);
            // A frame reads the object URLs of the page that holds it.
            page.blobs = blobs;
        }
        if let Some(page) = self.pages.get_mut(&parent) {
            page.frames.push(page_id);
        }
        if let Err(error) = self.navigate(page_id, target) {
            let _ = self.close_page(page_id);
            return Err(error);
        }
        Ok(page_id)
    }

    fn named_window(&self, context_id: ContextId, name: Option<&str>) -> Option<PageId> {
        let name = name?;
        self.pages
            .values()
            .find(|page| page.context_id == context_id && page.window_name() == Some(name))
            .map(Page::id)
    }

    pub(super) fn detach_frame(&mut self, parent: Option<PageId>, page_id: PageId) {
        let Some(parent) = parent else {
            return;
        };
        if let Some(page) = self.pages.get_mut(&parent) {
            page.frames.retain(|frame| *frame != page_id);
        }
    }
}

/// Reports whether a target name is one of the four browsing context keywords.
///
/// A name that starts with `_` but is not one of them, such as `_current`,
/// names a window like any other name and is case-sensitive.
fn is_reserved_target(name: &str) -> bool {
    matches!(
        name.to_ascii_lowercase().as_str(),
        "_blank" | "_self" | "_parent" | "_top"
    )
}
