//! The `WindowHost` bridge: the realm reads and writes the page window here.

use super::{
    Entry, FORM_LIMIT, FormSubmission, REQUEST_LIMIT, WINDOW_LIMIT, WindowBridge, WindowRequest,
    WindowSlot, Write,
};
use crate::history::HISTORY_LIMIT;
use zip_js::{WindowError, WindowHost};

impl WindowHost for WindowBridge {
    fn history_length(&self) -> usize {
        self.lock().entries.len()
    }

    fn history_state(&self) -> Option<String> {
        let state = self.lock();
        state
            .entries
            .get(state.current)
            .and_then(|entry| entry.state.clone())
    }

    fn push_state(&self, state: Option<&str>, url: Option<&str>) -> Result<(), WindowError> {
        let mut guard = self.lock();
        let resolved = Self::resolve(&guard, url)?;
        let current = guard.current;
        guard.entries.truncate(current + 1);
        guard.entries.push(Entry {
            url: resolved.clone(),
            state: state.map(str::to_owned),
        });
        while guard.entries.len() > HISTORY_LIMIT {
            guard.entries.remove(0);
        }
        guard.current = guard.entries.len() - 1;
        guard.writes.push(Write::Push {
            url: resolved,
            state: state.map(str::to_owned),
        });
        Ok(())
    }

    fn replace_state(&self, state: Option<&str>, url: Option<&str>) -> Result<(), WindowError> {
        let mut guard = self.lock();
        let resolved = Self::resolve(&guard, url)?;
        let current = guard.current;
        if let Some(entry) = guard.entries.get_mut(current) {
            entry.url = resolved.clone().or_else(|| entry.url.clone());
            entry.state = state.map(str::to_owned);
        }
        guard.writes.push(Write::Replace {
            url: resolved,
            state: state.map(str::to_owned),
        });
        Ok(())
    }

    fn go_history(&self, delta: i64) -> bool {
        let mut guard = self.lock();
        if delta == 0 {
            guard.writes.push(Write::Go(0));
            return true;
        }
        let target = guard.current as i64 + delta;
        if target < 0 || target as usize >= guard.entries.len() {
            return false;
        }
        guard.current = target as usize;
        guard
            .writes
            .push(Write::Go(isize::try_from(delta).unwrap_or(0)));
        true
    }

    fn request_navigation(&self, url: &str) -> bool {
        self.lock().navigation = Some(url.to_owned());
        true
    }

    fn frame_count(&self) -> usize {
        self.lock().frames
    }

    fn window_name(&self) -> String {
        self.lock().name.clone()
    }

    fn set_window_name(&self, name: &str) {
        self.lock().name = name.to_owned();
    }

    fn opener(&self) -> Option<u64> {
        self.lock().opener
    }

    fn is_closed(&self, window: Option<u64>) -> bool {
        let state = self.lock();
        match window {
            // This page is open: the realm that asks is running in it.
            None => state.closed,
            Some(id) => {
                if state.opener == Some(id) {
                    return false;
                }
                state
                    .windows
                    .iter()
                    .find(|slot| slot.proxy == id)
                    .is_none_or(|slot| slot.closed)
            }
        }
    }

    fn close(&self, window: Option<u64>) {
        let mut state = self.lock();
        match window {
            None => state.closed = true,
            Some(id) => {
                if let Some(slot) = state.windows.iter_mut().find(|slot| slot.proxy == id) {
                    slot.closed = true;
                }
            }
        }
    }

    fn open(&self, url: Option<&str>, target: &str, features: &str) -> Option<u64> {
        let mut state = self.lock();
        let id = state.next_proxy;
        state.next_proxy = id.saturating_add(1);
        state.windows.push(WindowSlot {
            proxy: id,
            page: None,
            closed: false,
        });
        if state.windows.len() > WINDOW_LIMIT {
            state.windows.remove(0);
        }
        if state.requests.len() == REQUEST_LIMIT {
            state.requests.remove(0);
        }
        state.requests.push(WindowRequest {
            id,
            url: url.map(str::to_owned),
            target: target.to_owned(),
            features: features.to_owned(),
        });
        Some(id)
    }

    fn submit_form(
        &self,
        url: &str,
        method: &str,
        target: &str,
        enctype: &str,
        body: &str,
    ) -> bool {
        let mut state = self.lock();
        if state.submissions.len() >= FORM_LIMIT {
            state.submissions.remove(0);
        }
        state.submissions.push(FormSubmission::new(
            url.to_owned(),
            method.to_owned(),
            target.to_owned(),
            enctype.to_owned(),
            body.to_owned(),
        ));
        true
    }

    fn screens(&self) -> Vec<zip_js::WindowScreen> {
        self.manager.screens()
    }

    fn window_geometry(&self) -> Option<zip_js::WindowGeometry> {
        self.manager.window(self.page)
    }

    fn set_window_geometry(&self, geometry: &zip_js::WindowGeometry) {
        self.manager.set_window(self.page, geometry.clone());
    }

    fn set_app_badge(&self, contents: Option<u64>) {
        self.badge.set(contents);
    }

    fn clear_app_badge(&self) {
        self.badge.clear();
    }

    fn open_color_picker(&self) -> Option<u64> {
        self.picker.open()
    }

    fn dismiss_color_picker(&self, id: u64) {
        self.picker.dismiss(id);
    }

    fn take_color_picker_result(&self) -> Option<(u64, Option<String>)> {
        self.picker.pop_completed()
    }

    fn virtual_keyboard_show(&self) {
        self.keyboard.show();
    }

    fn virtual_keyboard_hide(&self) {
        self.keyboard.hide();
    }

    fn virtual_keyboard_visible(&self) -> bool {
        self.keyboard.is_visible()
    }

    fn virtual_keyboard_rect(&self) -> (f64, f64, f64, f64) {
        self.keyboard.rect()
    }

    fn virtual_keyboard_overlays_content(&self) -> bool {
        self.keyboard.overlays_content()
    }

    fn set_virtual_keyboard_overlays_content(&self, value: bool) {
        self.keyboard.set_overlays_content(value);
    }

    fn virtual_keyboard_generation(&self) -> u64 {
        self.keyboard.generation()
    }
}
