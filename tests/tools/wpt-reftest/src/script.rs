//! Runs the scripts of one reftest page in a realm over its document.
//!
//! The engine exposes its V8 realm through `Page::open_script_realm` and its
//! live parser through `ScriptRealm::parse_html`, so the runner needs no DOM
//! type. A small prelude gives the page the timer, frame and load hooks that a
//! browser has: `setTimeout`, `requestAnimationFrame`, `DOMContentLoaded`,
//! `load` and a virtual clock. The runner then steps frames until the page
//! releases `reftest-wait`, and renders the document the scripts left behind.
//!
//! External scripts are read from the suite checkout through the script loader
//! of the engine. No socket is opened. A page script that loops forever is
//! stopped by a watchdog and keeps the `script` skip.

use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::sync::Mutex;
use std::sync::atomic::AtomicU64;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::mpsc::{Sender, channel};
use std::thread::{self, JoinHandle};
use std::time::Duration;
use zip_engine::{
    NetError, Network, Page, Request, RequestId, Response, RgbaImage, ScriptAbort, ScriptRealm,
    ScriptRequest, ViewportSize,
};

mod loader;
mod prelude;

use loader::load_script;
use prelude::PRELUDE;

/// Wall-clock limit of one page script, before the watchdog stops it.
const SCRIPT_TIME_LIMIT: Duration = Duration::from_secs(60);

/// Frames the runner gives a page to release `reftest-wait`.
const MAX_FRAMES: usize = 320;

/// Frames a page without `reftest-wait` gets after load, so a frame callback
/// that runs right after load still reaches the image.
const SETTLE_FRAMES: usize = 2;

/// Virtual milliseconds of one frame of the prelude clock.
const FRAME_MILLIS: u32 = 16;

/// Synthetic origin the runner opens scripted pages at.
const SUITE_ORIGIN: &str = "http://web-platform.test/";

/// Stops a page script that runs longer than [`SCRIPT_TIME_LIMIT`].
struct Watchdog {
    /// Sends the end signal to the watchdog thread.
    done: Option<Sender<()>>,
    /// Whether the watchdog stopped the script.
    expired: Arc<AtomicBool>,
    /// The thread that waits for the limit and calls the abort handle.
    handle: Option<JoinHandle<()>>,
}

impl Watchdog {
    /// Starts a watchdog for one open realm.
    fn start(abort: ScriptAbort) -> Self {
        let (done, receiver) = channel::<()>();
        let expired = Arc::new(AtomicBool::new(false));
        let fired = Arc::clone(&expired);
        let handle = thread::spawn(move || {
            if receiver.recv_timeout(SCRIPT_TIME_LIMIT).is_err() {
                fired.store(true, Ordering::Relaxed);
                abort.terminate();
            }
        });
        Self {
            done: Some(done),
            expired,
            handle: Some(handle),
        }
    }

    /// Reports whether the watchdog stopped the script.
    fn expired(&self) -> bool {
        self.expired.load(Ordering::Relaxed)
    }
}

impl Drop for Watchdog {
    fn drop(&mut self) {
        if let Some(done) = self.done.take() {
            let _ = done.send(());
        }
        if let Some(handle) = self.handle.take() {
            let _ = handle.join();
        }
    }
}

/// A network that answers the suite origin from the suite checkout.
struct SuiteNetwork {
    suite: PathBuf,
    next: AtomicU64,
    finished: Mutex<Vec<(RequestId, Result<Response, NetError>)>>,
}

impl SuiteNetwork {
    fn new(suite: PathBuf) -> Self {
        Self {
            suite,
            next: AtomicU64::new(0),
            finished: Mutex::new(Vec::new()),
        }
    }
}

impl Network for SuiteNetwork {
    fn start(&self, request: Request) -> RequestId {
        let id = RequestId::new(self.next.fetch_add(1, Ordering::Relaxed) + 1);
        let result = self.respond(&request.url);
        if let Ok(mut finished) = self.finished.lock() {
            finished.push((id, result));
        }
        id
    }

    fn take_finished(&self, into: &mut Vec<(RequestId, Result<Response, NetError>)>) {
        if let Ok(mut finished) = self.finished.lock() {
            into.append(&mut finished);
        }
    }

    fn cancel(&self, _id: RequestId) {}
}

impl SuiteNetwork {
    fn respond(&self, url: &str) -> Result<Response, NetError> {
        let Some(rest) = url.strip_prefix(SUITE_ORIGIN) else {
            return Err(NetError::Failed("outside the suite".to_owned()));
        };
        let rest = rest.split('#').next().unwrap_or(rest);
        let rest = rest.split('?').next().unwrap_or(rest);
        let decoded = rest.replace("%20", " ");
        let path = self.suite.join(decoded.trim_start_matches('/'));
        let body = std::fs::read(&path)
            .map_err(|error| NetError::Failed(format!("{}: {error}", path.display())))?;
        let content_type = match path.extension().and_then(|value| value.to_str()) {
            Some("vtt") => "text/vtt",
            Some("css") => "text/css",
            Some("js") => "text/javascript",
            Some("html") => "text/html",
            Some("png") => "image/png",
            Some("jpg") | Some("jpeg") => "image/jpeg",
            Some("svg") => "image/svg+xml",
            Some("woff") => "font/woff",
            Some("woff2") => "font/woff2",
            Some("ttf") => "font/ttf",
            Some("mp4") => "video/mp4",
            Some("webm") => "video/webm",
            _ => "application/octet-stream",
        };
        Ok(Response {
            status: 200,
            status_text: "OK".to_owned(),
            headers: vec![("content-type".to_owned(), content_type.to_owned())],
            body,
            url: url.to_owned(),
            redirected: false,
            url_list: vec![url.to_owned()],
        })
    }
}

