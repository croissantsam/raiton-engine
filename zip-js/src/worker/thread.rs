//! Dedicated workers that run their own V8 isolate on their own OS thread.
//!
//! The page keeps a small entry per worker in its own state, and the worker
//! thread owns a fresh isolate and context. Values cross the boundary as
//! serialized bytes. Timers, network requests and script loads are bridged back
//! to the realm that created the worker, so the compressed clock and the host
//! loaders still see the worker. Termination uses the V8 isolate handle and
//! wakes the worker thread out of any wait.

use std::cell::RefCell;
use std::collections::{HashMap, VecDeque};
use std::sync::atomic::{AtomicBool, AtomicU64, AtomicUsize, Ordering};
use std::sync::{Arc, Condvar, LazyLock, Mutex};
use v8::{Function, Global, Local, PinScope, Value};

use super::errors::{StartOutcome, start_module, start_script};
use super::install::WorkerInstall;
use super::state::{STATE, Worker};
use crate::bindings::string;
use crate::cookie::CookieBridge;
use crate::net::{NetError, Network, Request, RequestId, Response, ResponsePart};
use crate::realm_local::RealmActivation;
use crate::services::{cookie_bridge, cross_origin_isolated, document_url, network};
use crate::worker::current_worker_id;

/// One event queued for a realm, from another thread or from its own worker.
pub(super) enum InboxEvent {
    /// A worker script posted a message to its creator.
    Message {
        worker: u64,
        client: Option<u64>,
        data: Vec<u8>,
        ports: Vec<u32>,
    },
    /// A message from the creator to this worker's own global scope.
    ToSelf {
        client: Option<u64>,
        data: Vec<u8>,
        ports: Vec<u32>,
    },
    /// A worker script reported an error to its creator.
    Error {
        worker: u64,
        message: String,
        filename: String,
        lineno: u32,
        colno: u32,
    },
    /// A worker script failed to compile.
    PlainError { worker: u64 },
    /// A message for a remote port side.
    PortMessage {
        endpoint: u32,
        side: u8,
        data: Vec<u8>,
        ports: Vec<u32>,
    },
    /// A worker timer asks its creator to arm a page timer.
    ArmTimer {
        worker: u64,
        token: u64,
        delay: f64,
        repeat: bool,
    },
    /// A worker timer was cleared.
    ClearTimer { worker: u64, token: u64 },
    /// All timers of one worker were cleared.
    ClearTimers { worker: u64 },
    /// The creator's timer fired for a worker timer.
    TimerFire { token: u64 },
    /// Wake the receiver to check network results.
    Wake,
    /// Stop the worker thread.
    Terminate,
}

/// A queue of events shared by the page realm and the worker threads it owns.
pub(super) struct RealmInbox {
    queue: Mutex<VecDeque<InboxEvent>>,
    ready: Condvar,
}

impl RealmInbox {
    /// Creates an empty inbox.
    pub(super) fn new() -> Self {
        Self {
            queue: Mutex::new(VecDeque::new()),
            ready: Condvar::new(),
        }
    }

    /// Queues one event and wakes a waiting worker thread.
    pub(super) fn push(&self, event: InboxEvent) {
        if let Ok(mut queue) = self.queue.lock() {
            queue.push_back(event);
        }
        self.ready.notify_all();
    }

    /// Queues one event in front of the others.
    pub(super) fn push_front(&self, event: InboxEvent) {
        if let Ok(mut queue) = self.queue.lock() {
            queue.push_front(event);
        }
        self.ready.notify_all();
    }

    /// Removes the next event when one is ready.
    pub(super) fn try_pop(&self) -> Option<InboxEvent> {
        self.queue
            .lock()
            .ok()
            .and_then(|mut queue| queue.pop_front())
    }

    /// Waits for the next event.
    pub(super) fn pop_blocking(&self) -> Option<InboxEvent> {
        let mut queue = self.queue.lock().ok()?;
        loop {
            if let Some(event) = queue.pop_front() {
                return Some(event);
            }
            queue = self.ready.wait(queue).ok()?;
        }
    }
}

/// One script load request sent from a worker thread to its creator.
pub(super) struct LoaderRequest {
    request: crate::ScriptRequest,
    reply: Arc<(Mutex<Option<Option<crate::ScriptSource>>>, Condvar)>,
}

/// Script load requests that a worker thread waits on, serviced by its creator.
pub(super) struct LoaderServer {
    pending: Mutex<VecDeque<LoaderRequest>>,
}

