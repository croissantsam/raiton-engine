//! The manual-page driver for the three `eyedropper/manual/` pages.
//!
//! The pages load no `testharness.js`; each one waits for a click on `#color`
//! and expects a screen color sampler behind `EyeDropper.open()`. The driver
//! supplies the user's two actions: a trusted click with transient activation
//! and a headless host picker that returns the color of the page at the target
//! box. The page's own `PASS`/`FAIL` marker decides the outcome.

use super::*;
use crate::runner::realm::evaluate;
use zip_engine::ColorPickerHost;

/// The box the page asks the user to sample.
#[derive(Clone, Copy)]
pub(super) enum ManualTarget {
    /// The red `#canvas` element.
    Canvas,
    /// The next `.swatch` element of the page.
    Swatch,
}

/// One driven manual page.
#[derive(Clone, Copy)]
pub(super) struct ManualDriver {
    target: ManualTarget,
    max_cycles: usize,
}

/// Returns the driver for a manual `EyeDropper` page, if this is one.
///
/// The list is explicit: every other page without a testharness stays a
/// `not a testharness test` skip.
pub(super) fn manual_driver(path: &str) -> Option<ManualDriver> {
    let driver = match path {
        "eyedropper/manual/eye-dropper.tentative.html"
        | "eyedropper/manual/eye-dropper-repeated-open.tentative.html" => ManualDriver {
            target: ManualTarget::Canvas,
            max_cycles: 32,
        },
        "eyedropper/manual/eye-dropper-srgb.tentative.html" => ManualDriver {
            target: ManualTarget::Swatch,
            max_cycles: 32,
        },
        _ => return None,
    };
    Some(driver)
}

/// The state the page wrote into its own DOM.
enum PageState {
    Wait,
    Pass(String),
    Fail(String),
}

/// Drives one manual page until its own PASS marker appears.
pub(super) fn run_manual_page(
    realm: &mut ScriptRealm<'_>,
    path: &str,
    driver: ManualDriver,
    picker: &ColorPickerHost,
    html: &str,
    deadline: Instant,
) -> FileOutcome {
    realm.parse_html(html);
    realm.run_microtasks();
    let mut completed = 0usize;
    for _ in 0..driver.max_cycles {
        if Instant::now() >= deadline {
            return manual_failure(
                path,
                format!("the page did not report PASS after {completed} picks"),
            );
        }
        match page_state(realm) {
            Ok(PageState::Pass(text)) => return manual_pass(path, text),
            Ok(PageState::Fail(text)) => return manual_failure(path, text),
            Ok(PageState::Wait) => {}
            Err(detail) => return manual_failure(path, detail),
        }
        if let Err(detail) = click_picker_button(realm) {
            return manual_failure(path, detail);
        }
        realm.pump();
        realm.run_microtasks();
        let request = match wait_request(realm, picker, deadline) {
            Ok(request) => request,
            Err(detail) => return manual_failure(path, detail),
        };
        let color = match sample_color(realm, driver.target, completed) {
            Ok(color) => color,
            Err(detail) => return manual_failure(path, detail),
        };
        let Some(hex) = css_to_hex(&color) else {
            return manual_failure(
                path,
                format!("the page color at the target box is not a color: {color:?}"),
            );
        };
        if !picker.complete(request, Some(&hex)) {
            return manual_failure(
                path,
                format!("the picker request {request} was not open when the color arrived"),
            );
        }
        realm.pump();
        realm.run_microtasks();
        completed += 1;
    }
    match page_state(realm) {
        Ok(PageState::Pass(text)) => manual_pass(path, text),
        Ok(PageState::Fail(text)) => manual_failure(path, text),
        _ => manual_failure(
            path,
            format!("the page did not report PASS after {completed} picks"),
        ),
    }
}

/// Clicks `#color` with transient activation, as a user click does.
fn click_picker_button(realm: &mut ScriptRealm<'_>) -> Result<(), String> {
    let source = "(function () { \
        var state = globalThis[Symbol.for('zip.window.state')]; \
        var button = document.getElementById('color'); \
        if (!button) return 'missing'; \
        if (state) state.userActivationActive = true; \
        try { \
            if (state) state.userInitiatedClick = true; \
            button.click(); \
        } finally { \
            if (state) state.userInitiatedClick = false; \
        } \
        return 'ok'; \
    })()";
    match evaluate(realm, source)? {
        Some(text) if text == "ok" => Ok(()),
        other => Err(format!(
            "the manual page has no clickable #color button: {other:?}"
        )),
    }
}