/// Renders a page after running its scripts.
///
/// The error text is the first page script error the prelude recorded, or an
/// empty string when the engine could not run the page at all.
pub(crate) fn render(
    suite: &Path,
    page_path: &str,
    html: &str,
    viewport: ViewportSize,
    font: Option<&[u8]>,
    xml: bool,
) -> Result<RgbaImage, String> {
    let url = format!("http://web-platform.test/{page_path}");
    let mut page = Page::from_html_at_url("", viewport, &url).map_err(|_| String::new())?;
    if let Some(data) = font {
        page.set_default_font(data);
    }
    if let Some(data) = super::resources::mono_font(suite) {
        page.add_font_family("monospace", data);
    }
    super::resources::register_installed_fonts(&mut page, suite, html);
    let resource_suite = suite.to_path_buf();
    let resource_page = page_path.to_owned();
    page.set_resource_loader(Some(Box::new(move |url| {
        // The engine resolves relative URLs against the page URL, so a page
        // opened with a script requests `http://web-platform.test/...`. Map
        // the suite origin back to a suite-root path, as the probe already
        // treats those files as local.
        let local = url
            .strip_prefix(SUITE_ORIGIN)
            .map(|rest| format!("/{rest}"));
        super::resources::load_resource(
            &resource_suite,
            &resource_page,
            local.as_deref().unwrap_or(url),
        )
    })));
    page.set_network(Some(Box::new(SuiteNetwork::new(suite.to_path_buf()))));
    let script_suite = suite.to_path_buf();
    page.set_script_loader(Some(Box::new(move |request: &ScriptRequest| {
        load_script(&script_suite, request)
    })));
    let mut realm = page.open_script_realm().map_err(|_| String::new())?;
    let watchdog = Watchdog::start(realm.abort_handle());
    let prelude = PRELUDE.replace("__FRAME_MILLIS__", &FRAME_MILLIS.to_string());
    if realm.eval(&prelude).is_err() || watchdog.expired() {
        return Err(String::new());
    }
    if xml {
        if !realm.parse_xml(html) || watchdog.expired() {
            return Err(String::new());
        }
    } else {
        realm.parse_html(html);
        if watchdog.expired() {
            return Err(String::new());
        }
    }
    if realm
        .eval("globalThis[Symbol.for('zip.window.state')].reftest.load();")
        .is_err()
        || watchdog.expired()
    {
        return Err(String::new());
    }
    let waiting = |realm: &mut ScriptRealm<'_>| -> Option<bool> {
        let value = realm
            .eval("globalThis[Symbol.for('zip.window.state')].reftest.waiting();")
            .ok()?
            .completion?;
        Some(value == "1")
    };
    let mut wait = waiting(&mut realm).ok_or_else(String::new)?;
    if wait {
        let mut idle = 0usize;
        for _ in 0..MAX_FRAMES {
            let pumped = realm.pump();
            let ticked = realm
                .eval("globalThis[Symbol.for('zip.window.state')].reftest.tick();")
                .ok()
                .and_then(|evaluation| evaluation.completion)
                .unwrap_or_else(|| "0".to_owned());
            if watchdog.expired() {
                return Err(recorded_error(&mut realm));
            }
            if !waiting(&mut realm).ok_or_else(String::new)? {
                wait = false;
                break;
            }
            if ticked == "1" || pumped > 0 {
                idle = 0;
            } else {
                idle += 1;
                if idle >= 50 {
                    break;
                }
                // Network responses arrive on a worker thread. Give the
                // response a turn before counting another idle frame.
                thread::sleep(Duration::from_millis(2));
            }
        }
        if wait {
            return Err(recorded_error(&mut realm));
        }
    } else {
        for _ in 0..SETTLE_FRAMES {
            let _ = realm.pump();
            if realm
                .eval("globalThis[Symbol.for('zip.window.state')].reftest.tick();")
                .is_err()
                || watchdog.expired()
            {
                return Err(String::new());
            }
        }
    }
    if realm.eval("0;").is_err() || watchdog.expired() {
        return Err(String::new());
    }
    // The page's own clock is the time WPT means by the screenshot delay, not
    // the runner's wall-clock time.
    let elapsed = realm
        .eval("globalThis[Symbol.for('zip.window.state')].reftest.elapsed();")
        .ok()
        .and_then(|evaluation| evaluation.completion)
        .and_then(|value| value.trim().parse::<u64>().ok())
        .unwrap_or(0);
    let error = recorded_error(&mut realm);
    drop(watchdog);
    drop(realm);
    page.render_at(elapsed).ok_or(error)
}

/// Returns the first script error the prelude recorded, trimmed.
fn recorded_error(realm: &mut ScriptRealm<'_>) -> String {
    realm
        .eval("globalThis[Symbol.for('zip.window.state')].reftest.error();")
        .ok()
        .and_then(|evaluation| evaluation.completion)
        .map(|value| value.trim().to_owned())
        .unwrap_or_default()
}
