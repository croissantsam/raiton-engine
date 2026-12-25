//! The page network of the engine: the HTTP client of `zip-net`, off the thread
//! that runs page scripts.
//!
//! A page script must never block V8 on a socket, so [`HttpNetwork`] hands each
//! request to one worker thread and pushes the response into a queue. The realm
//! takes the queue on [`ScriptRealm::pump`](zip_js::ScriptRealm::pump) and
//! settles the promise of the script.
//!
//! One network can serve many pages: it holds no page state, only a queue and a
//! worker. A host that creates one per page pays one thread per page, which the
//! threading rules of the project refuse, so create one and lend it with
//! [`SharedNetwork`].

mod frame;
mod shared;
mod transfer;

use std::collections::{HashMap, HashSet};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::mpsc::{Sender, channel};
use std::sync::{Arc, Mutex, OnceLock};
use std::thread;

use zip_js::{
    CookieBridge, NetError, Network, Request, RequestId, Response, ResponsePart,
    WebTransportCommand, WebTransportEvent, WebTransportRequest,
};
use zip_net::{CancelToken, Client, Url};

use crate::EngineError;
use transfer::{send, worker};

/// One request handed to the worker thread.
struct Job {
    /// Identifier the realm knows the request by.
    id: RequestId,
    /// The request as the page made it.
    request: Request,
    /// Whether the page's Global Privacy Control value was on when the
    /// request started, so the wire request carries `Sec-GPC: 1`.
    gpc: bool,
}

/// Number of worker threads that send the requests of a network at once.
///
/// A streaming response holds one worker until it finishes or a page cancels
/// it; the other workers keep the requests of the page moving.
const WORKERS: usize = 4;

/// The queue of finished requests, and the requests a page stopped.
#[derive(Default)]
struct Shared {
    /// Responses that no realm took yet.
    finished: Mutex<Vec<(RequestId, Result<Response, NetError>)>>,
    /// Response pieces that no realm took yet.
    parts: Mutex<Vec<(RequestId, ResponsePart)>>,
    /// Requests that a page cancelled, by raw identifier.
    cancelled: Mutex<HashSet<u64>>,
    /// The stop token of each request that is on the wire.
    tokens: Mutex<HashMap<u64, CancelToken>>,
    /// The WebTransport sessions of the network and their pending events.
    webtransport: Mutex<WebTransportState>,
}

/// The WebTransport sessions one network keeps.
#[derive(Default)]
struct WebTransportState {
    /// Sessions by the identifier the page sees.
    sessions: HashMap<u64, zip_net::WebTransportSession>,
    /// Events no realm took yet, in arrival order.
    events: Vec<(u64, WebTransportEvent)>,
    /// The last identifier given to a page.
    next: u64,
}

impl Shared {
    /// Reports whether a page cancelled one request.
    fn is_cancelled(&self, id: RequestId) -> bool {
        self.cancelled
            .lock()
            .map(|cancelled| cancelled.contains(&id.get()))
            .unwrap_or(false)
    }

    /// Adds one finished request.
    fn push(&self, id: RequestId, result: Result<Response, NetError>) {
        if let Ok(mut finished) = self.finished.lock() {
            finished.push((id, result));
        }
    }

    /// Adds one piece of a response that streams in.
    fn push_part(&self, id: RequestId, part: ResponsePart) {
        if let Ok(mut parts) = self.parts.lock() {
            parts.push((id, part));
        }
    }

    /// Remembers the stop token of one request that starts.
    fn set_token(&self, id: RequestId, token: CancelToken) {
        if let Ok(mut tokens) = self.tokens.lock() {
            tokens.insert(id.get(), token);
        }
    }

    /// Drops the stop token of one request that finished.
    fn remove_token(&self, id: RequestId) {
        if let Ok(mut tokens) = self.tokens.lock() {
            tokens.remove(&id.get());
        }
    }

