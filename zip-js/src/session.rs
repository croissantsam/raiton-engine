//! The per-realm session that holds the document during a script execution.

use crate::realm_local::RealmLocal;
use crate::services::SERVICES;
use crate::{
    connection, custom_elements, es_modules, named, net, realm, shadow, streaming, sw, url_api,
    urlpattern, worker,
};
use std::cell::RefCell;
use zip_dom::{Document, NodeId};

static SESSION: RealmLocal<RefCell<Option<Session>>> = RealmLocal::new(Default::default);

/// Mutable state shared by the bindings during one script execution.
pub(crate) struct Session {
    pub(crate) document: Document,
    /// The root of the page document. Every other document root of the store
    /// was made by a script, and the page root is the one the host loaded.
    pub(crate) page: NodeId,
    pub(crate) writes: usize,
    pub(crate) bytes: usize,
    /// Input collected by `document.write` on a document without a live parser.
    pub(crate) write_inputs: std::collections::HashMap<NodeId, String>,
    /// The serialized document after the last write, to spot script changes.
    pub(crate) write_snapshots: std::collections::HashMap<NodeId, String>,
}

/// Installs `document` into the session and returns the starting node count.
pub(crate) fn begin(document: Document) -> usize {
    let nodes_before = document.node_count();
    let page = document.root();
    SESSION.with(|cell| {
        *cell.borrow_mut() = Some(Session {
            document,
            page,
            writes: 0,
            bytes: 0,
            write_inputs: std::collections::HashMap::new(),
            write_snapshots: std::collections::HashMap::new(),
        });
    });
    nodes_before
}

/// Removes and returns the session state after a script finishes.
pub(crate) fn end() -> Option<Session> {
    SESSION.with(|cell| cell.borrow_mut().take())
}

/// Drops the realm-local state of the closing realm.
pub(crate) fn clear_realm() {
    SESSION.clear_active();
    SERVICES.clear_active();
    named::clear();
    crate::dataset::clear();
    crate::js_modules::clear();
    es_modules::clear();
    net::clear();
    connection::clear();
    custom_elements::clear();
    shadow::clear();
    streaming::clear();
    sw::clear();
    crate::permissions::clear();
    crate::storage::clear();
    crate::storage_manager::clear();
    crate::gpc::clear();
    crate::storage_access::clear();
    crate::push::clear();
    url_api::clear();
    urlpattern::clear();
    worker::clear();
    crate::timers::clear();
    realm::clear_realm_state();
}

/// Reads from the current session.
pub(crate) fn with_session<T>(read: impl FnOnce(&Session) -> T) -> Option<T> {
    SESSION.with(|cell| cell.borrow().as_ref().map(read))
}

/// Mutates the current session.
pub(crate) fn with_session_mut<T>(update: impl FnOnce(&mut Session) -> T) -> Option<T> {
    SESSION.with(|cell| cell.borrow_mut().as_mut().map(update))
}

/// Returns the write counts and node count of the current session.
pub(crate) fn counts() -> (usize, usize, usize) {
    with_session(|session| (session.writes, session.bytes, session.document.node_count()))
        .unwrap_or((0, 0, 0))
}