impl LoaderServer {
    /// Creates an empty loader server.
    pub(super) fn new() -> Self {
        Self {
            pending: Mutex::new(VecDeque::new()),
        }
    }

    /// Loads one script on the creator thread and waits for its answer.
    pub(super) fn load(
        &self,
        request: crate::ScriptRequest,
        cancelled: impl Fn() -> bool,
    ) -> Option<crate::ScriptSource> {
        let reply = Arc::new((Mutex::new(None), Condvar::new()));
        if let Ok(mut pending) = self.pending.lock() {
            pending.push_back(LoaderRequest {
                request,
                reply: reply.clone(),
            });
        } else {
            return None;
        }
        let mut answer = reply.0.lock().ok()?;
        loop {
            if let Some(value) = answer.take() {
                return value;
            }
            if cancelled() {
                return None;
            }
            let (guard, _) = reply
                .1
                .wait_timeout(answer, std::time::Duration::from_millis(5))
                .ok()?;
            answer = guard;
        }
    }
}

/// A shared array buffer cloned across isolates, kept alive by its id.
struct SharedBufferRegistry {
    next: AtomicU64,
    buffers: Mutex<HashMap<u32, v8::SharedRef<v8::BackingStore>>>,
}

static ACTIVE_THREADS: AtomicUsize = AtomicUsize::new(0);

/// Returns true while at least one dedicated worker thread is running.
pub(crate) fn has_active_threads() -> bool {
    ACTIVE_THREADS.load(Ordering::SeqCst) > 0
}

struct ActiveThreadGuard;

impl Drop for ActiveThreadGuard {
    fn drop(&mut self) {
        ACTIVE_THREADS.fetch_sub(1, Ordering::SeqCst);
    }
}

static SHARED_BUFFERS: LazyLock<SharedBufferRegistry> = LazyLock::new(|| SharedBufferRegistry {
    next: AtomicU64::new(0),
    buffers: Mutex::new(HashMap::new()),
});

/// Stores one shared array buffer and returns its transfer identifier.
pub(super) fn store_shared_buffer(
    scope: &mut PinScope<'_, '_>,
    buffer: Local<'_, v8::SharedArrayBuffer>,
) -> u32 {
    let id = SHARED_BUFFERS.next.fetch_add(1, Ordering::Relaxed) as u32;
    let store = buffer.get_backing_store();
    if let Ok(mut buffers) = SHARED_BUFFERS.buffers.lock() {
        buffers.insert(id, store);
    }
    let _ = scope;
    id
}

/// Returns the shared array buffer with `id` in the current isolate.
pub(super) fn shared_buffer<'s>(
    scope: &mut PinScope<'s, '_>,
    id: u32,
) -> Option<Local<'s, v8::SharedArrayBuffer>> {
    let store = SHARED_BUFFERS.buffers.lock().ok()?.get(&id).cloned()?;
    Some(v8::SharedArrayBuffer::with_backing_store(scope, &store))
}

/// One worker that runs on its own OS thread.
pub(super) struct ThreadedWorker {
    /// The identifier of the worker in its creator realm.
    pub(super) local_id: u64,
    /// The event queue of the creator realm.
    pub(super) creator_inbox: Arc<RealmInbox>,
    /// The script loader bridge of the root realm.
    pub(super) loader_server: Arc<LoaderServer>,
    /// The network that serves the requests of the root realm.
    pub(super) network_backend: Option<Arc<dyn Network>>,
    /// The cookie jar shared with the creator realm.
    pub(super) cookie_bridge: Option<Arc<dyn CookieBridge>>,
    /// True when the document is cross-origin isolated.
    pub(super) cross_origin_isolated: bool,
    /// The committed URL of the creator document.
    pub(super) document_url: String,
    /// Events for this worker thread.
    pub(super) inbox: Arc<RealmInbox>,
    isolate_handle: Mutex<Option<v8::IsolateHandle>>,
    /// True after the worker was terminated by its owner.
    pub(super) terminated: AtomicBool,
    /// True after the script asked to close itself.
    pub(super) closed: AtomicBool,
}

impl ThreadedWorker {
    /// Stops the worker from any thread.
    pub(super) fn terminate(&self) {
        self.terminated.store(true, Ordering::SeqCst);
        if let Ok(handle) = self.isolate_handle.lock()
            && let Some(handle) = handle.as_ref()
        {
            handle.terminate_execution();
        }
        self.inbox.push(InboxEvent::Terminate);
    }

    /// Reports whether the worker must stop.
    pub(super) fn stopped(&self) -> bool {
        self.terminated.load(Ordering::SeqCst) || self.closed.load(Ordering::SeqCst)
    }
}