    /// Cancels one request and closes its open socket.
    fn cancel(&self, id: RequestId) {
        if let Ok(mut cancelled) = self.cancelled.lock() {
            cancelled.insert(id.get());
        }
        let token = self
            .tokens
            .lock()
            .ok()
            .and_then(|tokens| tokens.get(&id.get()).cloned());
        if let Some(token) = token {
            token.cancel();
        }
    }
}

/// The HTTP network of a page.
///
/// The worker thread starts on the first request, so a page that never fetches
/// pays no thread. Dropping the network stops the worker after its current
/// request.
pub struct HttpNetwork {
    /// The channel to the worker, created on the first request.
    jobs: OnceLock<Sender<Job>>,
    /// The queue and the cancellations, shared with the worker.
    shared: Arc<Shared>,
    /// The last identifier given to a page.
    next: AtomicU64,
    /// Whether the page's Global Privacy Control value is on, so each request
    /// carries `Sec-GPC: 1`. The value is page state set by the realm.
    gpc: AtomicBool,
    /// Number of requests that reached the finished queue and that a realm
    /// took, so a host knows what is still in flight.
    settled: AtomicU64,
    /// The base URL that a relative page URL resolves against.
    base: Option<Url>,
    /// The client the worker sends with.
    ///
    /// The page holds the same client, because `document.cookie` reads the jar
    /// of the page from the thread that runs its scripts.
    client: Arc<Client>,
}

impl HttpNetwork {
    /// Creates a network with no base URL.
    ///
    /// A page request must name an absolute `http:` URL, because nothing here
    /// knows the URL of the page.
    #[must_use]
    pub fn new() -> Self {
        Self::build(None, Client::new())
    }

    /// Creates a network whose relative page URLs resolve against `base`.
    ///
    /// The host passes the URL of the document it loads, such as the origin of
    /// its test server, so `fetch("data.json")` in the page reaches it.
    ///
    /// # Errors
    ///
    /// Returns [`EngineError::InvalidUrl`] when `base` does not parse.
    pub fn with_base(base: &str) -> Result<Self, EngineError> {
        let url = Url::parse(base).map_err(|_| EngineError::InvalidUrl {
            url: base.to_owned(),
        })?;
        Ok(Self::build(Some(url), Client::new()))
    }

    /// Creates a network whose relative page URLs resolve against `base` and
    /// whose requests use `client`.
    ///
    /// A host with its own TLS roots or host mappings builds the client first
    /// and hands it over here.
    ///
    /// # Errors
    ///
    /// Returns [`EngineError::InvalidUrl`] when `base` does not parse.
    pub fn with_base_and_client(base: &str, client: Client) -> Result<Self, EngineError> {
        let url = Url::parse(base).map_err(|_| EngineError::InvalidUrl {
            url: base.to_owned(),
        })?;
        Ok(Self::build(Some(url), client))
    }

    /// Builds a network with an optional base URL.
    fn build(base: Option<Url>, client: Client) -> Self {
        Self {
            jobs: OnceLock::new(),
            shared: Arc::new(Shared::default()),
            next: AtomicU64::new(0),
            settled: AtomicU64::new(0),
            gpc: AtomicBool::new(false),
            base,
            client: Arc::new(client),
        }
    }

    /// Returns the cookies a page reads through `document.cookie` for `url`.
    ///
    /// The form is `name=value` pairs separated by `; `, without the `HttpOnly`
    /// cookies a script may not read. A page with no cookie of that URL gets an
    /// empty string.
    #[must_use]
    pub fn cookies_for(&self, url: &str) -> String {
        self.client.cookies_for(url)
    }

    /// Stores one `Set-Cookie` field against `url`, as `document.cookie` does.
    pub fn store_cookie(&self, url: &str, field: &str) {
        self.client.store_cookie(url, field);
    }

