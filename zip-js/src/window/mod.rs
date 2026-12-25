//! The window object of a page: `window.open`, `window.close`, `window.name`,
//! `window.opener`, `window.closed`, `window.length` and the bridge behind them.
//!
//! The feature-module contract is in [`super`]. A window belongs to the host:
//! another page, its name and whether it is closed are state of the engine, not
//! of this crate. This module declares [`WindowHost`], a host installs one with
//! [`set_window_host`], and the bindings ask it for each read and write.
//!
//! With no host a page has no opener, no child window, a length of zero and a
//! name that stays empty, and `window.open` returns `null`. That is the state
//! of a page a harness runs with no window manager.
//!
//! A window a page opens is a proxy, not a realm: the engine owns its page and
//! its document, so this crate gives the reads that need no document. The
//! `document` of another window stays absent.

use crate::ScriptError;
use crate::bindings::{string, throw_dom_exception};
use std::cell::Cell;
use v8::{FunctionCallbackArguments, PinScope, ReturnValue, Value};

/// The error a host reports for a window or history call.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum WindowError {
    /// The URL is not same origin with the page. The binding throws
    /// `SecurityError`.
    Security,
    /// The host cannot do the call. The binding throws `NotSupportedError`.
    Unsupported,
}

/// One screen of the host, as the Window Management API reports it.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct WindowScreen {
    /// The screen identifier, stable while the screen stays connected.
    pub id: u64,
    /// The host label, such as the display name.
    pub label: String,
    /// The left edge in desktop pixels.
    pub left: i32,
    /// The top edge in desktop pixels.
    pub top: i32,
    /// The full width in pixels.
    pub width: u32,
    /// The full height in pixels.
    pub height: u32,
    /// The left edge of the available area.
    pub avail_left: i32,
    /// The top edge of the available area.
    pub avail_top: i32,
    /// The available width.
    pub avail_width: u32,
    /// The available height.
    pub avail_height: u32,
    /// Whether this is the primary screen.
    pub is_primary: bool,
    /// Whether this is an internal screen.
    pub is_internal: bool,
    /// The device pixel ratio of the screen.
    pub device_pixel_ratio: f64,
}

/// The bounds and state of one host window.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct WindowGeometry {
    /// The identifier of the screen that holds the window.
    pub screen_id: u64,
    /// The left edge in desktop pixels.
    pub left: i32,
    /// The top edge in desktop pixels.
    pub top: i32,
    /// The outer width of the window.
    pub outer_width: u32,
    /// The outer height of the window.
    pub outer_height: u32,
    /// The inner (viewport) width of the window.
    pub inner_width: u32,
    /// The inner (viewport) height of the window.
    pub inner_height: u32,
    /// Whether the window floats above the other windows.
    pub always_on_top: bool,
}

/// The windows and the session history that a host lends to a page realm.
///
/// Every method has a default, so a host implements only the calls it can
/// serve. The defaults describe a page with no window manager: no opener, no
/// child window and no history beyond its own entry.
pub trait WindowHost: Send + Sync {
    /// Returns the number of entries in the session history of the page.
    fn history_length(&self) -> usize {
        0
    }

    /// Returns the serialized state of the current entry, when it has one.
    fn history_state(&self) -> Option<String> {
        None
    }

    /// Adds one entry, with a serialized state and an optional URL.
    ///
    /// The host resolves the URL against the page and checks its origin. A host
    /// with no session history accepts the call: a same-document entry costs it
    /// nothing, and `history.length` follows the list of the realm.
    fn push_state(&self, state: Option<&str>, url: Option<&str>) -> Result<(), WindowError> {
        let _ = (state, url);
        Ok(())
    }

    /// Replaces the current entry, with a serialized state and an optional URL.
    fn replace_state(&self, state: Option<&str>, url: Option<&str>) -> Result<(), WindowError> {
        let _ = (state, url);
        Ok(())
    }

