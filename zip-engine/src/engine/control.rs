//! History, viewport and event control of the engine.

use super::Engine;
use crate::error::EngineError;
use crate::event::EngineEvent;
use crate::history::HistoryEntry;
use crate::ids::PageId;
use crate::page::{FontKind, Page};
use zip_base::ViewportSize;

impl Engine {
    /// Moves a page through its session history.
    ///
    /// This is the engine side of `history.go`. It returns the new entry, or
    /// `None` when the move changes nothing. `0` reloads the current entry and
    /// leaves no `popstate`. The page records the `popstate` payload that
    /// [`Engine::take_popstate`] returns.
    pub fn go_history(
        &mut self,
        page_id: PageId,
        delta: isize,
    ) -> Result<Option<HistoryEntry>, EngineError> {
        if self.shutdown {
            return Err(EngineError::Shutdown);
        }
        Ok(self.page_mut(page_id)?.go_history(delta))
    }

    /// Goes back one entry of a page. Shorthand for [`Engine::go_history`]
    /// with `-1`.
    pub fn go_back(&mut self, page_id: PageId) -> Result<Option<HistoryEntry>, EngineError> {
        self.go_history(page_id, -1)
    }

    /// Goes forward one entry of a page. Shorthand for [`Engine::go_history`]
    /// with `1`.
    pub fn go_forward(&mut self, page_id: PageId) -> Result<Option<HistoryEntry>, EngineError> {
        self.go_history(page_id, 1)
    }

    /// Takes the `popstate` payload of a page, when one is pending.
    ///
    /// The engine records the payload and does not dispatch it, because page
    /// events belong to the `zip-js` realm. The host dispatches a
    /// `PopStateEvent` with the entry state in a task of its own event loop,
    /// then reads the new URL from the page.
    pub fn take_popstate(&mut self, page_id: PageId) -> Result<Option<HistoryEntry>, EngineError> {
        if self.shutdown {
            return Err(EngineError::Shutdown);
        }
        Ok(self.page_mut(page_id)?.take_popstate())
    }

    /// Returns `true` when `page_id` was a page that this engine closed.
    ///
    /// An open page gives `false`. The engine remembers the last 256 closed
    /// identifiers, because a script keeps the handle of a window it closed.
    #[must_use]
    pub fn is_page_closed(&self, page_id: PageId) -> bool {
        self.closed.iter().any(|closed| *closed == page_id)
    }

    /// Changes a page viewport. Queues an event only when the size changes.
    pub fn set_viewport(
        &mut self,
        page_id: PageId,
        viewport: ViewportSize,
    ) -> Result<(), EngineError> {
        if self.shutdown {
            return Err(EngineError::Shutdown);
        }
        let current = self
            .pages
            .get(&page_id)
            .ok_or(EngineError::UnknownPage(page_id))?
            .viewport;
        if current == viewport {
            return Ok(());
        }
        self.ensure_event_capacity(1)?;
        let page = self
            .pages
            .get_mut(&page_id)
            .ok_or(EngineError::UnknownPage(page_id))?;
        page.viewport = viewport;
        self.events.push_back(EngineEvent::ViewportChanged {
            page: page_id,
            viewport,
        });
        Ok(())
    }

    /// Sets the device pixel ratio used to paint a page.
    ///
    /// The viewport stays in CSS pixels and the rendered image grows by the
    /// ratio. Returns `false` when the ratio is not finite or outside 0.5 to
    /// 4.0, which leaves the page unchanged.
    pub fn set_device_scale(&mut self, page_id: PageId, scale: f32) -> Result<bool, EngineError> {
        if self.shutdown {
            return Err(EngineError::Shutdown);
        }
        Ok(self.page_mut(page_id)?.set_device_scale(scale))
    }

    /// Sets the default font of a page from a font file.
    ///
    /// The bytes must be a TrueType or OpenType file. Text of the page that
    /// names no font, and any generic family, draws with this font instead of
    /// the synthetic Ahem squares. Returns `false` when the bytes do not
    /// parse, which leaves the page unchanged.
    pub fn set_default_font(&mut self, page_id: PageId, data: &[u8]) -> Result<bool, EngineError> {
        self.set_font(page_id, FontKind::Regular, data)
    }

    /// Registers a font file on a page for one role.
    ///
    /// The bytes must be a TrueType or OpenType file. A regular, bold, italic
    /// or bold italic face draws the default font of the page at that weight
    /// and style; a fallback face draws each character that the selected face
    /// has no glyph for. Returns `false` when the bytes do not parse, which
    /// leaves the page unchanged.
    pub fn set_font(
        &mut self,
        page_id: PageId,
        kind: FontKind,
        data: &[u8],
    ) -> Result<bool, EngineError> {
        if self.shutdown {
            return Err(EngineError::Shutdown);
        }
        Ok(self.page_mut(page_id)?.set_font(kind, data))
    }