thread_local! {
    static CURRENT_THREADED: RefCell<Option<Arc<ThreadedWorker>>> =
        const { RefCell::new(None) };
}

/// Returns the threaded worker of the current thread, when there is one.
pub(super) fn current_threaded() -> Option<Arc<ThreadedWorker>> {
    CURRENT_THREADED.with(|cell| cell.borrow().clone())
}

/// Reports whether the worker of the current thread was terminated.
pub(crate) fn current_terminated() -> bool {
    current_threaded().is_some_and(|worker| worker.terminated.load(Ordering::SeqCst))
}

/// Returns the shared loader bridge of the current realm.
pub(super) fn loader_server() -> Arc<LoaderServer> {
    if let Some(worker) = current_threaded() {
        return worker.loader_server.clone();
    }
    STATE.with(|cell| {
        let mut state = cell.borrow_mut();
        if let Some(server) = state.loader_server.clone() {
            return server;
        }
        let server = Arc::new(LoaderServer::new());
        state.loader_server = Some(server.clone());
        server
    })
}

/// Returns the inbox of the current realm.
pub(super) fn realm_inbox() -> Arc<RealmInbox> {
    if let Some(thread) = current_threaded() {
        return thread.inbox.clone();
    }
    STATE.with(|cell| {
        let mut state = cell.borrow_mut();
        if let Some(inbox) = state.inbox.clone() {
            return inbox;
        }
        let inbox = Arc::new(RealmInbox::new());
        state.inbox = Some(inbox.clone());
        inbox
    })
}

/// Answers script load requests waiting on the loader server of the realm.
pub(super) fn service_loader(scope: &mut PinScope<'_, '_>) {
    let server = STATE.with(|cell| cell.borrow().loader_server.clone());
    let Some(server) = server else {
        return;
    };
    let requests: Vec<LoaderRequest> = match server.pending.lock() {
        Ok(mut pending) => pending.drain(..).collect(),
        Err(_) => return,
    };
    for request in requests {
        let result = creator_script_source(scope, &request.request.url)
            .or_else(|| crate::services::load_worker_script_resource(&request.request));
        if let Ok(mut answer) = request.reply.0.lock() {
            *answer = Some(result);
        }
        request.reply.1.notify_all();
    }
}

/// Loads a script source the creator realm owns, such as a blob URL.
fn creator_script_source(scope: &mut PinScope<'_, '_>, url: &str) -> Option<crate::ScriptSource> {
    if !url.starts_with("blob:") {
        return None;
    }
    let function = crate::js_modules::lookup(scope, "__zipModuleLoadBlob")
        .and_then(|value| Local::<Function>::try_from(value).ok())?;
    let global = scope.get_current_context().global(scope);
    let argument = string(scope, url)?;
    let text = function.call(scope, global.into(), &[argument.into()])?;
    if !text.is_string() {
        return None;
    }
    let text = text.to_rust_string_lossy(scope);
    Some(crate::ScriptSource {
        text,
        content_type: Some("text/javascript".to_owned()),
        nosniff: false,
        referrer_policy: None,
        url: url.to_owned(),
        url_list: vec![url.to_owned()],
        allow_origin: None,
        csp: None,
        service_worker_allowed: None,
    })
}

/// Requests that finished on helper threads and wait for the worker isolate.
type FinishedRequests = Arc<Mutex<Vec<(RequestId, Result<Response, NetError>)>>>;

/// A per-worker network: requests run on helper threads and settle in the
/// worker isolate, without touching the page's response queues.
struct WorkerNetwork {
    backend: Option<Arc<dyn Network>>,
    cookie_bridge: Option<Arc<dyn CookieBridge>>,
    finished: FinishedRequests,
    next: AtomicU64,
    inbox: Arc<RealmInbox>,
}

impl WorkerNetwork {
    fn new(
        backend: Option<Arc<dyn Network>>,
        cookie_bridge: Option<Arc<dyn CookieBridge>>,
        inbox: Arc<RealmInbox>,
    ) -> Self {
        Self {
            backend,
            cookie_bridge,
            finished: Arc::new(Mutex::new(Vec::new())),
            next: AtomicU64::new(0),
            inbox,
        }
    }
}