    /// Moves `delta` entries through the session history, and reloads the page
    /// when `delta` is zero. Returns whether the host moved.
    fn go_history(&self, delta: i64) -> bool {
        let _ = delta;
        false
    }

    /// Notes that the realm committed a cross-document navigation to `url`.
    ///
    /// The host loads the new document on its next turn. Returns `false` when
    /// the host cannot navigate, so the realm keeps its old page.
    fn request_navigation(&self, url: &str) -> bool {
        let _ = url;
        false
    }

    /// Returns the number of child windows the engine holds for the page.
    fn frame_count(&self) -> usize {
        0
    }

    /// Returns the name of the page's window, or an empty string.
    fn window_name(&self) -> String {
        String::new()
    }

    /// Sets the name of the page's window.
    fn set_window_name(&self, name: &str) {
        let _ = name;
    }

    /// Returns the identifier of the window that opened the page, when one did.
    fn opener(&self) -> Option<u64> {
        None
    }

    /// Reports whether a window is closed. `None` names the page itself.
    fn is_closed(&self, window: Option<u64>) -> bool {
        window.is_none()
    }

    /// Closes a window. `None` names the page itself.
    fn close(&self, window: Option<u64>) {
        let _ = window;
    }

    /// Opens a window and returns its identifier, or `None` when the host
    /// refuses. A `url` of `None` asks for an empty document.
    fn open(&self, url: Option<&str>, target: &str, features: &str) -> Option<u64> {
        let _ = (url, target, features);
        None
    }

    /// Notes a form submission that the realm cannot perform alone.
    ///
    /// The realm has already built the entry list. `url` is an absolute
    /// address and carries the query of a `get`; `method` is `get`, `post` or
    /// `dialog`; `target` is the target name as the form wrote it; `enctype`
    /// is the encoding name; and `body` is the urlencoded entry list, empty
    /// when the form has no successful control. A host that can navigate
    /// returns `true`, and the realm stops.
    fn submit_form(
        &self,
        url: &str,
        method: &str,
        target: &str,
        enctype: &str,
        body: &str,
    ) -> bool {
        let _ = (url, method, target, enctype, body);
        false
    }

    /// Returns the screens of the host. A host with no screen list answers
    /// an empty list, and the page falls back to one viewport-sized screen.
    fn screens(&self) -> Vec<WindowScreen> {
        Vec::new()
    }

    /// Returns the bounds of the page window, when the host reports them.
    fn window_geometry(&self) -> Option<WindowGeometry> {
        None
    }

    /// Reports new window bounds that the page asked for.
    fn set_window_geometry(&self, geometry: &WindowGeometry) {
        let _ = geometry;
    }

    /// Sets the app badge of the page: a numeric value, or `None` for the
    /// flag mode. A host with no badge ignores the call.
    fn set_app_badge(&self, contents: Option<u64>) {
        let _ = contents;
    }

    /// Clears the app badge of the page.
    fn clear_app_badge(&self) {}

    /// Asks the host to open its screen color picker.
    ///
    /// Returns a request identifier, or `None` when the host has no picker.
    /// The page promise of `EyeDropper.open()` stays pending until the host
    /// reports a color or a dismissal, or the signal aborts.
    fn open_color_picker(&self) -> Option<u64> {
        None
    }

    /// Asks the host to dismiss one pending color picker.
    fn dismiss_color_picker(&self, id: u64) {
        let _ = id;
    }

    /// Takes one completed color picker request of the host.
    ///
    /// `Some(hex)` is the `#rrggbb` value the user picked; `None` is a
    /// dismissal. A host with no picker returns `None`.
    fn take_color_picker_result(&self) -> Option<(u64, Option<String>)> {
        None
    }

    /// Asks the host to show its on-screen virtual keyboard.
    fn virtual_keyboard_show(&self) {}

    /// Asks the host to hide its on-screen virtual keyboard.
    fn virtual_keyboard_hide(&self) {}

