//! The Window Management API surface: `Screen.isExtended`, `getScreenDetails`,
//! `ScreenDetails`/`ScreenDetailed`, window bounds, movement methods and the
//! additional windowing controls.
//!
//! The screens and the window bounds come from the host through
//! [`WindowHost::screens`], [`WindowHost::window_geometry`] and
//! [`WindowHost::set_window_geometry`]. The module installs the same surface
//! in a page and in each frame realm, so a popup window reads its own bounds,
//! screen and always-on-top flag.
//!
//! [`WindowHost::screens`]: crate::WindowHost::screens
//! [`WindowHost::window_geometry`]: crate::WindowHost::window_geometry
//! [`WindowHost::set_window_geometry`]: crate::WindowHost::set_window_geometry

use crate::ScriptError;
use v8::{FunctionCallbackArguments, PinScope, ReturnValue, Value};

/// Installs the Window Management globals in the current page or frame realm.
pub(crate) fn install(scope: &mut PinScope<'_, '_>) -> Result<(), ScriptError> {
    crate::js_modules::set_function(scope, "__zipHostScreens", host_screens);
    crate::js_modules::set_function(scope, "__zipHostWindowGeometry", host_window_geometry);
    crate::js_modules::set_function(
        scope,
        "__zipSetHostWindowGeometry",
        set_host_window_geometry,
    );
    crate::js_modules::run(scope, "src/window_management.js")
}

/// Returns the screens of the host as a JSON array, or an empty string when
/// the host has none.
fn host_screens(
    scope: &mut PinScope<'_, '_>,
    _arguments: FunctionCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let Some(host) = crate::services::window_host() else {
        return;
    };
    let screens = host.screens();
    if screens.is_empty() {
        return;
    }
    let mut json = String::from("[");
    for (index, screen) in screens.iter().enumerate() {
        if index > 0 {
            json.push(',');
        }
        json.push_str("{\"id\":");
        json.push_str(&screen.id.to_string());
        json.push_str(",\"label\":\"");
        for character in screen.label.chars() {
            match character {
                '"' => json.push_str("\\\""),
                '\\' => json.push_str("\\\\"),
                '\n' => json.push_str("\\n"),
                '\r' => json.push_str("\\r"),
                '\t' => json.push_str("\\t"),
                control if control.is_control() => {}
                other => json.push(other),
            }
        }
        json.push_str("\",\"left\":");
        json.push_str(&screen.left.to_string());
        json.push_str(",\"top\":");
        json.push_str(&screen.top.to_string());
        json.push_str(",\"width\":");
        json.push_str(&screen.width.to_string());
        json.push_str(",\"height\":");
        json.push_str(&screen.height.to_string());
        json.push_str(",\"availLeft\":");
        json.push_str(&screen.avail_left.to_string());
        json.push_str(",\"availTop\":");
        json.push_str(&screen.avail_top.to_string());
        json.push_str(",\"availWidth\":");
        json.push_str(&screen.avail_width.to_string());
        json.push_str(",\"availHeight\":");
        json.push_str(&screen.avail_height.to_string());
        json.push_str(",\"isPrimary\":");
        json.push_str(if screen.is_primary { "true" } else { "false" });
        json.push_str(",\"isInternal\":");
        json.push_str(if screen.is_internal { "true" } else { "false" });
        json.push_str(",\"devicePixelRatio\":");
        json.push_str(&screen.device_pixel_ratio.to_string());
        json.push('}');
    }
    json.push(']');
    if let Some(text) = crate::bindings::string(scope, &json) {
        return_value.set(text.into());
    }
}

/// Returns the window bounds of the host as a JSON object, or an empty string
/// when the host reports none.
fn host_window_geometry(
    scope: &mut PinScope<'_, '_>,
    _arguments: FunctionCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let Some(host) = crate::services::window_host() else {
        return;
    };
    let Some(geometry) = host.window_geometry() else {
        return;
    };
    let json = format!(
        "{{\"screenId\":{},\"left\":{},\"top\":{},\"outerWidth\":{},\"outerHeight\":{},\"innerWidth\":{},\"innerHeight\":{},\"alwaysOnTop\":{}}}",
        geometry.screen_id,
        geometry.left,
        geometry.top,
        geometry.outer_width,
        geometry.outer_height,
        geometry.inner_width,
        geometry.inner_height,
        if geometry.always_on_top {
            "true"
        } else {
            "false"
        },
    );
    if let Some(text) = crate::bindings::string(scope, &json) {
        return_value.set(text.into());
    }
}

/// Runs `__zipSetHostWindowGeometry`: reports the bounds that the page asked
/// for to the host.
fn set_host_window_geometry(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    _return_value: ReturnValue<'_, Value>,
) {
    let Some(host) = crate::services::window_host() else {
        return;
    };
    let number = |index: i32| arguments.get(index).number_value(scope);
    let (Some(screen_id), Some(left), Some(top), Some(outer_width), Some(outer_height)) =
        (number(0), number(1), number(2), number(3), number(4))
    else {
        return;
    };
    let (Some(inner_width), Some(inner_height), Some(always_on_top)) =
        (number(5), number(6), number(7))
    else {
        return;
    };
    if !screen_id.is_finite() || !left.is_finite() || !top.is_finite() {
        return;
    }
    let geometry = crate::WindowGeometry {
        screen_id: if screen_id >= 0.0 {
            screen_id as u64
        } else {
            0
        },
        left: left as i32,
        top: top as i32,
        outer_width: outer_width.max(0.0) as u32,
        outer_height: outer_height.max(0.0) as u32,
        inner_width: inner_width.max(0.0) as u32,
        inner_height: inner_height.max(0.0) as u32,
        always_on_top: always_on_top != 0.0,
    };
    host.set_window_geometry(&geometry);
}