impl Network for WorkerNetwork {
    fn start(&self, request: Request) -> RequestId {
        let id = RequestId::new(self.next.fetch_add(1, Ordering::Relaxed) + 1);
        let Some(backend) = self.backend.clone() else {
            if let Ok(mut finished) = self.finished.lock() {
                finished.push((id, Err(NetError::Unavailable)));
            }
            self.inbox.push(InboxEvent::Wake);
            return id;
        };
        let finished = self.finished.clone();
        let inbox = self.inbox.clone();
        let spawn = std::thread::Builder::new()
            .name("zip-worker-fetch".to_owned())
            .spawn(move || {
                let result = backend.send_blocking(request);
                if let Ok(mut queue) = finished.lock() {
                    queue.push((id, result));
                }
                inbox.push(InboxEvent::Wake);
            });
        if spawn.is_err() {
            if let Ok(mut queue) = self.finished.lock() {
                queue.push((id, Err(NetError::Unavailable)));
            }
            self.inbox.push(InboxEvent::Wake);
        }
        id
    }

    fn take_finished(&self, into: &mut Vec<(RequestId, Result<Response, NetError>)>) {
        if let Ok(mut finished) = self.finished.lock() {
            into.append(&mut finished);
        }
    }

    fn take_parts(&self, _into: &mut Vec<(RequestId, ResponsePart)>) {}

    fn cancel(&self, _id: RequestId) {}

    fn send_blocking(&self, request: Request) -> Result<Response, NetError> {
        match &self.backend {
            Some(backend) => backend.send_blocking(request),
            None => Err(NetError::Unavailable),
        }
    }

    fn websocket_echo(&self, url: &str, message: &str) -> Option<String> {
        self.backend
            .as_ref()
            .and_then(|backend| backend.websocket_echo(url, message))
    }

    fn advance_time(&self, millis: u64) {
        if let Some(backend) = &self.backend {
            backend.advance_time(millis);
        }
    }

    fn set_global_privacy_control(&self, enabled: bool) {
        if let Some(backend) = &self.backend {
            backend.set_global_privacy_control(enabled);
        }
    }

    fn cookie_bridge(&self) -> Option<Arc<dyn CookieBridge>> {
        self.cookie_bridge.clone()
    }
}

/// The settings of one threaded worker start.
pub(super) struct ThreadConfig {
    /// The source of the worker script, when its load succeeded.
    pub(super) source: Option<String>,
    /// True for a module worker.
    pub(super) is_module: bool,
    /// True when the worker runs on a secure origin.
    pub(super) secure: bool,
    /// The name option of the worker.
    pub(super) name: String,
    /// The page performance time when the worker was created.
    pub(super) perf_base: f64,
    /// The page wall clock when the worker was created.
    pub(super) date_base: f64,
    /// The credentials mode for module script requests.
    pub(super) credentials: String,
    /// The URL of the settings that created the worker.
    pub(super) outside: String,
    /// True when the creating settings object is top-level.
    pub(super) top_level: bool,
    /// True when the owner allows the `hid` feature.
    pub(super) permissions_policy_hid: bool,
    /// The CSP text the worker inherits.
    pub(super) csp: Option<String>,
    /// Top-level origin of the creator's storage access context.
    pub(super) storage_top: String,
    /// Own origin of the creator's storage access context.
    pub(super) storage_origin: String,
    /// Whether the creator has storage access.
    pub(super) storage_has_access: bool,
    /// CSP policies inherited from the owner document.
    pub(super) owner_csp: Vec<(String, String, bool)>,
}

/// Spawns the OS thread of one dedicated worker.
pub(super) fn spawn_threaded(
    scope: &mut PinScope<'_, '_>,
    install: &WorkerInstall<'_>,
) -> Result<u64, crate::ScriptError> {
    let page_context = scope.get_current_context();
    let creator_context = Global::new(scope, page_context);
    let creator_inbox = realm_inbox();
    let loader_server = loader_server();
    let backend = network();
    let cookie = cookie_bridge();
    let isolated = cross_origin_isolated();
    let document = document_url();
    let id = STATE.with(|cell| {
        let mut state = cell.borrow_mut();
        state.next_id += 1;
        state.next_id
    });
    let worker = Arc::new(ThreadedWorker {
        local_id: id,
        creator_inbox,
        loader_server,
        network_backend: backend,
        cookie_bridge: cookie,
        cross_origin_isolated: isolated,
        document_url: document,
        inbox: Arc::new(RealmInbox::new()),
        isolate_handle: Mutex::new(None),
        terminated: AtomicBool::new(false),
        closed: AtomicBool::new(false),
    });
    STATE.with(|cell| {
        cell.borrow_mut().workers.insert(
            id,
            Worker {
                context: None,
                page_context: creator_context,
                closed: false,
                terminated: false,
                thread: Some(worker.clone()),
            },
        );
    });
    let config = ThreadConfig {
        source: install.source.map(str::to_owned),
        is_module: install.is_module,
        secure: install.secure,
        name: install.name.to_owned(),
        perf_base: install.perf_base,
        date_base: install.date_base,
        credentials: install.credentials.to_owned(),
        outside: install.outside.to_owned(),
        top_level: install.top_level,
        permissions_policy_hid: install.permissions_policy_hid,
        csp: install.csp.map(str::to_owned),
        storage_top: install.storage_top.to_owned(),
        storage_origin: install.storage_origin.to_owned(),
        storage_has_access: install.storage_has_access,
        owner_csp: install.owner_csp.to_vec(),
    };
    let url = install.url.to_owned();
    let referrer_policy = install.referrer_policy.map(str::to_owned);
    ACTIVE_THREADS.fetch_add(1, Ordering::SeqCst);
    let spawned = std::thread::Builder::new()
        .name(format!("zip-worker-{id}"))
        .spawn(move || {
            let _active = ActiveThreadGuard;
            run(worker, url, referrer_policy, config);
        });
    if spawned.is_err() {
        ACTIVE_THREADS.fetch_sub(1, Ordering::SeqCst);
        STATE.with(|cell| {
            cell.borrow_mut().workers.remove(&id);
        });
        return Ok(0);
    }
    Ok(id)
}

