//! The window and session-history bridge between a page and its realm.
//!
//! `zip-js` declares `WindowHost`, and a realm asks it for every `window.name`,
//! `window.length`, `window.open` and `window.history` read and write. The host
//! lives here, because a window and its history belong to the engine: a page
//! installs a bridge when it opens a realm and takes it back when the realm
//! closes. A `window.open` call gets a proxy identifier at once and notes a
//! request; `Engine::open_window_requests` opens the page and links the proxy
//! to it, so a later `closed` read follows the page.
//!
//! A write the realm makes (`pushState`, `replaceState`, `history.go`) reaches
//! the page when the realm closes, because the realm borrows the document and
//! the page cannot change under it. A traversal that a script makes dispatches
//! its own `popstate` in the realm, so the page drops the payload that
//! [`Page::go_history`] would leave for a host.

use crate::history::resolve_history_url;
use crate::ids::PageId;
use crate::page::Page;
use std::sync::{Arc, Mutex};
use zip_js::WindowError;

mod badge;
mod host;
mod keyboard;
mod page;
mod picker;
mod window_manager;

pub use badge::{AppBadge, AppBadgeHost};
pub use keyboard::VirtualKeyboardHost;
pub use picker::ColorPickerHost;
pub use window_manager::WindowManagerHost;

/// The number of `window.open` requests one bridge keeps for its host.
const REQUEST_LIMIT: usize = 16;

/// The number of opened windows a page tracks for `closed` reads.
const WINDOW_LIMIT: usize = 32;

/// The number of form submissions a page keeps for its host.
const FORM_LIMIT: usize = 16;

/// The number of open color picker requests one bridge keeps at once.
const PICKER_LIMIT: usize = 16;

/// A form submission that a page script asked for.
///
/// A realm builds the entry list but cannot navigate the page, so
/// `form.submit()` and `form.requestSubmit()` note the request here. The page
/// keeps the requests, and [`Page::take_form_submissions`] gives them to a
/// host that can send them.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct FormSubmission {
    /// The absolute address of the submission, with the query of a `GET`.
    pub url: String,
    /// The method, `get` or `post`.
    pub method: String,
    /// The target name as the form wrote it, or an empty string.
    pub target: String,
    /// The encoding name, such as `application/x-www-form-urlencoded`.
    pub enctype: String,
    /// The urlencoded entry list, empty when the form has no entry.
    pub body: String,
    /// The entries of `body`, in order, with each name and value decoded.
    pub entries: Vec<(String, String)>,
}

impl FormSubmission {
    /// Builds one submission from the strings a realm reports.
    fn new(url: String, method: String, target: String, enctype: String, body: String) -> Self {
        let entries = decode_entries(&body);
        Self {
            url,
            method,
            target,
            enctype,
            body,
            entries,
        }
    }
}

/// Splits a urlencoded entry list into decoded name/value pairs.
fn decode_entries(body: &str) -> Vec<(String, String)> {
    let mut entries = Vec::new();
    for field in body.split('&') {
        if field.is_empty() {
            continue;
        }
        let (name, value) = field.split_once('=').unwrap_or((field, ""));
        entries.push((decode_component(name), decode_component(value)));
    }
    entries
}

/// Decodes one urlencoded component: `+` is a space and `%XX` is a byte.
///
/// A malformed escape stays as it is, and a byte sequence that is not UTF-8
/// becomes the replacement character, because the realm always sends text.
fn decode_component(text: &str) -> String {
    let bytes = text.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut index = 0;
    while index < bytes.len() {
        match bytes[index] {
            b'+' => {
                out.push(b' ');
                index += 1;
            }
            b'%' if index + 2 < bytes.len() => {
                let high = (bytes[index + 1] as char).to_digit(16);
                let low = (bytes[index + 2] as char).to_digit(16);
                match (high, low) {
                    (Some(high), Some(low)) => {
                        out.push((high * 16 + low) as u8);
                        index += 3;
                    }
                    _ => {
                        out.push(bytes[index]);
                        index += 1;
                    }
                }
            }
            byte => {
                out.push(byte);
                index += 1;
            }
        }
    }
    String::from_utf8_lossy(&out).into_owned()
}

/// One window that a page script opened or asked to open.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) struct WindowSlot {
    /// The proxy identifier that `window.open` gave the script.
    pub proxy: u64,
    /// The page the engine opened for the proxy, when one did.
    pub page: Option<PageId>,
    /// Whether the window is closed.
    pub closed: bool,
}

