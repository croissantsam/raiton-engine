use super::*;

/// The most V8 platform tasks one `pump` runs before it returns to the host.
///
/// A task is a background job, such as the compilation of one WebAssembly
/// module. A test file can chain hundreds of them, so a turn drains every
/// task that is ready; the bound keeps one turn from running forever.
pub(crate) const TASKS_PER_TURN: usize = 256;

/// The contexts of the frame realms of one page realm.
pub(crate) type FrameRealms = RefCell<Vec<(u32, Global<Context>)>>;

/// The realms of the frame documents of the open page realm, by document
/// root. A frame realm lives as long as the page realm that owns it.
pub(crate) static FRAME_REALMS: RealmLocal<FrameRealms> = RealmLocal::new(Default::default);
/// The security token of the open page realm, shared by its frame realms.
pub(crate) static ORIGIN_TOKEN: RealmLocal<RefCell<Option<Global<v8::Value>>>> =
    RealmLocal::new(Default::default);
/// The context of the page realm of the open isolate.
///
/// A frame realm needs it to build the wrapper of a page node, and the page
/// needs it to build the wrapper of a frame node.
pub(crate) static PAGE_REALM: RealmLocal<RefCell<Option<Global<Context>>>> =
    RealmLocal::new(Default::default);
/// One weak wrapper per node, shared by every realm of the page.
///
/// A node has one wrapper in a browser, whichever realm reads it, and the
/// object carries the prototypes of the realm that owns the node. The table
/// is indexed by node id, so it holds one slot per node of the session
/// arena and is freed with the realm. A weak handle keeps a wrapper that
/// the page still holds, and lets the collector free the wrappers of nodes
/// the page dropped: a test file that builds many trees must not retain
/// every wrapper until the realm closes.
pub(crate) static NODE_WRAPPERS: RealmLocal<RefCell<Vec<Option<Weak<Object>>>>> =
    RealmLocal::new(Default::default);
/// The realm root of a document root that is neither the page nor a frame:
/// a document a script made, whose realm is the realm that made it.
pub(crate) static DOCUMENT_REALMS: RealmLocal<RefCell<HashMap<u32, u32>>> =
    RealmLocal::new(Default::default);
/// The creation realm of a node whose node document changed after its
/// creation. The key is the realm root of its node document at creation.
pub(crate) static CREATION_REALMS: RealmLocal<RefCell<HashMap<u32, u32>>> =
    RealmLocal::new(Default::default);
/// The node document a creator noted for the root of a detached tree, so a
/// later adoption reads the document the node leaves.
pub(crate) static OWNER_DOCUMENTS: RealmLocal<RefCell<HashMap<u32, u32>>> =
    RealmLocal::new(Default::default);
/// The inert document that owns the contents of the templates of one
/// document. A template-contents owner document maps to itself, so a
/// template inside template contents keeps the same owner.
pub(crate) static TEMPLATE_OWNERS: RealmLocal<RefCell<HashMap<u32, u32>>> =
    RealmLocal::new(Default::default);

thread_local! {
    /// The shared isolate of the realms open on this thread. Each realm has
    /// its own context and its own state, but one isolate serves them all: V8
    /// enters an isolate when it is made, so a second isolate on the same
    /// thread would sit above the first in the isolate stack. The weak handle
    /// lets the isolate go when its last realm closes.
    static ISOLATE: RefCell<Option<std::rc::Weak<RefCell<OwnedIsolate>>>> =
        const { RefCell::new(None) };
}

/// Returns the shared isolate of this thread, and makes it when none is live.
pub(crate) fn thread_isolate() -> Rc<RefCell<OwnedIsolate>> {
    let existing = ISOLATE.with(|cell| cell.borrow().as_ref().and_then(std::rc::Weak::upgrade));
    if let Some(isolate) = existing {
        return isolate;
    }
    crate::initialize_v8();
    let mut isolate = v8::Isolate::new(Default::default());
    crate::csp::install_codegen_callbacks(&mut isolate);
    crate::es_modules::install(&mut isolate);
    let shared = Rc::new(RefCell::new(isolate));
    ISOLATE.with(|cell| *cell.borrow_mut() = Some(Rc::downgrade(&shared)));
    shared
}

/// Drops the realm maps and wrappers of the realm that is closing.
pub(crate) fn clear_realm_state() {
    FRAME_REALMS.clear_active();
    ORIGIN_TOKEN.clear_active();
    PAGE_REALM.clear_active();
    NODE_WRAPPERS.clear_active();
    crate::bindings::clear_templates();
    DOCUMENT_REALMS.clear_active();
    CREATION_REALMS.clear_active();
    OWNER_DOCUMENTS.clear_active();
    TEMPLATE_OWNERS.clear_active();
}

/// The security token that every realm of one page shares.
///
/// Two contexts with the same token reach each other's objects, as two
/// documents of one origin do. V8 compares tokens by identity, so one page
/// makes one token object and every frame realm gets that same object: a token
/// of its own in each realm throws `TypeError: no access` when the page reads a
/// node that lives in a frame, and the other way round.
pub(crate) fn origin_token<'s>(scope: &mut PinScope<'s, '_>) -> Option<Local<'s, v8::Value>> {
    if let Some(token) =
        ORIGIN_TOKEN.with(|cell| cell.borrow().as_ref().map(|token| Local::new(scope, token)))
    {
        return Some(token);
    }
    let token: Local<v8::Value> = v8::String::new(scope, "zip:same-origin")?.into();
    ORIGIN_TOKEN.with(|cell| *cell.borrow_mut() = Some(Global::new(scope, token)));
    Some(token)
}