    /// Reports whether the host virtual keyboard is shown.
    fn virtual_keyboard_visible(&self) -> bool {
        false
    }

    /// Returns the keyboard rectangle in client pixels: `(x, y, width,
    /// height)`, all zero when hidden or when the host has no keyboard.
    fn virtual_keyboard_rect(&self) -> (f64, f64, f64, f64) {
        (0.0, 0.0, 0.0, 0.0)
    }

    /// Reports the page's `overlaysContent` flag.
    fn virtual_keyboard_overlays_content(&self) -> bool {
        false
    }

    /// Stores the page's `overlaysContent` flag.
    fn set_virtual_keyboard_overlays_content(&self, value: bool) {
        let _ = value;
    }

    /// Returns the generation of the keyboard geometry; it advances on every
    /// geometry change.
    fn virtual_keyboard_generation(&self) -> u64 {
        0
    }
}

thread_local! {
    /// Set while a frame fires its unload events: a browser refuses a popup
    /// from a page that is being unloaded, as the term nesting level does.
    static UNLOADING: Cell<bool> = const { Cell::new(false) };
}

/// Marks whether an unload of a frame is in progress.
pub(crate) fn set_unloading(value: bool) {
    UNLOADING.with(|cell| cell.set(value));
}

/// Reports whether a frame unload is in progress.
pub(crate) fn is_unloading() -> bool {
    UNLOADING.with(|cell| cell.get())
}

/// Reads from the window host of the realm, or gives `fallback` when it has no
/// host.
pub(crate) fn with_host<T>(read: impl FnOnce(&dyn WindowHost) -> T, fallback: T) -> T {
    match crate::window_host() {
        Some(host) => read(host.as_ref()),
        None => fallback,
    }
}

/// The JavaScript side of the window, installed once per realm.
///
/// A name, an opener and a child window belong to the host, and the bindings
/// ask it on every read, so a name the engine changes reaches the page. The
/// object of an opened window is a proxy: it carries the reads that need no
/// document, and its `document` stays absent.
/// Installs the window host functions and the window object. Called once per realm.
pub(crate) fn install(scope: &mut PinScope<'_, '_>) -> Result<(), ScriptError> {
    crate::js_modules::set_function(scope, "__zipWindowName", window_name);
    crate::js_modules::set_function(scope, "__zipSetWindowName", set_window_name);
    crate::js_modules::set_function(scope, "__zipWindowOpener", window_opener);
    crate::js_modules::set_function(scope, "__zipWindowClosed", window_closed);
    crate::js_modules::set_function(scope, "__zipWindowClose", window_close);
    crate::js_modules::set_function(scope, "__zipWindowOpen", window_open);
    crate::js_modules::set_function(scope, "__zipSetUnloading", set_unloading_binding);
    crate::js_modules::set_function(scope, "__zipUnloading", window_unloading);
    crate::js_modules::set_function(scope, "__zipFrameCount", frame_count);
    crate::js_modules::set_function(scope, "__zipRequestNavigation", request_navigation);
    crate::js_modules::run(scope, "src/window/js/events.js")
}

/// Applies the `Window` receiver checks to the globals of the realm.
///
/// Runs after every module installed its globals, so a member a later module
/// replaced is wrapped once. The rules are in `src/window/js/receivers.ts`.
pub(crate) fn install_receivers(scope: &mut PinScope<'_, '_>) -> Result<(), ScriptError> {
    crate::js_modules::run(scope, "src/window/js/receivers.js")
}

/// Runs `__zipWindowName`.
fn window_name(
    scope: &mut PinScope<'_, '_>,
    _arguments: FunctionCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let name = with_host(|host| host.window_name(), String::new());
    if let Some(text) = string(scope, &name) {
        return_value.set(text.into());
    }
}

/// Runs `__zipSetWindowName`.
fn set_window_name(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    _return_value: ReturnValue<'_, Value>,
) {
    let name = arguments.get(0).to_rust_string_lossy(scope);
    with_host(|host| host.set_window_name(&name), ());
}

