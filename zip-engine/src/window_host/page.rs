//! The page side of the window bridge: it applies the writes of a closed realm.

use super::{
    ColorPickerHost, FORM_LIMIT, REQUEST_LIMIT, Taken, VirtualKeyboardHost, WINDOW_LIMIT,
    WindowSlot, Write,
};
use crate::ids::PageId;
use crate::page::Page;
use std::sync::Arc;

impl Page {
    /// Returns a handle to the `EyeDropper` color picker queue of this page.
    ///
    /// The handle shares the bounded queue with the page and its realm
    /// bridge, so a host that drives a realm on the same thread can answer a
    /// picker request while the realm holds the page. The handle carries only
    /// plain identifiers and `#rrggbb` strings.
    #[must_use]
    pub fn color_picker_host(&self) -> ColorPickerHost {
        self.color_picker.clone()
    }

    /// Returns a handle to the virtual keyboard state of this page.
    ///
    /// The handle shares the state with the page and its realm bridge, so a
    /// host that drives a realm on the same thread can enable a headless
    /// keyboard and change its geometry while the realm holds the page. The
    /// handle carries only plain numbers and booleans.
    #[must_use]
    pub fn virtual_keyboard_host(&self) -> VirtualKeyboardHost {
        self.virtual_keyboard.clone()
    }

    /// Takes the `EyeDropper` color picker requests that the realm made.
    ///
    /// A realm cannot show a screen sampler, so `EyeDropper.open()` notes a
    /// request with an identifier. A host that can sample a color reads them
    /// here and answers through [`Page::complete_color_picker`]. A page with
    /// no open realm has no request, and a page keeps at most 16 open
    /// requests at once.
    #[must_use]
    pub fn take_color_picker_requests(&self) -> Vec<u64> {
        self.color_picker.take_requests()
    }

    /// Takes the color picker requests that `EyeDropper.open()` dismissed.
    ///
    /// These are the aborted requests of the realm, so the host can close a
    /// picker it already opened. The page keeps at most 16 of them.
    #[must_use]
    pub fn take_color_picker_dismissals(&self) -> Vec<u64> {
        self.color_picker.take_dismissals()
    }

    /// Takes the oldest color picker request that the host has not seen yet.
    #[must_use]
    pub fn next_color_picker_request(&self) -> Option<u64> {
        self.color_picker.next_request()
    }

    /// Takes the oldest color picker request that the page dismissed.
    #[must_use]
    pub fn next_color_picker_dismissal(&self) -> Option<u64> {
        self.color_picker.next_dismissal()
    }

    /// Completes one open color picker request of the realm.
    ///
    /// `color` is the picked `#rrggbb` value, or `None` when the user
    /// dismissed the picker. Returns `false` when the request is unknown or
    /// was already dismissed; the realm then ignores the answer.
    pub fn complete_color_picker(&self, request: u64, color: Option<&str>) -> bool {
        self.color_picker.complete(request, color)
    }

    /// Applies the window and history writes of the open realm.
    ///
    /// A persistent realm keeps its bridge between calls, so the bridge stays
    /// on the page and only its pending writes are taken here. Closing the
    /// realm drops the bridge.
    pub(crate) fn apply_window_writes(&mut self) {
        let Some(bridge) = self.window_host.clone() else {
            return;
        };
        let taken = bridge.take();
        let Taken {
            writes,
            requests,
            submissions,
            navigation,
            name,
            windows,
            next_proxy,
        } = taken;
        if !name.is_empty() {
            self.window_name = Some(name);
        }
        self.windows = windows;
        self.next_window_id = next_proxy;
        for write in writes {
            match write {
                Write::Push { url, state } => self.apply_history_write(url, state, false),
                Write::Replace { url, state } => self.apply_history_write(url, state, true),
                Write::Go(delta) => {
                    let _ = self.go_history(delta);
                    // The realm dispatched its own `popstate` from its entry
                    // list. A payload would open a second event for one move.
                    self.pending_popstate = None;
                }
            }
        }
        if !requests.is_empty() {
            self.window_requests.extend(requests);
            let excess = self.window_requests.len().saturating_sub(REQUEST_LIMIT);
            self.window_requests.drain(0..excess);
        }
        if let Some(url) = navigation {
            self.pending_navigation = Some(url);
        }
        if !submissions.is_empty() {
            self.form_submissions.extend(submissions);
            let excess = self.form_submissions.len().saturating_sub(FORM_LIMIT);
            self.form_submissions.drain(0..excess);
        }
    }

    /// Links the proxy a script got from `window.open` to the page the engine opened.
    pub(crate) fn attach_window(&mut self, proxy: u64, page: PageId) {
        if let Some(slot) = self.windows.iter_mut().find(|slot| slot.proxy == proxy) {
            slot.page = Some(page);
            slot.closed = false;
            return;
        }
        self.windows.push(WindowSlot {
            proxy,
            page: Some(page),
            closed: false,
        });
        let excess = self.windows.len().saturating_sub(WINDOW_LIMIT);
        self.windows.drain(0..excess);
    }

    /// Marks the proxy of one window closed, because its page closed or could not open.
    pub(crate) fn close_window(&mut self, proxy: u64) {
        if let Some(slot) = self.windows.iter_mut().find(|slot| slot.proxy == proxy) {
            slot.closed = true;
        }
    }

    /// Marks the proxy that points to `page` closed when that page closes.
    pub(crate) fn mark_opened_page_closed(&mut self, page: PageId) {
        for slot in &mut self.windows {
            if slot.page == Some(page) {
                slot.closed = true;
            }
        }
    }

    /// Applies one `pushState` or `replaceState` of a closed realm.
    fn apply_history_write(&mut self, url: Option<Arc<str>>, state: Option<String>, replace: bool) {
        let target = url
            .map(|url| url.to_string())
            .or_else(|| self.url.as_deref().map(str::to_owned));
        let Some(target) = target else {
            // A page with no address cannot gain a history entry.
            return;
        };
        let outcome = if replace {
            self.replace_history_state(&target, state)
        } else {
            self.push_history_state(&target, state)
        };
        let _ = outcome;
    }
}