/// Runs one worker realm until its script closes it or its owner terminates it.
fn run(
    thread: Arc<ThreadedWorker>,
    url: String,
    referrer_policy: Option<String>,
    config: ThreadConfig,
) {
    let realm_id = crate::realm_local::next_realm_id();
    let _activation = RealmActivation::enter(realm_id);
    CURRENT_THREADED.with(|cell| *cell.borrow_mut() = Some(thread.clone()));
    let isolate = crate::realm::thread_isolate();
    {
        let borrow = isolate.borrow_mut();
        let handle = borrow.thread_safe_handle();
        if let Ok(mut slot) = thread.isolate_handle.lock() {
            *slot = Some(handle.clone());
        }
        if thread.terminated.load(Ordering::SeqCst) {
            handle.terminate_execution();
        }
    }
    if thread.terminated.load(Ordering::SeqCst) {
        finish_thread();
        return;
    }
    let local_network: Arc<dyn Network> = Arc::new(WorkerNetwork::new(
        thread.network_backend.clone(),
        thread.cookie_bridge.clone(),
        thread.inbox.clone(),
    ));
    let loader = thread.loader_server.clone();
    let cancel_thread = thread.clone();
    let worker_loader: crate::SharedScriptLoader = std::rc::Rc::new(std::cell::RefCell::new(
        Box::new(move |request: &crate::ScriptRequest| {
            loader.load(request.clone(), || {
                cancel_thread.terminated.load(Ordering::SeqCst)
            })
        }),
    ));
    let loader = thread.loader_server.clone();
    let cancel_thread = thread.clone();
    let module_loader: crate::SharedScriptLoader = std::rc::Rc::new(std::cell::RefCell::new(
        Box::new(move |request: &crate::ScriptRequest| {
            loader.load(request.clone(), || {
                cancel_thread.terminated.load(Ordering::SeqCst)
            })
        }),
    ));
    crate::set_realm_host(crate::RealmHost {
        viewport: None,
        network: Some(local_network),
        cookie_bridge: thread.cookie_bridge.clone(),
        document_url: thread.document_url.clone(),
        window_host: None,
        frame_loader: None,
        script_loader: Some(module_loader),
        worker_script_loader: Some(worker_loader),
        ice_bridge: None,
        cross_origin_isolated: thread.cross_origin_isolated,
    });
    let context = {
        let mut borrow = isolate.borrow_mut();
        let handle_scope = std::pin::pin!(v8::HandleScope::new(&mut *borrow));
        let scope = &mut handle_scope.init();
        let options = v8::ContextOptions {
            global_template: crate::named::worker_template(scope),
            ..Default::default()
        };
        let context = v8::Context::new(scope, options);
        let scope = &mut v8::ContextScope::new(scope, context);
        match super::install::install_worker(
            scope,
            &url,
            false,
            config.is_module,
            referrer_policy.as_deref(),
            config.secure,
            &config.name,
            config.perf_base,
            config.date_base,
            &config.credentials,
            false,
            "",
            0,
            0,
            config.top_level,
            config.permissions_policy_hid,
            &config.storage_top,
            &config.storage_origin,
            config.storage_has_access,
        ) {
            Ok(()) => {
                if let Some(host) = crate::js_modules::host(scope) {
                    if let Some(text) = config.csp.as_deref()
                        && let Some(key) = string(scope, "__zipWorkerCSP")
                        && let Some(value) = string(scope, text)
                    {
                        host.set(scope, key.into(), value.into());
                    }
                    if !config.owner_csp.is_empty() {
                        let inherited = v8::Array::new(scope, config.owner_csp.len() as i32);
                        for (index, (raw, disposition, header)) in
                            config.owner_csp.iter().enumerate()
                        {
                            let entry = v8::Array::new(scope, 3);
                            if let Some(raw) = string(scope, raw) {
                                entry.set_index(scope, 0, raw.into());
                            }
                            if let Some(disposition) = string(scope, disposition) {
                                entry.set_index(scope, 1, disposition.into());
                            }
                            entry.set_index(scope, 2, v8::Boolean::new(scope, *header).into());
                            inherited.set_index(scope, index as u32, entry.into());
                        }
                        if let Some(key) = string(scope, "__zipInheritedCSP") {
                            host.set(scope, key.into(), inherited.into());
                        }
                    }
                }
                let _ = crate::js_modules::run_with_host(
                    scope,
                    "(function (zipHost) { var worker_doc = zipHost.__zipCSPWorkerDocument; var window_state = globalThis[Symbol.for('zip.window.state')]; if (worker_doc && window_state && typeof window_state.cspAddPolicy === 'function') { var inherited = zipHost.__zipInheritedCSP || []; for (var index = 0; index < inherited.length; index++) { var policy = inherited[index]; window_state.cspAddPolicy(worker_doc, policy[0], policy[1], policy[2] ? 'header' : undefined); } if (typeof zipHost.__zipWorkerCSP === 'string' && zipHost.__zipWorkerCSP !== '') { window_state.cspAddPolicy(worker_doc, zipHost.__zipWorkerCSP, 'enforce'); } } delete zipHost.__zipInheritedCSP; })",
                );
                Some(v8::Global::new(scope, context))
            }
            Err(_) => None,
        }
    };
    let Some(context) = context else {
        push_error(&thread, "Error".to_owned(), url.clone(), 0, 0);
        finish_thread();
        return;
    };
    {
        let mut borrow = isolate.borrow_mut();
        let handle_scope = std::pin::pin!(v8::HandleScope::new(&mut *borrow));
        let scope = &mut handle_scope.init();
        let local = v8::Local::new(scope, &context);
        let scope = &mut v8::ContextScope::new(scope, local);
        STATE.with(|cell| {
            cell.borrow_mut().workers.insert(
                0,
                Worker {
                    context: Some(v8::Global::new(scope, local)),
                    page_context: v8::Global::new(scope, local),
                    closed: false,
                    terminated: false,
                    thread: Some(thread.clone()),
                },
            );
        });
    }
    // Evaluate the top-level worker script on this thread.
    let started = {
        let mut borrow = isolate.borrow_mut();
        let handle_scope = std::pin::pin!(v8::HandleScope::new(&mut *borrow));
        let scope = &mut handle_scope.init();
        let local = v8::Local::new(scope, &context);
        let scope = &mut v8::ContextScope::new(scope, local);
        match config.source.as_deref() {
            None => None,
            Some(source) if config.is_module => {
                let policy = referrer_policy
                    .as_deref()
                    .unwrap_or("strict-origin-when-cross-origin");
                Some(matches!(
                    start_module(
                        scope,
                        source,
                        &url,
                        &config.outside,
                        policy,
                        &config.credentials,
                    ),
                    StartOutcome::ParseFailed
                ))
            }
            Some(source) => Some(matches!(
                start_script(scope, source, &url),
                StartOutcome::ParseFailed
            )),
        }
    };
    if !thread.terminated.load(Ordering::SeqCst) && matches!(started, None | Some(true)) {
        push_plain_error(&thread);
    }
    if thread.terminated.load(Ordering::SeqCst) {
        finish_thread();
        return;
    }
    loop {
        let mut activity = 0usize;
        {
            let borrow = isolate.borrow_mut();
            let platform = v8::V8::get_current_platform();
            for _ in 0..64 {
                if !v8::Platform::pump_message_loop(&platform, &borrow, false) {
                    break;
                }
                activity += 1;
            }
            let mut borrow = borrow;
            let handle_scope = std::pin::pin!(v8::HandleScope::new(&mut *borrow));
            let scope = &mut handle_scope.init();
            let local = v8::Local::new(scope, &context);
            let scope = &mut v8::ContextScope::new(scope, local);
            activity += drain_events(scope, Some(&thread), 256);
            let finished = crate::net::take_finished();
            let parts = crate::net::take_parts();
            activity += finished.len() + parts.len();
            for (id, part) in parts {
                crate::net::part(scope, id, part);
            }
            for (id, result) in finished {
                crate::net::settle(scope, id, result);
            }
            activity += super::state::pump_local(scope);
            if activity > 0 {
                scope.perform_microtask_checkpoint();
            }
        }
        if thread.stopped() {
            break;
        }
        if activity == 0 {
            let Some(event) = thread.inbox.pop_blocking() else {
                break;
            };
            thread.inbox.push_front(event);
        }
    }
    finish_thread();
}