    /// Returns the cookies a document reads through `document.cookie` for
    /// `url`, from the jar its storage access context reaches.
    #[must_use]
    pub fn cookies_for_document(
        &self,
        url: &str,
        top_level_origin: &str,
        document_origin: &str,
        has_access: bool,
    ) -> String {
        self.client
            .cookies_for_document(url, top_level_origin, document_origin, has_access)
    }

    /// Stores one `Set-Cookie` field that a page script wrote, in the jar its
    /// storage access context reaches.
    pub fn store_cookie_document(
        &self,
        url: &str,
        field: &str,
        top_level_origin: &str,
        document_origin: &str,
        has_access: bool,
    ) {
        self.client.store_cookie_for_document(
            url,
            field,
            top_level_origin,
            document_origin,
            has_access,
        );
    }

    /// Records one storage access rule of the test driver.
    pub fn set_storage_access(&self, origin: &str, embedding_origin: &str, blocked: bool) {
        self.client
            .set_storage_access(origin, embedding_origin, blocked);
    }

    /// Turns the Global Privacy Control request signal on or off.
    ///
    /// The realm writes this value on its network when the page's
    /// `navigator.globalPrivacyControl` changes. Every request built while it
    /// is on carries `Sec-GPC: 1`; while it is off the field is absent.
    pub fn set_global_privacy_control(&self, enabled: bool) {
        self.gpc.store(enabled, Ordering::Relaxed);
    }

    /// Reports whether requests of this network carry `Sec-GPC: 1`.
    #[must_use]
    pub fn global_privacy_control(&self) -> bool {
        self.gpc.load(Ordering::Relaxed)
    }

    /// Returns the channel to the worker, and starts the worker once.
    fn sender(&self) -> Sender<Job> {
        if let Some(sender) = self.jobs.get() {
            return sender.clone();
        }
        let shared = Arc::clone(&self.shared);
        let base = self.base.clone();
        let client = Arc::clone(&self.client);
        self.jobs
            .get_or_init(|| {
                let (sender, receiver) = channel();
                let receiver = Arc::new(Mutex::new(receiver));
                for index in 0..WORKERS {
                    let receiver = Arc::clone(&receiver);
                    let shared = Arc::clone(&shared);
                    let base = base.clone();
                    let client = Arc::clone(&client);
                    let _ = thread::Builder::new()
                        .name(format!("zip-net-{index}"))
                        .spawn(move || worker(receiver, shared, base, client));
                }
                sender
            })
            .clone()
    }

    /// Reports whether a request has no response yet.
    ///
    /// A host that drives an event loop calls this after a step, so it keeps a
    /// file alive for a request that is still on the wire instead of ending on
    /// an empty timer queue.
    #[must_use]
    pub fn pending(&self) -> bool {
        if self.started() > self.settled() {
            return true;
        }
        let Ok(state) = self.shared.webtransport.lock() else {
            return false;
        };
        !state.sessions.is_empty() || !state.events.is_empty()
    }

    /// Returns how many requests a page started.
    fn started(&self) -> u64 {
        self.next.load(Ordering::Relaxed)
    }

    /// Returns how many responses a realm took.
    fn settled(&self) -> u64 {
        self.settled.load(Ordering::Relaxed)
    }

    /// Lends one network to several pages.
    #[must_use]
    pub fn shared(self) -> SharedNetwork {
        SharedNetwork(Arc::new(self))
    }
}

impl Default for HttpNetwork {
    fn default() -> Self {
        Self::new()
    }
}

impl Network for HttpNetwork {
    fn start(&self, request: Request) -> RequestId {
        let id = RequestId::new(self.next.fetch_add(1, Ordering::Relaxed) + 1);
        let job = Job {
            id,
            request,
            gpc: self.global_privacy_control(),
        };
        if self.sender().send(job).is_err() {
            self.shared
                .push(id, Err(NetError::Failed("the network stopped".to_owned())));
        }
        id
    }