/// Runs `__zipRequestNavigation`: notes a cross-document navigation.
fn request_navigation(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    _return_value: ReturnValue<'_, Value>,
) {
    let url = arguments.get(0).to_rust_string_lossy(scope);
    with_host(|host| host.request_navigation(&url), false);
}

/// Runs `__zipWindowOpener`: the opener identifier, or `-1`.
fn window_opener(
    scope: &mut PinScope<'_, '_>,
    _arguments: FunctionCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let opener = with_host(|host| host.opener(), None);
    let id = opener.map_or(-1.0, |id| id as f64);
    return_value.set(v8::Number::new(scope, id).into());
}

/// Runs `__zipWindowClosed`: whether a window is closed, `-1` naming this page.
fn window_closed(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let id = window_id(&arguments, scope);
    let closed = with_host(|host| host.is_closed(id), id.is_none());
    return_value.set(v8::Boolean::new(scope, closed).into());
}

/// Runs `__zipWindowClose`.
fn window_close(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    _return_value: ReturnValue<'_, Value>,
) {
    let id = window_id(&arguments, scope);
    with_host(|host| host.close(id), ());
}

/// Runs `__zipSetUnloading`: marks whether an unload of a frame is running.
fn set_unloading_binding(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    _return_value: ReturnValue<'_, Value>,
) {
    let value = arguments.get(0).boolean_value(scope);
    set_unloading(value);
}

/// Runs `__zipUnloading`: whether an unload of a frame is in progress.
fn window_unloading(
    scope: &mut PinScope<'_, '_>,
    _arguments: FunctionCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    return_value.set(v8::Boolean::new(scope, is_unloading()).into());
}

/// Runs `__zipWindowOpen`: the identifier of the new window, or `-1`.
fn window_open(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    if is_unloading() {
        return_value.set(v8::Number::new(scope, -1.0).into());
        return;
    }
    let url = optional_text(&arguments, scope, 0);
    let target = arguments.get(1).to_rust_string_lossy(scope);
    let features = arguments.get(2).to_rust_string_lossy(scope);
    let opened = with_host(|host| host.open(url.as_deref(), &target, &features), None);
    let id = opened.map_or(-1.0, |id| id as f64);
    return_value.set(v8::Number::new(scope, id).into());
}

/// Runs `__zipFrameCount`: the number of child windows of the page.
fn frame_count(
    scope: &mut PinScope<'_, '_>,
    _arguments: FunctionCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let count = with_host(|host| host.frame_count(), 0);
    return_value.set(v8::Number::new(scope, count as f64).into());
}

/// Reads one argument as an identifier of a window, or `None` for this page.
fn window_id(arguments: &FunctionCallbackArguments<'_>, scope: &PinScope<'_, '_>) -> Option<u64> {
    let value = arguments.get(0);
    if !value.is_number() {
        return None;
    }
    let id = value.number_value(scope).unwrap_or(-1.0);
    if id < 0.0 { None } else { Some(id as u64) }
}

/// Reads one argument as text, and treats an empty string as absent.
fn optional_text(
    arguments: &FunctionCallbackArguments<'_>,
    scope: &PinScope<'_, '_>,
    index: i32,
) -> Option<String> {
    let value = arguments.get(index);
    if value.is_null_or_undefined() {
        return None;
    }
    let text = value.to_rust_string_lossy(scope);
    if text.is_empty() { None } else { Some(text) }
}

/// Throws the `DOMException` that a host error names.
pub(crate) fn throw_window_error(scope: &PinScope<'_, '_>, error: WindowError) {
    match error {
        WindowError::Security => throw_dom_exception(
            scope,
            "SecurityError",
            "the URL is not same origin with the page",
        ),
        WindowError::Unsupported => throw_dom_exception(
            scope,
            "NotSupportedError",
            "the host cannot use the session history",
        ),
    }
}