fn push_plain_error(thread: &ThreadedWorker) {
    thread.creator_inbox.push(InboxEvent::PlainError {
        worker: thread.local_id,
    });
}

fn push_error(thread: &ThreadedWorker, message: String, filename: String, lineno: u32, colno: u32) {
    if thread.terminated.load(Ordering::SeqCst) {
        return;
    }
    thread.creator_inbox.push(InboxEvent::Error {
        worker: thread.local_id,
        message,
        filename,
        lineno,
        colno,
    });
}

/// Clears the realm state and drops the isolate of the worker thread.
fn finish_thread() {
    crate::worker::shutdown_current_thread();
    CURRENT_THREADED.with(|cell| *cell.borrow_mut() = None);
}

/// Drains queued events of the current realm or worker thread.
///
/// On the creator thread the events address the page realm; on a worker thread
/// they address the worker context itself. Returns how many events ran.
pub(super) fn drain_events(
    scope: &mut PinScope<'_, '_>,
    thread: Option<&Arc<ThreadedWorker>>,
    limit: usize,
) -> usize {
    let inbox = match thread {
        Some(thread) => thread.inbox.clone(),
        None => realm_inbox(),
    };
    let mut count = 0;
    for _ in 0..limit {
        if let Some(thread) = thread
            && thread.stopped()
        {
            break;
        }
        let Some(event) = inbox.try_pop() else {
            break;
        };
        count += 1;
        if !handle_event(scope, thread, event) {
            break;
        }
    }
    count
}