    fn take_finished(&self, into: &mut Vec<(RequestId, Result<Response, NetError>)>) {
        if let Ok(mut finished) = self.shared.finished.lock() {
            self.settled
                .fetch_add(finished.len() as u64, Ordering::Relaxed);
            into.append(&mut finished);
        }
    }

    fn take_parts(&self, into: &mut Vec<(RequestId, ResponsePart)>) {
        if let Ok(mut parts) = self.shared.parts.lock() {
            into.append(&mut parts);
        }
    }

    fn websocket_echo(&self, url: &str, message: &str) -> Option<String> {
        self.client.websocket_echo(url, message)
    }

    fn send_blocking(&self, request: Request) -> Result<Response, NetError> {
        // A synchronous `XMLHttpRequest` blocks its page by design, so it waits
        // here instead of on the worker thread.
        let token = CancelToken::new();
        send(
            &self.client,
            self.base.as_ref(),
            &request,
            &token,
            self.global_privacy_control(),
        )
    }

    fn advance_time(&self, millis: u64) {
        self.client.advance_time(millis);
    }

    fn set_global_privacy_control(&self, enabled: bool) {
        HttpNetwork::set_global_privacy_control(self, enabled);
    }

    fn cancel(&self, id: RequestId) {
        self.shared.cancel(id);
    }

    fn webtransport_start(&self, request: WebTransportRequest) -> Result<u64, NetError> {
        let options = zip_net::WebTransportOptions {
            protocols: request.protocols,
            origin: request.origin,
            server_certificate_hashes: request.server_certificate_hashes,
            headers: request.headers,
            anticipated_bidi: request.anticipated_bidi,
            anticipated_uni: request.anticipated_uni,
        };
        let session = self
            .client
            .webtransport_connect(&request.url, &options)
            .map_err(|error| NetError::Failed(error.to_string()))?;
        let mut state = self
            .shared
            .webtransport
            .lock()
            .map_err(|_| NetError::Unavailable)?;
        state.next += 1;
        let id = state.next;
        state.sessions.insert(id, session);
        Ok(id)
    }

    fn webtransport_command(&self, id: u64, command: WebTransportCommand) -> Result<(), NetError> {
        let mut state = self
            .shared
            .webtransport
            .lock()
            .map_err(|_| NetError::Unavailable)?;
        let sent = state
            .sessions
            .get(&id)
            .is_some_and(|session| session.send(net_command(command)));
        if sent {
            Ok(())
        } else {
            state.sessions.remove(&id);
            Err(NetError::Failed("the session stopped".to_owned()))
        }
    }

    fn take_webtransport_events(&self, into: &mut Vec<(u64, WebTransportEvent)>) {
        let Ok(mut state) = self.shared.webtransport.lock() else {
            return;
        };
        let mut finished = Vec::new();
        let mut pending = Vec::new();
        for (id, session) in &state.sessions {
            for event in session.take_events() {
                if matches!(
                    event,
                    zip_net::WebTransportEvent::Closed { .. }
                        | zip_net::WebTransportEvent::ConnectFailed { .. }
                        | zip_net::WebTransportEvent::ConnectError(_)
                ) {
                    finished.push(*id);
                }
                pending.push((*id, net_event(event)));
            }
        }
        state.events.extend(pending);
        for id in finished {
            state.sessions.remove(&id);
        }
        into.append(&mut state.events);
    }
}