/// Waits for the picker request that the click made.
fn wait_request(
    realm: &mut ScriptRealm<'_>,
    picker: &ColorPickerHost,
    deadline: Instant,
) -> Result<u64, String> {
    for _ in 0..100 {
        if let Some(request) = picker.next_request() {
            return Ok(request);
        }
        realm.pump();
        realm.run_microtasks();
        if Instant::now() >= deadline {
            break;
        }
        std::thread::sleep(Duration::from_millis(1));
    }
    let detail = match page_state(realm) {
        Ok(PageState::Fail(text)) => format!(": {text}"),
        _ => String::new(),
    };
    Err(format!(
        "the manual page asked for no color picker after the click{detail}"
    ))
}

/// Reads the page's own PASS, FAIL or WAIT state.
fn page_state(realm: &mut ScriptRealm<'_>) -> Result<PageState, String> {
    let source = "(function () { \
        var doc = document; \
        var marker = doc.querySelector('span.passed') || doc.querySelector('span.failed'); \
        if (marker) { \
            var parent = marker.parentElement || doc.getElementById('action'); \
            var text = parent ? String(parent.textContent || '') : ''; \
            return (marker.getAttribute('class') === 'passed' ? 'PASS|' : 'FAIL|') + text; \
        } \
        return 'WAIT|'; \
    })()";
    let value = evaluate(realm, source)?.unwrap_or_default();
    let (kind, text) = value.split_once('|').unwrap_or((value.as_str(), ""));
    match kind {
        "PASS" => Ok(PageState::Pass(text.to_owned())),
        "FAIL" => Ok(PageState::Fail(text.to_owned())),
        _ => Ok(PageState::Wait),
    }
}

/// Reads the computed background color of the target box.
fn sample_color(
    realm: &mut ScriptRealm<'_>,
    target: ManualTarget,
    completed: usize,
) -> Result<String, String> {
    let element = match target {
        ManualTarget::Canvas => "document.getElementById('canvas')".to_owned(),
        ManualTarget::Swatch => format!("document.querySelectorAll('.swatch')[{completed}]"),
    };
    let source = format!(
        "(function () {{ \
            var element = {element}; \
            if (!element) return ''; \
            var style = null; \
            try {{ style = getComputedStyle(element); }} catch (error) {{}} \
            var value = ''; \
            if (style) {{ \
                try {{ value = String(style.getPropertyValue('background-color') || ''); }} catch (error) {{}} \
                if (!value) {{ try {{ value = String(style.backgroundColor || ''); }} catch (error) {{}} }} \
            }} \
            if (!value) {{ \
                try {{ value = String((element.style && element.style.backgroundColor) || ''); }} catch (error) {{}} \
            }} \
            return value; \
        }})()"
    );
    evaluate(realm, &source)?
        .ok_or_else(|| "the page color at the target box could not be read".to_owned())
}

/// Converts a CSS color value to lowercase `#rrggbb`.
fn css_to_hex(value: &str) -> Option<String> {
    let value = value.trim();
    if let Some(hex) = value.strip_prefix('#') {
        if hex.len() == 6 && hex.chars().all(|c| c.is_ascii_hexdigit()) {
            return Some(format!("#{}", hex.to_ascii_lowercase()));
        }
        if hex.len() == 3 && hex.chars().all(|c| c.is_ascii_hexdigit()) {
            let mut out = String::from("#");
            for c in hex.chars() {
                out.push(c);
                out.push(c);
            }
            return Some(out.to_ascii_lowercase());
        }
        return None;
    }
    let body = value
        .strip_prefix("rgb(")
        .or_else(|| value.strip_prefix("rgba("))?
        .strip_suffix(')')?;
    let parts: Vec<&str> = body.split(',').map(str::trim).collect();
    if parts.len() < 3 {
        return None;
    }
    let mut channels = [0u8; 3];
    for (index, part) in parts.iter().take(3).enumerate() {
        let number = part.parse::<f64>().ok()?;
        channels[index] = number.round().clamp(0.0, 255.0) as u8;
    }
    Some(format!(
        "#{:02x}{:02x}{:02x}",
        channels[0], channels[1], channels[2]
    ))
}

/// Records the pass the page reported.
fn manual_pass(path: &str, text: String) -> FileOutcome {
    FileOutcome {
        path: path.to_owned(),
        status: ObservedStatus::Pass,
        tests: 1,
        passed: 1,
        failed: 0,
        timeouts: 0,
        detail: if text.is_empty() { None } else { Some(text) },
        first_failure: None,
        duration_ms: 0,
    }
}

/// Records a failure with the page's own message.
fn manual_failure(path: &str, detail: String) -> FileOutcome {
    FileOutcome {
        path: path.to_owned(),
        status: ObservedStatus::Fail,
        tests: 1,
        passed: 0,
        failed: 1,
        timeouts: 0,
        first_failure: Some(detail.clone()),
        detail: Some(detail),
        duration_ms: 0,
    }
}