/// Handles one event and returns false when the event loop must stop.
fn handle_event(
    scope: &mut PinScope<'_, '_>,
    thread: Option<&Arc<ThreadedWorker>>,
    event: InboxEvent,
) -> bool {
    if let Some(thread) = thread {
        match event {
            InboxEvent::ToSelf {
                client,
                data,
                ports,
            } => {
                if thread.stopped() {
                    return false;
                }
                deliver_worker_message_local(scope, client, data, ports);
            }
            InboxEvent::Message {
                worker,
                client,
                data,
                ports,
            } => {
                if thread.stopped() {
                    return false;
                }
                super::state::deliver_page_event(
                    scope,
                    super::state::PageEvent::Message {
                        worker,
                        client,
                        data,
                        ports: ports
                            .into_iter()
                            .map(super::state::PortTarget::Endpoint)
                            .collect(),
                    },
                );
            }
            InboxEvent::Error {
                worker,
                message,
                filename,
                lineno,
                colno,
            } => {
                if thread.stopped() {
                    return false;
                }
                super::state::deliver_page_event(
                    scope,
                    super::state::PageEvent::Error {
                        worker,
                        message,
                        filename,
                        lineno,
                        colno,
                    },
                );
            }
            InboxEvent::PlainError { worker } => {
                if thread.stopped() {
                    return false;
                }
                super::state::deliver_page_event(
                    scope,
                    super::state::PageEvent::PlainError { worker },
                );
            }
            InboxEvent::TimerFire { token } => {
                if thread.stopped() {
                    return false;
                }
                super::messaging::fire_local_timer(scope, token);
            }
            InboxEvent::PortMessage {
                endpoint,
                side,
                data,
                ports,
            } => {
                if thread.stopped() {
                    return false;
                }
                super::messaging::deliver_port_message(scope, endpoint, side, data, ports);
            }
            InboxEvent::ArmTimer {
                worker,
                token,
                delay,
                repeat,
            } => {
                if thread.stopped() {
                    return false;
                }
                super::messaging::arm_worker_timer(scope, worker, token, delay, repeat);
            }
            InboxEvent::ClearTimer { worker, token } => {
                if thread.stopped() {
                    return false;
                }
                super::messaging::clear_worker_timer_token(scope, worker, token);
            }
            InboxEvent::ClearTimers { worker } => {
                if thread.stopped() {
                    return false;
                }
                super::messaging::clear_all_worker_timers(scope, worker);
            }
            InboxEvent::Terminate => return false,
            InboxEvent::Wake => {}
        }
        return true;
    }
    match event {
        InboxEvent::ToSelf { .. } => {}
        InboxEvent::Message {
            worker,
            client,
            data,
            ports,
        } => {
            let event = super::state::PageEvent::Message {
                worker,
                client,
                data,
                ports: ports
                    .into_iter()
                    .map(super::state::PortTarget::Endpoint)
                    .collect(),
            };
            super::state::deliver_page_event(scope, event);
        }
        InboxEvent::Error {
            worker,
            message,
            filename,
            lineno,
            colno,
        } => {
            super::state::deliver_page_event(
                scope,
                super::state::PageEvent::Error {
                    worker,
                    message,
                    filename,
                    lineno,
                    colno,
                },
            );
        }
        InboxEvent::PlainError { worker } => {
            super::state::deliver_page_event(scope, super::state::PageEvent::PlainError { worker });
        }
        InboxEvent::PortMessage {
            endpoint,
            side,
            data,
            ports,
        } => {
            deliver_port_event(scope, endpoint, side, data, ports);
        }
        InboxEvent::ArmTimer {
            worker,
            token,
            delay,
            repeat,
        } => {
            super::messaging::arm_worker_timer(scope, worker, token, delay, repeat);
        }
        InboxEvent::ClearTimer { worker, token } => {
            super::messaging::clear_worker_timer_token(scope, worker, token);
        }
        InboxEvent::ClearTimers { worker } => {
            super::messaging::clear_all_worker_timers(scope, worker);
        }
        InboxEvent::TimerFire { .. } | InboxEvent::Wake | InboxEvent::Terminate => {}
    }
    true
}

