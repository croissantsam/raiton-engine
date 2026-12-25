//! Runs the scripts of one document in the engine realm.

use super::*;
use crate::runner::captured_mouse::{CaptureDriver, captured_mouse_driver};
use crate::runner::classify::{classify, classify_crashtest};
use crate::runner::document::LiveInput;
use crate::runner::document::page_origin;
use crate::runner::keyboard::keyboard_driver;
use crate::runner::manual::{manual_driver, run_manual_page};
use crate::runner::realm::{evaluate, run_realm};
use crate::runner::resources::frame_source;
use crate::runner::resources::script_source;
use crate::runner::support::file_time_limit;
use crate::runner::support::preload_images;

/// Runs the scripts of one parsed test document in a realm over `page`.
pub(super) fn run_scripts(
    server: &Server,
    path: &str,
    page: Page,
    extraction: Extraction,
    input: LiveInput,
    fields: &PageFields<'_>,
) -> FileOutcome {
    run_scripts_with(server, path, page, extraction, input, fields, None, None)
}

/// Runs one document with an optional post-load script for the diagnostic tool
/// and an optional sink for the failure lines of the report.
#[allow(clippy::too_many_arguments)]
pub(super) fn run_scripts_with(
    server: &Server,
    path: &str,
    mut page: Page,
    extraction: Extraction,
    input: LiveInput,
    fields: &PageFields<'_>,
    after_load: Option<&str>,
    failures: Option<&mut Vec<String>>,
) -> FileOutcome {
    let PageFields {
        referrer_policy,
        upgrade_insecure,
        csp_header,
        set_cookies,
        content_language,
        reporting_endpoints,
        report_to,
        permissions_policy,
        cross_origin_isolated,
    } = *fields;
    page.set_cross_origin_isolated(cross_origin_isolated);
    let mut harness = None;
    // The driver script of the suite must run before `collect()`: the harness
    // fills its commands there, and a test body calls them at once.
    let mut drivers = Vec::new();
    for script in extraction.scripts {
        match script {
            PageScript::Inline(_) => {}
            PageScript::External(source) => {
                if source.ends_with("resources/testharnessreport.js") {
                    continue;
                }
                if source.ends_with("resources/testharness.js") || source.contains("testdriver") {
                    let text = match server.get(&source) {
                        Ok(bytes) => String::from_utf8_lossy(&bytes).into_owned(),
                        Err(error) => {
                            return failure(
                                path,
                                format!("cannot load the script {source}: {error}"),
                            );
                        }
                    };
                    if source.ends_with("resources/testharness.js") {
                        harness = Some(text);
                    } else {
                        drivers.push((text, source));
                    }
                }
            }
            // A script the harness does not preload is left to the page: the
            // engine tries its own load and reports a load error, as a browser
            // does. A `data:` URL is such a script too.
            PageScript::Unresolved(_) => {}
        }
    }
    // A document under `accessibility/crashtests/` has no testharness: run it
    // in crashtest mode instead of skipping it as a support file. The
    // WebTransport crash page under `webtransport/` follows the same shape:
    // it loads its scripts, marks the root `test-wait`, and clears the mark
    // when the stream error settles.
    let crashtest = harness.is_none()
        && (path.starts_with("accessibility/crashtests/")
            || path == "webtransport/bidirectional-cancel-crash.https.html");
    // A driven manual page has no testharness: it reports PASS or FAIL in its
    // own DOM and the driver supplies the clicks and the host color picker.
    let manual = harness.is_none().then(|| manual_driver(path)).flatten();
    let harness = match harness {
        Some(text) => text,
        None if crashtest => String::new(),
        None if manual.is_some() => String::new(),
        None => return skipped(path, "not a testharness test"),
    };

    let base = Path::new(path)
        .parent()
        .map_or_else(PathBuf::new, Path::to_path_buf);
    let origin = page_origin(server, path);
    // A page reaches the suite server through the HTTP client of the engine.
    // The base URL is the directory of the test file, so a relative `fetch`
    // resolves as it does against the URL of the document in a browser.
    let directory = base.to_string_lossy();
    let directory = directory.trim_matches('/');
    let base_url = if directory.is_empty() {
        format!("{origin}/")
    } else {
        format!("{origin}/{directory}/")
    };
    let loopback = IpAddr::V4(Ipv4Addr::LOCALHOST);
    let client = match Client::new().with_root_certificate(server.root_certificate()) {
        Ok(client) => client
            .with_host_suffix("web-platform.test", loopback)
            .with_host_suffix("not-web-platform.test", loopback),
        Err(error) => return failure(path, format!("cannot trust the test root: {error}")),
    };
    let network = match HttpNetwork::with_base_and_client(&base_url, client) {
        Ok(network) => SharedNetwork::new(network),
        Err(error) => return failure(path, format!("cannot set the page network: {error}")),
    };
    page.set_network(Some(Box::new(network.clone())));
    let frame_origin = origin.clone();
    // A frame navigation is a request of the page, so it goes through the
    // client of the page: the jar reads the cookies it sends and keeps the
    // ones the reply sets.
    let frame_network = network.clone();
    let frame_base = base.clone();
    page.set_frame_loader(Some(Box::new(move |request: &FrameRequest| {
        frame_source(&frame_origin, &frame_base, request, &frame_network)
    })));
    // A worker loads its script and `importScripts` as requests of the page,
    // including `testharness.js`, which the page parser skips because the
    // harness already ran it.
    let worker_origin = origin.clone();
    let worker_network = network.clone();
    let worker_base = base.clone();
    page.set_worker_script_loader(Some(Box::new(move |request: &ScriptRequest| {
        script_source(&worker_origin, &worker_base, request, &worker_network)
    })));
    // An external script is also a request of the page, and its response type
    // decides whether the MIME type blocks its execution.
    let script_origin = origin.clone();
    let script_network = network.clone();
    // The main page already ran the harness and driver scripts, so its own
    // script tags for them get no source. A frame later loads its own copy of
    // the harness or a driver, so the same URL loaded a second time is served.
    let mut skipped_main_support = std::collections::HashSet::new();
    page.set_script_loader(Some(Box::new(move |request: &ScriptRequest| {
        let url = request.url.as_str();
        let path = url.split(['?', '#']).next().unwrap_or(url);
        let basename = path.rsplit('/').next().unwrap_or(path);
        let is_support = basename == "testharness.js"
            || basename == "testharnessreport.js"
            || basename.starts_with("testdriver");
        if is_support && skipped_main_support.insert(basename.to_owned()) {
            return Some(ScriptSource {
                text: String::new(),
                content_type: Some("text/javascript".to_owned()),
                nosniff: false,
                referrer_policy: None,
                url: url.to_owned(),
                url_list: vec![url.to_owned()],
                allow_origin: None,
                csp: None,
                service_worker_allowed: None,
            });
        }
        script_source(&script_origin, &base, request, &script_network)
    })));
    // Two 1024x768 screens side by side, the desktop the window-management
    // cases expect. The engine screen list reaches the page through the host.
    page.set_screens(vec![
        zip_engine::WindowScreen {
            id: 1,
            label: "Screen 1".to_owned(),
            left: 0,
            top: 0,
            width: 1024,
            height: 768,
            avail_left: 0,
            avail_top: 0,
            avail_width: 1024,
            avail_height: 768,
            is_primary: true,
            is_internal: false,
            device_pixel_ratio: 1.0,
        },
        zip_engine::WindowScreen {
            id: 2,
            label: "Screen 2".to_owned(),
            left: 1024,
            top: 0,
            width: 1024,
            height: 768,
            avail_left: 1024,
            avail_top: 0,
            avail_width: 1024,
            avail_height: 768,
            is_primary: false,
            is_internal: false,
            device_pixel_ratio: 1.0,
        },
    ]);
    let picker = page.color_picker_host();
    let keyboard = page.virtual_keyboard_host();
    let keyboard_page = keyboard_driver(path);
    if keyboard_page.is_some() {
        // A headless keyboard of the bottom 300 px of the harness viewport.
        keyboard.enable(0.0, 468.0, 1024.0, 300.0);
    }
    let mut realm = match page.open_script_realm() {
        Ok(realm) => realm,
        Err(error) => return failure(path, format!("cannot open a script realm: {error}")),
    };
    if let Some(language) = content_language {
        let source = format!("document.__zipContentLanguage = {language:?};");
        if let Err(error) = realm.eval(&source) {
            return failure(path, format!("cannot set the document language: {error}"));
        }
    }
    for cookie in set_cookies {
        let source = format!("document.cookie = {cookie:?};");
        if let Err(error) = realm.eval(&source) {
            return failure(path, format!("cannot set the document cookie: {error}"));
        }
    }
    if let Some(policy) = referrer_policy {
        let source = format!("document.__zipReferrerPolicy = {policy:?};");
        if let Err(error) = realm.eval(&source) {
            return failure(
                path,
                format!("cannot set the document referrer policy: {error}"),
            );
        }
    }
    if let Some(endpoints) = reporting_endpoints {
        let source = format!("document.__zipReportingEndpoints = {endpoints:?};");
        if let Err(error) = realm.eval(&source) {
            return failure(
                path,
                format!("cannot set the document reporting endpoints: {error}"),
            );
        }
    }
    if let Some(report_to) = report_to {
        let source = format!("document.__zipReportTo = {report_to:?};");
        if let Err(error) = realm.eval(&source) {
            return failure(
                path,
                format!("cannot set the document report-to header: {error}"),
            );
        }
    }
    if let Some(policy) = permissions_policy {
        let source = format!("document.__zipPermissionsPolicy = {policy:?};");
        if let Err(error) = realm.eval(&source) {
            return failure(
                path,
                format!("cannot set the document permissions policy: {error}"),
            );
        }
    }
    if upgrade_insecure
        && let Err(error) = realm.eval("document.__zipUpgradeInsecureRequests = true;")
    {
        return failure(path, format!("cannot set the document CSP flag: {error}"));
    }
    if let Some(csp) = csp_header {
        let mut parts = csp.splitn(2, '\u{1f}');
        let enforce = parts.next().unwrap_or("");
        let report_only = parts.next();
        if !enforce.is_empty() {
            let source = format!(
                "globalThis[Symbol.for('zip.window.state')].cspAddPolicy(document, {enforce:?}, 'enforce', 'header');"
            );
            if let Err(error) = realm.eval(&source) {
                return failure(path, format!("cannot add the document CSP: {error}"));
            }
        }
        if let Some(report_only) = report_only
            && !report_only.is_empty()
        {
            let source = format!(
                "globalThis[Symbol.for('zip.window.state')].cspAddPolicy(document, {report_only:?}, 'report-only', 'header');"
            );
            if let Err(error) = realm.eval(&source) {
                return failure(path, format!("cannot add the report-only CSP: {error}"));
            }
        }
    }
    if let LiveInput::Html(ref html) = input {
        let source = format!("document.__zipSourceHTML = {html:?};");
        if let Err(error) = realm.eval(&source) {
            return failure(path, format!("cannot note the document source: {error}"));
        }
    }
    if let Some(driver) = manual {
        let LiveInput::Html(html) = &input else {
            return failure(path, "the manual page is not an HTML document".to_owned());
        };
        let deadline = Instant::now() + file_time_limit();
        let outcome = run_manual_page(&mut realm, path, driver, &picker, html, deadline);
        drop(realm);
        return outcome;
    }
    // A script can loop forever, such as a custom element constructor that
    // rebuilds the tree it walks. A watchdog thread stops the script when the
    // file runs past the limit, so one file cannot hold the whole run.
    let abort = realm.abort_handle();
    let done = std::sync::Arc::new(std::sync::atomic::AtomicBool::new(false));
    let expired = std::sync::Arc::new(std::sync::atomic::AtomicBool::new(false));
    let stop = done.clone();
    let stop_after = done.clone();
    let fired = expired.clone();
    let limit = file_time_limit();
    let watchdog = thread::spawn(move || {
        let step = Duration::from_millis(100);
        let mut waited = Duration::ZERO;
        while waited < limit {
            if stop.load(std::sync::atomic::Ordering::Relaxed) {
                return;
            }
            std::thread::sleep(step);
            waited += step;
        }
        fired.store(true, std::sync::atomic::Ordering::Relaxed);
        // The parser catches script errors and keeps going, so one stop can
        // be consumed by a microtask checkpoint. Keep stopping the isolate
        // until the file worker returns, or a timed-out page keeps creating
        // realms in its abandoned thread until V8 runs out of memory.
        while !stop_after.load(std::sync::atomic::Ordering::Relaxed) {
            abort.terminate();
            std::thread::sleep(Duration::from_millis(25));
        }
    });
    let images = preload_images(server, path, &extraction.images);
    let deadline = Instant::now() + limit;
    let result = run_realm(
        &mut realm,
        RealmJob {
            path,
            origin: &origin,
            harness: &harness,
            drivers: &drivers,
            input: &input,
            network: &network,
            images: &images,
            deadline,
            after_load,
            crashtest,
            keyboard: keyboard_page,
            capture: captured_mouse_driver(path).then(CaptureDriver::new),
        },
    );
    done.store(true, std::sync::atomic::Ordering::Relaxed);
    let _ = watchdog.join();
    if expired.load(std::sync::atomic::Ordering::Relaxed) {
        drop(realm);
        return failure(
            path,
            format!("the file ran longer than {} seconds", limit.as_secs()),
        );
    }
    let wait_cleared = crashtest
        && matches!(
            evaluate(
                &mut realm,
                "globalThis[Symbol.for('zip.window.state')].harness.crashDone();",
            ),
            Ok(Some(ref text)) if text == "1"
        );
    if let Some(sink) = failures
        && result.is_ok()
        && let Ok(Some(text)) = evaluate(
            &mut realm,
            "globalThis[Symbol.for('zip.window.state')].harness.failures();",
        )
    {
        sink.extend(
            text.lines()
                .filter(|line| !line.is_empty())
                .map(str::to_owned),
        );
    }
    drop(realm);
    // A realm makes its window writes when it closes, so the form submissions
    // of the file arrive here. A GET to a named frame already navigated that
    // frame inside the realm. A submission that would replace this page cannot
    // run: the harness has one page and the report of its tests. Note it for
    // the debug log, and keep the report.
    let submissions = page.take_form_submissions();
    if std::env::var_os("ZIP_HARNESS_DEBUG").is_some() {
        for submission in submissions {
            eprintln!(
                "form {path}: {} {} target {:?} ({} bytes)",
                submission.method,
                submission.url,
                submission.target,
                submission.body.len()
            );
        }
    }
    match result {
        Ok((report, first_failure)) if crashtest => {
            classify_crashtest(path, report, first_failure, wait_cleared)
        }
        Ok((report, first_failure)) => classify(path, report, first_failure),
        Err(detail) => failure(path, detail),
    }
}