/// Turns one page command into the command of `zip-net`.
fn net_command(command: WebTransportCommand) -> zip_net::WebTransportCommand {
    match command {
        WebTransportCommand::OpenBidi(id) => zip_net::WebTransportCommand::OpenBidi(id),
        WebTransportCommand::OpenUni(id) => zip_net::WebTransportCommand::OpenUni(id),
        WebTransportCommand::Write { id, data } => zip_net::WebTransportCommand::Write { id, data },
        WebTransportCommand::Finish(id) => zip_net::WebTransportCommand::Finish(id),
        WebTransportCommand::Reset { id, code } => zip_net::WebTransportCommand::Reset { id, code },
        WebTransportCommand::Stop { id, code } => zip_net::WebTransportCommand::Stop { id, code },
        WebTransportCommand::Datagram(data) => zip_net::WebTransportCommand::Datagram(data),
        WebTransportCommand::ExportKeyingMaterial {
            request,
            label,
            context,
            length,
        } => zip_net::WebTransportCommand::ExportKeyingMaterial {
            request,
            label,
            context,
            length,
        },
        WebTransportCommand::Close { code, reason } => {
            zip_net::WebTransportCommand::Close { code, reason }
        }
    }
}

/// Turns one session event into the event of the page bridge.
fn net_event(event: zip_net::WebTransportEvent) -> WebTransportEvent {
    match event {
        zip_net::WebTransportEvent::Ready {
            status,
            protocol,
            headers,
            max_datagram_size,
        } => WebTransportEvent::Ready {
            status,
            protocol,
            headers,
            max_datagram_size,
        },
        zip_net::WebTransportEvent::KeyingMaterial {
            request,
            data,
            error,
        } => WebTransportEvent::KeyingMaterial {
            request,
            data,
            error,
        },
        zip_net::WebTransportEvent::ConnectFailed { status, headers } => {
            WebTransportEvent::ConnectFailed { status, headers }
        }
        zip_net::WebTransportEvent::ConnectError(message) => {
            WebTransportEvent::ConnectError(message)
        }
        zip_net::WebTransportEvent::Stream {
            id,
            readable,
            writable,
        } => WebTransportEvent::Stream {
            id,
            readable,
            writable,
        },
        zip_net::WebTransportEvent::StreamOpened { id, error } => {
            WebTransportEvent::StreamOpened { id, error }
        }
        zip_net::WebTransportEvent::Data { id, data } => WebTransportEvent::Data { id, data },
        zip_net::WebTransportEvent::Finish { id } => WebTransportEvent::Finish { id },
        zip_net::WebTransportEvent::Reset { id, error_code } => {
            WebTransportEvent::Reset { id, error_code }
        }
        zip_net::WebTransportEvent::StopSending { id, error_code } => {
            WebTransportEvent::StopSending { id, error_code }
        }
        zip_net::WebTransportEvent::Datagram(data) => WebTransportEvent::Datagram(data),
        zip_net::WebTransportEvent::Draining => WebTransportEvent::Draining,
        zip_net::WebTransportEvent::Closed { code, reason } => {
            WebTransportEvent::Closed { code, reason }
        }
        zip_net::WebTransportEvent::Error(message) => WebTransportEvent::Error(message),
    }
}

impl CookieBridge for HttpNetwork {
    fn cookies_for(&self, url: &str) -> String {
        self.client.cookies_for(url)
    }

    fn store_cookie(&self, url: &str, field: &str) {
        self.client.store_cookie(url, field);
    }

    fn cookies_for_document(
        &self,
        url: &str,
        top_level_origin: &str,
        document_origin: &str,
        has_access: bool,
    ) -> String {
        self.client
            .cookies_for_document(url, top_level_origin, document_origin, has_access)
    }

    fn store_cookie_document(
        &self,
        url: &str,
        field: &str,
        top_level_origin: &str,
        document_origin: &str,
        has_access: bool,
    ) {
        self.client.store_cookie_for_document(
            url,
            field,
            top_level_origin,
            document_origin,
            has_access,
        );
    }

    fn set_storage_access(&self, origin: &str, embedding_origin: &str, blocked: bool) {
        self.client
            .set_storage_access(origin, embedding_origin, blocked);
    }
}

/// One network lent to several pages.
///
/// The box that a realm takes owns the clone, not the network, so one worker
/// serves every page that a host lends it to.
#[derive(Clone)]
pub struct SharedNetwork(Arc<HttpNetwork>);