/// Delivers a message to the worker context of the current thread.
fn deliver_worker_message_local(
    scope: &mut PinScope<'_, '_>,
    client: Option<u64>,
    data: Vec<u8>,
    ports: Vec<u32>,
) {
    let Some(worker) = current_worker_id(scope) else {
        return;
    };
    let context = STATE.with(|cell| {
        let state = cell.borrow();
        let entry = state.workers.get(&worker)?;
        if entry.closed || entry.terminated {
            return None;
        }
        entry
            .context
            .as_ref()
            .map(|context| Local::new(scope, context))
    });
    let Some(context) = context else {
        return;
    };
    let scope = &mut v8::ContextScope::new(scope, context);
    let global = scope.get_current_context().global(scope);
    let Some(function) = crate::js_modules::lookup(scope, "__zipWorkerOnMessage") else {
        return;
    };
    let Ok(function) = Local::<Function>::try_from(function) else {
        return;
    };
    let Some(value) = super::messaging::deserialize_message(scope, &data) else {
        return;
    };
    let list = v8::Array::new(scope, ports.len() as i32);
    for (index, &port) in ports.iter().enumerate() {
        if let Some(marker) = super::messaging::port_marker(scope, port) {
            list.set_index(scope, index as u32, marker.into());
        }
    }
    let list_value: v8::Local<'_, Value> = list.into();
    let fallback = super::messaging::fallback_url(scope);
    let client = v8::Number::new(scope, client.unwrap_or(0) as f64).into();
    super::errors::run_catching(scope, &fallback, |scope| {
        function
            .call(scope, global.into(), &[value, list_value, client])
            .is_some()
    });
}

/// Delivers one remote port message in its owner realm.
pub(super) fn deliver_port_event(
    scope: &mut PinScope<'_, '_>,
    endpoint: u32,
    side: u8,
    data: Vec<u8>,
    ports: Vec<u32>,
) {
    let Some(function) = crate::js_modules::lookup(scope, "__zipPortDeliver") else {
        return;
    };
    let Ok(function) = Local::<Function>::try_from(function) else {
        return;
    };
    let global = scope.get_current_context().global(scope);
    let Some(value) = super::messaging::deserialize_message(scope, &data) else {
        return;
    };
    let list = v8::Array::new(scope, ports.len() as i32);
    for (index, &port) in ports.iter().enumerate() {
        if let Some(marker) = super::messaging::port_marker(scope, port) {
            list.set_index(scope, index as u32, marker.into());
        }
    }
    let arguments = [
        v8::Number::new(scope, f64::from(endpoint)).into(),
        v8::Number::new(scope, f64::from(side)).into(),
        value,
        list.into(),
    ];
    let try_catch = std::pin::pin!(v8::TryCatch::new(scope));
    let try_catch = try_catch.init();
    function.call(&try_catch, global.into(), &arguments);
}
