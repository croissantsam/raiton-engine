//! Host-facing types of a script realm: loaders, sources and the host bridge.

use crate::cookie::CookieBridge;
use crate::net::Network;
use crate::window::WindowHost;
use std::cell::RefCell;
use std::rc::Rc;
use std::sync::Arc;
use zip_dom::Document;

/// One request for a frame resource a host loads.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct FrameRequest {
    /// The URL of the frame resource.
    pub url: String,
    /// The URL of the document that made the request, for the `Referer` field.
    pub referrer: Option<String>,
    /// The referrer policy to apply, such as `no-referrer`.
    pub referrer_policy: String,
    /// The HTTP method, `GET` or `POST`.
    pub method: String,
    /// The `Content-Type` field of a form submission body, if any.
    pub content_type: Option<String>,
    /// The body bytes of a form submission.
    pub body: Vec<u8>,
    /// The `Sec-Required-CSP` value the navigation carries, if any.
    pub required_csp: Option<String>,
    /// The `Sec-Fetch-Dest` value of the request: `document`, `iframe`,
    /// `frame`, `object` or `embed`. An empty string means `document`.
    pub destination: String,
    /// Whether user activation started the navigation, which adds
    /// `Sec-Fetch-User: ?1`.
    pub user_activated: bool,
    /// The storage access context of the document that started the
    /// navigation.
    pub storage_access: crate::StorageAccess,
}

/// The text and response metadata of a frame resource a host loads.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct FrameSource {
    /// The source text of the frame.
    pub text: String,
    /// The `Content-Type` field of the response, as the server sent it.
    pub content_type: Option<String>,
    /// The `Referrer-Policy` field of the response, if it has one.
    pub referrer_policy: Option<String>,
    /// The `Refresh` field of the response, if it has one.
    pub refresh: Option<String>,
    /// Every `Content-Security-Policy` field of the response.
    pub content_security_policy: Vec<String>,
    /// Every `Content-Security-Policy-Report-Only` field of the response.
    pub content_security_policy_report_only: Vec<String>,
    /// Every `X-Frame-Options` field of the response.
    pub x_frame_options: Vec<String>,
    /// The `Allow-CSP-From` field of the response, if it has one.
    pub allow_csp_from: Option<String>,
    /// The `Reporting-Endpoints` field of the response, if it has one.
    pub reporting_endpoints: Option<String>,
    /// The `Report-To` field of the response, if it has one.
    pub report_to: Option<String>,
    /// The `Permissions-Policy` field of the response, if it has one.
    pub permissions_policy: Option<String>,
    /// URL of the response after redirects, or empty when the host does not know it.
    pub url: String,
    /// Every URL of the redirect chain in request order, ending with `url`.
    pub url_list: Vec<String>,
}

/// The function a host gives to load the source of a frame resource.
///
/// It receives the request of the frame and returns its text, type and final
/// URL, or `None` when the host has no such resource.
pub type FrameLoader = Box<dyn FnMut(&FrameRequest) -> Option<FrameSource>>;

/// The text and response type of an external script a host loads.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct ScriptSource {
    /// The source text of the script.
    pub text: String,
    /// The `Content-Type` field of the response, as the server sent it.
    pub content_type: Option<String>,
    /// Whether the response carries `X-Content-Type-Options: nosniff`.
    pub nosniff: bool,
    /// The `Referrer-Policy` field of the response, if it has one.
    pub referrer_policy: Option<String>,
    /// URL of the response after redirects, or empty when the host does not know it.
    pub url: String,
    /// Every URL of the redirect chain in request order, ending with `url`.
    pub url_list: Vec<String>,
    /// The `Access-Control-Allow-Origin` field of the response, if it has one.
    pub allow_origin: Option<String>,
    /// The `Content-Security-Policy` field of the response, if it has one.
    pub csp: Option<String>,
    /// The `Service-Worker-Allowed` field of the response, if it has one.
    pub service_worker_allowed: Option<String>,
}