    /// Registers a font file on a page under a family name.
    pub fn add_font_family(
        &mut self,
        page_id: PageId,
        family: &str,
        data: &[u8],
    ) -> Result<bool, EngineError> {
        if self.shutdown {
            return Err(EngineError::Shutdown);
        }
        Ok(self.page_mut(page_id)?.add_font_family(family, data))
    }

    /// Runs one bounded turn of the live script realm of a page.
    ///
    /// Timers whose delay passed run, finished network responses settle and
    /// their microtasks run, at most 64 timer callbacks per turn. The document
    /// changes reach the page. Returns `true` when the turn did any work, so
    /// the host knows to copy a new frame. Finished navigations are applied
    /// first, as [`Engine::next_event`] does.
    pub fn tick_page(&mut self, page_id: PageId) -> Result<bool, EngineError> {
        if self.shutdown {
            return Err(EngineError::Shutdown);
        }
        self.collect_finished();
        let work = self.page_mut(page_id)?.run_pending_scripts();
        self.apply_pending_navigation(page_id);
        Ok(work)
    }

    /// Sends a pointer move at `(x, y)` in CSS pixels of the page viewport.
    pub fn pointer_move(&mut self, page_id: PageId, x: f32, y: f32) -> Result<bool, EngineError> {
        if self.shutdown {
            return Err(EngineError::Shutdown);
        }
        let work = self.page_mut(page_id)?.pointer_input("mousemove", x, y, 0);
        self.apply_pending_navigation(page_id);
        Ok(work)
    }

    /// Sends a pointer press at `(x, y)` in CSS pixels of the page viewport.
    pub fn pointer_press(
        &mut self,
        page_id: PageId,
        x: f32,
        y: f32,
        button: i32,
    ) -> Result<bool, EngineError> {
        if self.shutdown {
            return Err(EngineError::Shutdown);
        }
        let work = self.page_mut(page_id)?.pointer_press(x, y, button);
        self.apply_pending_navigation(page_id);
        Ok(work)
    }

    /// Sends a pointer release at `(x, y)` in CSS pixels of the page viewport.
    pub fn pointer_release(
        &mut self,
        page_id: PageId,
        x: f32,
        y: f32,
        button: i32,
    ) -> Result<bool, EngineError> {
        if self.shutdown {
            return Err(EngineError::Shutdown);
        }
        let work = self.page_mut(page_id)?.pointer_release(x, y, button);
        self.apply_pending_navigation(page_id);
        Ok(work)
    }

    /// Sends a key press with a DOM key name and code.
    pub fn key_press(
        &mut self,
        page_id: PageId,
        key: &str,
        code: &str,
        repeat: bool,
    ) -> Result<bool, EngineError> {
        if self.shutdown {
            return Err(EngineError::Shutdown);
        }
        let work = self
            .page_mut(page_id)?
            .key_input("keydown", key, code, repeat);
        self.apply_pending_navigation(page_id);
        Ok(work)
    }

    /// Sends a key release with a DOM key name and code.
    pub fn key_release(
        &mut self,
        page_id: PageId,
        key: &str,
        code: &str,
    ) -> Result<bool, EngineError> {
        if self.shutdown {
            return Err(EngineError::Shutdown);
        }
        let work = self.page_mut(page_id)?.key_input("keyup", key, code, false);
        self.apply_pending_navigation(page_id);
        Ok(work)
    }

    /// Loads the cross-document navigation that the live realm committed.
    fn apply_pending_navigation(&mut self, page_id: PageId) {
        let url = self
            .pages
            .get_mut(&page_id)
            .and_then(|page| page.pending_navigation.take());
        if let Some(url) = url {
            let _ = self.navigate(page_id, &url);
        }
    }

    /// Removes and returns the oldest queued event.
    ///
    /// Calls [`Engine::navigate`](crate::Engine::navigate) workers that
    /// finished since the last poll are applied first, so their events appear
    /// here in order.
    pub fn next_event(&mut self) -> Option<EngineEvent> {
        self.collect_finished();
        self.events.pop_front()
    }

    /// Closes all contexts and pages and discards pending events.
    ///
    /// This method is idempotent. After it runs, every fallible operation
    /// returns [`EngineError::Shutdown`].
    pub fn shutdown(&mut self) {
        if self.shutdown {
            return;
        }
        self.shutdown = true;
        self.pages.clear();
        self.contexts.clear();
        self.events.clear();
        self.closed.clear();
        self.deferred_fetches.clear();
        self.deferred_reloads.clear();
    }

    /// Returns `true` after [`Engine::shutdown`] ran.
    pub fn is_shutdown(&self) -> bool {
        self.shutdown
    }

    pub(super) fn page_mut(&mut self, page_id: PageId) -> Result<&mut Page, EngineError> {
        self.pages
            .get_mut(&page_id)
            .ok_or(EngineError::UnknownPage(page_id))
    }
}
