//! Dedicated web workers run in a second V8 context over the page isolate.
//!
//! A worker has its own global and its own classes, but shares the document
//! arena and the network of the page realm. The page creates one with
//! `new Worker(url)`: this module loads the script and its `importScripts`
//! through the worker script loader of the host, or the script loader when no
//! worker loader is set, installs the worker surface without the DOM, and
//! evaluates the script in the worker context. `self.postMessage` queues a message for the
//! page, and the page `Worker.postMessage` queues one for the worker; both
//! queues are delivered in a later turn of [`ScriptRealm::pump`](crate::ScriptRealm::pump).
//!
//! A worker timer delegates to the timer functions of the page realm, so the
//! compressed clock of a host sees it. The callback itself runs in the worker
//! context, as a worker task does, and a closed or terminated worker runs no
//! callback.
//!
//! Requests started by a worker are routed back to the worker context by the
//! network bridge of [`crate::net`], so a `fetch` or an `XMLHttpRequest` inside
//! a worker settles in the worker realm.
//!
//! The JavaScript lives under `worker/js/`: the minimal preamble, the
//! worker-only surface and the page-side `Worker` class. The Rust side lives in
//! `state.rs` (workers, timers and queues), `install.rs` (worker creation and
//! script loading) and `messaging.rs` (messages, termination and timers).

mod errors;
mod install;
mod messaging;
mod state;
mod thread;

use crate::ScriptError;
use v8::PinScope;

pub(crate) use state::{
    clear, current_worker_id, pump, shutdown, shutdown_current_thread, with_worker_context,
};
pub(crate) use thread::current_terminated as current_thread_terminated;
pub(crate) use thread::has_active_threads;

use install::worker_create;
pub(crate) use install::{
    ServiceWorkerStartError, service_worker_allowed_header, spawn_service_worker,
};
pub(crate) use messaging::{
    broadcast_close, broadcast_register, broadcast_send, lock_owner as locks_owner, locks_bus,
    locks_release_owner, locks_set_release,
};
use messaging::{
    port_bind, port_new, port_post, shared_worker_lookup, shared_worker_register,
    worker_add_client, worker_detach_buffer, worker_is_threaded, worker_post_to_worker,
    worker_terminate, worker_timer_fire,
};

/// Installs the page-side `Worker` class and its host bridge in one realm.
pub(crate) fn install(scope: &mut PinScope<'_, '_>) -> Result<(), ScriptError> {
    crate::js_modules::set_function(scope, "__zipWorkerCreate", worker_create);
    crate::js_modules::set_function(scope, "__zipWorkerPostToWorker", worker_post_to_worker);
    crate::js_modules::set_function(scope, "__zipWorkerTerminate", worker_terminate);
    crate::js_modules::set_function(scope, "__zipWorkerAddClient", worker_add_client);
    crate::js_modules::set_function(scope, "__zipSharedWorkerLookup", shared_worker_lookup);
    crate::js_modules::set_function(scope, "__zipSharedWorkerRegister", shared_worker_register);
    crate::js_modules::set_function(scope, "__zipWorkerTimerFire", worker_timer_fire);
    crate::js_modules::set_function(scope, "__zipDetachBuffer", worker_detach_buffer);
    crate::js_modules::set_function(scope, "__zipWorkerThreaded", worker_is_threaded);
    crate::js_modules::set_function(scope, "__zipPortNew", port_new);
    crate::js_modules::set_function(scope, "__zipPortBind", port_bind);
    crate::js_modules::set_function(scope, "__zipPortPost", port_post);
    crate::js_modules::run(scope, "src/worker/js/page.js")
}