/// One request for a script resource a host loads.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct ScriptRequest {
    /// The URL of the script resource.
    pub url: String,
    /// The URL of the settings object that owns the request.
    ///
    /// Its origin decides the CORS check and the fetch metadata. A static
    /// module import of a worker uses the outside settings that created the
    /// worker; a dynamic import uses the worker itself.
    pub client: Option<String>,
    /// The URL of the document or script that made the request, for `Referer`.
    pub referrer: Option<String>,
    /// The referrer policy to apply, such as `no-referrer`.
    pub referrer_policy: String,
    /// The credentials mode, such as `same-origin`, `omit` or `include`.
    pub credentials: String,
    /// The fetch destination, such as `script`, `worker` or `audioworklet`.
    pub destination: String,
    /// The fetch mode, such as `no-cors`, `cors` or `same-origin`.
    pub mode: String,
    /// The `charset` attribute of the script element, if it has one.
    pub charset: Option<String>,
    /// The storage access context of the settings that make the request.
    pub storage_access: crate::StorageAccess,
}

/// The function a host gives to load the source of an external script.
///
/// It receives the request of the script and returns its text with the type of
/// the response, or `None` when the host has no such resource.
pub type ScriptLoader = Box<dyn FnMut(&ScriptRequest) -> Option<ScriptSource>>;

/// The document that a realm runs over.
///
/// A realm takes the document when it opens and gives it back when it closes,
/// so no DOM type crosses the public interface of this crate.
pub trait ScriptHost {
    /// Removes the document from the host and gives it to the realm.
    ///
    /// `None` stops the realm from opening with a typed error.
    fn take_document(&mut self) -> Option<Document>;

    /// Takes the document back when the realm closes.
    ///
    /// It runs on every close, also after a failed open or a thrown script.
    fn restore_document(&mut self, document: Document);

    /// Takes the animated SVG presentation values at the end of the realm.
    ///
    /// Each entry holds a raw node identifier, a lowercased attribute name and
    /// an encoded value. A host that paints SVG stores them for layout.
    fn set_svg_animations(&mut self, values: Vec<(u32, String, String)>) {
        let _ = values;
    }

    /// Takes the active WebVTT cues and track style blocks at the end of the
    /// realm, for the next render.
    fn set_webvtt_snapshot(&mut self, snapshot: crate::WebVttSnapshot) {
        let _ = snapshot;
    }
}

/// A frame loader shared by the page and its realms.
pub type SharedFrameLoader = Rc<RefCell<FrameLoader>>;

/// A script loader shared by the page and its realms.
pub type SharedScriptLoader = Rc<RefCell<ScriptLoader>>;

/// The host objects a realm uses.
///
/// A host builds one and passes it to [`ScriptRealm::open_with`]. Each realm
/// keeps its own object, so two pages on one thread never read each other's
/// network, cookie jar, window manager or loaders.
#[derive(Default)]
pub struct RealmHost {
    /// The layout viewport size of the realm in CSS pixels, or `None` for the
    /// 1024 by 768 default.
    pub viewport: Option<(u32, u32)>,
    /// The transport under `fetch` and `XMLHttpRequest`.
    pub network: Option<Arc<dyn Network>>,
    /// The cookie jar that `document.cookie` reads and writes.
    pub cookie_bridge: Option<Arc<dyn CookieBridge>>,
    /// The committed URL of the page document.
    pub document_url: String,
    /// The window and session-history bridge.
    pub window_host: Option<Arc<dyn WindowHost>>,
    /// The loader that a frame uses for its `src`.
    pub frame_loader: Option<SharedFrameLoader>,
    /// The loader that an external script uses for its `src`.
    pub script_loader: Option<SharedScriptLoader>,
    /// The loader that a worker uses for its script and its `importScripts`.
    pub worker_script_loader: Option<SharedScriptLoader>,
    /// The ICE transport bridge under `RTCIceTransport`.
    pub ice_bridge: Option<Rc<dyn crate::IceBridge>>,
    /// True when the document and its workers are cross-origin isolated.
    pub cross_origin_isolated: bool,
}