/// A window that a page script asked to open with `window.open`.
///
/// A realm cannot create a page, so it notes the request and gives the script
/// a proxy identifier at once. The page keeps the requests, and
/// [`Page::take_window_requests`] gives them to a host that can open a window.
/// `Engine::open_window_requests` does that and links the proxy to the page.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct WindowRequest {
    /// The proxy identifier the script got from `window.open`.
    pub id: u64,
    /// The URL the script asked for, or `None` for an empty document.
    pub url: Option<String>,
    /// The target name, as the script wrote it.
    pub target: String,
    /// The features string, as the script wrote it.
    pub features: String,
}

/// One entry of the history as the realm sees it.
#[derive(Clone, Debug)]
struct Entry {
    url: Option<Arc<str>>,
    state: Option<String>,
}

/// A write that the page applies when the realm closes.
#[derive(Debug)]
pub(crate) enum Write {
    Push {
        url: Option<Arc<str>>,
        state: Option<String>,
    },
    Replace {
        url: Option<Arc<str>>,
        state: Option<String>,
    },
    Go(isize),
}

/// The shared state of one page's window.
#[derive(Debug)]
struct State {
    entries: Vec<Entry>,
    current: usize,
    writes: Vec<Write>,
    requests: Vec<WindowRequest>,
    submissions: Vec<FormSubmission>,
    navigation: Option<String>,
    name: String,
    opener: Option<u64>,
    frames: usize,
    closed: bool,
    next_proxy: u64,
    windows: Vec<WindowSlot>,
}

/// The writes, requests and windows that the bridge collected.
pub(crate) struct Taken {
    writes: Vec<Write>,
    requests: Vec<WindowRequest>,
    submissions: Vec<FormSubmission>,
    navigation: Option<String>,
    name: String,
    windows: Vec<WindowSlot>,
    next_proxy: u64,
}

/// The window and session history of one page, shared with its realm.
#[derive(Debug)]
pub(crate) struct WindowBridge {
    state: Mutex<State>,
    picker: ColorPickerHost,
    keyboard: VirtualKeyboardHost,
    badge: AppBadgeHost,
    manager: WindowManagerHost,
    page: PageId,
}

impl WindowBridge {
    /// Builds the bridge of a page from its current state.
    ///
    /// The page history wins, so a page that the engine already navigated
    /// starts with its real length and its current state. A page with no entry
    /// starts with one empty entry, as `history.length` reports 1 in a browser.
    pub(crate) fn new(page: &Page) -> Self {
        let mut entries: Vec<Entry> = page
            .history
            .entries()
            .iter()
            .map(|entry| Entry {
                url: Some(entry.url.clone()),
                state: entry.state.as_ref().map(|state| state.to_string()),
            })
            .collect();
        if entries.is_empty() {
            entries.push(Entry {
                url: page.url.clone(),
                state: None,
            });
        }
        let current = page.history.index().min(entries.len() - 1);
        Self {
            state: Mutex::new(State {
                entries,
                current,
                writes: Vec::new(),
                requests: Vec::new(),
                submissions: Vec::new(),
                navigation: None,
                name: page.window_name.clone().unwrap_or_default(),
                opener: page.opener.map(|id| id.get()),
                frames: page.frame_count(),
                closed: false,
                next_proxy: page.next_window_id.max(1),
                windows: page.windows.clone(),
            }),
            picker: page.color_picker.clone(),
            keyboard: page.virtual_keyboard.clone(),
            badge: page.app_badge.clone(),
            manager: page.window_manager.clone(),
            page: page.id,
        }
    }

    /// Takes the writes, the window requests and the name of the realm.
    ///
    /// The page applies them in call order, so a `pushState` followed by a
    /// `history.go(-1)` behaves as the script saw it.
    pub(crate) fn take(&self) -> Taken {
        let mut state = self.lock();
        Taken {
            writes: std::mem::take(&mut state.writes),
            requests: std::mem::take(&mut state.requests),
            submissions: std::mem::take(&mut state.submissions),
            navigation: state.navigation.take(),
            name: state.name.clone(),
            windows: state.windows.clone(),
            next_proxy: state.next_proxy,
        }
    }

    /// Locks the state. A poisoned lock keeps the page alive with its last
    /// values, because a window read must not fail a script.
    fn lock(&self) -> std::sync::MutexGuard<'_, State> {
        match self.state.lock() {
            Ok(state) => state,
            Err(poisoned) => poisoned.into_inner(),
        }
    }

    /// Resolves one history URL against the current entry.
    ///
    /// A relative reference against no base, and a URL with another origin,
    /// are both a `SecurityError`, as the HTML standard says.
    fn resolve(state: &State, raw: Option<&str>) -> Result<Option<Arc<str>>, WindowError> {
        let Some(raw) = raw else {
            return Ok(None);
        };
        let base = state
            .entries
            .get(state.current)
            .and_then(|entry| entry.url.as_deref());
        // Every failure of a history URL is a `SecurityError` for the page.
        resolve_history_url(base, raw)
            .map(Some)
            .map_err(|_| WindowError::Security)
    }
}
