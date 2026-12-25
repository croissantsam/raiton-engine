//! The host services of the active realm.

use crate::cookie::CookieBridge;
use crate::host::{
    FrameRequest, FrameSource, RealmHost, ScriptRequest, ScriptSource, SharedFrameLoader,
    SharedScriptLoader,
};
use crate::net::Network;
use crate::realm_local::RealmLocal;
use crate::window::WindowHost;
use std::cell::RefCell;
use std::rc::Rc;
use std::sync::Arc;

pub(crate) static SERVICES: RealmLocal<RefCell<RealmHost>> = RealmLocal::new(Default::default);

/// Installs the host objects of the realm that is opening.
pub(crate) fn set_realm_host(host: RealmHost) {
    SERVICES.with(|cell| *cell.borrow_mut() = host);
}

/// Clones one host object out of the realm, so no borrow stays held while
/// the host answers.
pub(crate) fn with_services<R>(read: impl FnOnce(&RealmHost) -> R) -> R {
    SERVICES.with(|cell| read(&cell.borrow()))
}

/// Returns the network of the active realm.
pub(crate) fn network() -> Option<Arc<dyn Network>> {
    with_services(|host| host.network.clone())
}

/// Returns the cookie jar of the active realm.
pub(crate) fn cookie_bridge() -> Option<Arc<dyn CookieBridge>> {
    with_services(|host| host.cookie_bridge.clone())
}

/// Returns the committed URL of the active realm.
pub(crate) fn document_url() -> String {
    with_services(|host| host.document_url.clone())
}

/// Reports whether the active realm is cross-origin isolated.
pub(crate) fn cross_origin_isolated() -> bool {
    with_services(|host| host.cross_origin_isolated)
}

/// Returns the layout viewport size of the active realm in CSS pixels.
pub(crate) fn viewport_size() -> (u32, u32) {
    with_services(|host| host.viewport.unwrap_or((1024, 768)))
}

/// Returns the ICE transport bridge of the active realm.
pub(crate) fn ice_bridge() -> Option<Rc<dyn crate::IceBridge>> {
    with_services(|host| host.ice_bridge.clone())
}

/// Returns the window host of the active realm.
pub(crate) fn window_host() -> Option<Arc<dyn WindowHost>> {
    with_services(|host| host.window_host.clone())
}

/// Returns the frame loader of the active realm.
pub(crate) fn frame_loader() -> Option<SharedFrameLoader> {
    with_services(|host| host.frame_loader.clone())
}

/// Returns the script loader of the active realm.
pub(crate) fn script_loader() -> Option<SharedScriptLoader> {
    with_services(|host| host.script_loader.clone())
}

/// Returns the worker script loader of the active realm.
pub(crate) fn worker_script_loader() -> Option<SharedScriptLoader> {
    with_services(|host| host.worker_script_loader.clone())
}

/// Loads the source of a frame resource through the host's loader.
///
/// `None` means the host has no such resource, and the frame keeps an empty
/// document. Nothing here reads the network or the file system: the host owns
/// both.
pub(crate) fn load_frame_source(request: &FrameRequest) -> Option<FrameSource> {
    let loader = frame_loader()?;
    (loader.borrow_mut())(request)
}

/// Loads the source and response type of an external script.
///
/// `None` means the host has no such resource. Nothing here reads the network
/// or the file system: the host owns both.
pub(crate) fn load_script_resource(request: &ScriptRequest) -> Option<ScriptSource> {
    let loader = script_loader()?;
    (loader.borrow_mut())(request)
}

/// Loads one worker script through the host's loader.
///
/// A worker uses its own loader when the host set one, and the script loader
/// otherwise.
pub(crate) fn load_worker_script_resource(request: &ScriptRequest) -> Option<ScriptSource> {
    if let Some(loader) = worker_script_loader() {
        return (loader.borrow_mut())(request);
    }
    load_script_resource(request)
}

/// Reports whether the host gave a loader that a frame uses for its `src`.
///
/// A host that gives one loads the resource at once, so the frame has its
/// document when the page reads it. A host without one navigates the frame
/// through the network, and the frame reports no document until it arrives.
pub(crate) fn has_frame_loader() -> bool {
    with_services(|host| host.frame_loader.is_some())
}
