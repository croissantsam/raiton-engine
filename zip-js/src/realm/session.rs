use super::*;

/// The result of one evaluation in a [`ScriptRealm`].
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct ScriptEvaluation {
    /// The completion value converted to text, or `None` when it is undefined.
    pub completion: Option<String>,
    /// Number of `document.write` calls this evaluation made.
    pub document_writes: usize,
    /// Number of bytes this evaluation passed to `document.write`.
    pub bytes_written: usize,
    /// Number of DOM nodes this evaluation created or imported.
    pub nodes_added: usize,
}

/// A page's JavaScript realm, kept open across evaluations.
///
/// Stops the script that runs in a realm from another thread.
///
/// A host uses it to end a script that does not return, such as a loop the
/// page started. The evaluation that the stop interrupts returns a typed
/// [`ScriptError`]; the realm stays open and can run more scripts after
/// [`ScriptAbort::resume`].
#[derive(Clone)]
pub struct ScriptAbort {
    pub(crate) handle: v8::IsolateHandle,
}

impl ScriptAbort {
    /// Stops the running script. Returns `false` when the isolate is gone.
    pub fn terminate(&self) -> bool {
        self.handle.terminate_execution()
    }

    /// Lets the realm run scripts again after [`terminate`](Self::terminate).
    pub fn resume(&self) -> bool {
        self.handle.cancel_terminate_execution()
    }
}

/// The realm keeps its globals and its microtask queue. V8 runs pending
/// promise jobs after each evaluation returns to the host, so one evaluation
/// can start a promise and a later evaluation can read its effect. Dropping
/// the realm writes every document change back to the page.
///
/// Several realms can be open on a thread at the same time: each keeps its
/// document and its state under its own identifier. The document stays
/// private: an evaluation reports only safe summaries.
pub struct ScriptRealm<'a> {
    host: &'a mut dyn ScriptHost,
    context: Global<v8::Context>,
    isolate: Rc<RefCell<OwnedIsolate>>,
    id: u64,
    scripts: crate::eval::ScriptCache,
}

impl<'a> ScriptRealm<'a> {
    /// Returns true while a dedicated worker of this process runs on a thread.
    pub fn has_active_workers(&self) -> bool {
        crate::worker::has_active_threads()
    }

    /// Opens a realm over the document of a host, with no host objects.
    ///
    /// The host gives its document to the session, and takes it back when the
    /// realm closes.
    pub fn open(host: &'a mut dyn ScriptHost) -> Result<Self, ScriptError> {
        Self::open_with(host, crate::RealmHost::default())
    }

    /// Opens a realm over the document of a host, with its own host objects.
    ///
    /// The host gives its document to the session, and takes it back when the
    /// realm closes. `host_objects` carries the network, cookie bridge, page
    /// URL, window host and loaders of this realm. Another realm on the same
    /// thread can be open at the same time and keeps its own objects.
    pub fn open_with(
        host: &'a mut dyn ScriptHost,
        host_objects: crate::RealmHost,
    ) -> Result<Self, ScriptError> {
        let id = next_realm_id();
        let _activation = RealmActivation::enter(id);
        let Some(document) = host.take_document() else {
            return Err(ScriptError {
                name: "Error".to_owned(),
                message: "page has no document".to_owned(),
            });
        };
        crate::set_realm_host(host_objects);
        crate::begin(document);
        if let Some(page) = crate::with_session(|session| Some(session.page)).unwrap_or(None) {
            crate::connection::mark_subtree(page);
        }
        let shared_isolate = thread_isolate();
        let mut isolate = shared_isolate.borrow_mut();
        let installed = {
            let handle_scope = std::pin::pin!(v8::HandleScope::new(&mut *isolate));
            let scope = &mut handle_scope.init();
            let template = crate::named::prepare(scope);
            let options = v8::ContextOptions {
                global_template: Some(template),
                ..Default::default()
            };
            let context = v8::Context::new(scope, options);
            context.set_allow_generation_from_strings(false);
            let scope = &mut v8::ContextScope::new(scope, context);
            super::persistent::install_context(scope, context).map(|()| Global::new(scope, context))
        };
        let context = match installed {
            Ok(context) => context,
            Err(error) => {
                let session = crate::end();
                crate::clear_realm();
                if let Some(session) = session {
                    host.restore_document(session.document);
                }
                return Err(error);
            }
        };
        drop(isolate);
        Ok(Self {
            host,
            context,
            isolate: shared_isolate,
            id,
            scripts: crate::eval::ScriptCache::default(),
        })
    }

    /// Advances the network of the page by one step and returns the number of
    /// responses, response pieces and V8 platform tasks it ran.
    ///
    /// A host runs this between timer steps, in the same loop, so a `fetch`
    /// resolves on the wire and its promise settles in the realm. A response or
    /// one of its pieces arrives on the worker of the network and waits here
    /// for a turn of the isolate, because V8 must not be entered from another
    /// thread.
    pub fn pump(&mut self) -> usize {
        let _activation = RealmActivation::enter(self.id);
        let mut isolate = self.isolate.borrow_mut();
        let finished = crate::net::take_finished();
        let parts = crate::net::take_parts();
        let webtransport = crate::net::take_webtransport_events();
        // V8 background work (a WebAssembly.compile, for one) finishes on
        // platform tasks, not on promise jobs: run what is ready without
        // blocking, then let its promise jobs settle below. This runs
        // before the scope opens, because the scope borrows the isolate.
        // A file can chain hundreds of compilations, so drain every task
        // that is ready in this turn, with a bound: one task per turn
        // would cost a turn per module and could exhaust the stall budget
        // of the host loop.
        let platform = v8::V8::get_current_platform();
        let mut ran_task = false;
        for _ in 0..TASKS_PER_TURN {
            if !v8::Platform::pump_message_loop(&platform, &isolate, false) {
                break;
            }
            ran_task = true;
        }
        let delivered = finished.len() + parts.len() + webtransport.len();
        let mut count = delivered;
        let handle_scope = std::pin::pin!(v8::HandleScope::new(&mut *isolate));
        let scope = &mut handle_scope.init();
        let context = Local::new(scope, &self.context);
        let scope = &mut v8::ContextScope::new(scope, context);
        for (id, part) in parts {
            crate::net::part(scope, id, part);
        }
        for (id, result) in finished {
            crate::net::settle(scope, id, result);
        }
        for (id, event) in webtransport {
            crate::net::deliver_webtransport(scope, id, event);
        }
        count += crate::webrtc::pump(scope);
        count += crate::worker::pump(scope);
        // Frame realms use the engine's own timers (the harness replaces the
        // page timers), so their due timers run on every pump turn.
        count += crate::timers::run_due(scope, 64);
        let picked = crate::eyedropper::pump(scope);
        count += picked;
        let keyboard = crate::virtual_keyboard::pump(scope);
        count += keyboard;
        if ran_task || delivered > 0 || picked > 0 || keyboard > 0 {
            count += 1;
            scope.perform_microtask_checkpoint();
        }
        count
    }

    /// Runs a microtask checkpoint in the realm.
    ///
    /// This processes the microtask queue, resolving promises and running
    /// any queued microtasks. Useful for tests that need to advance promise
    /// state without a timer step.
    pub fn run_microtasks(&mut self) {
        let _activation = RealmActivation::enter(self.id);
        let mut isolate = self.isolate.borrow_mut();
        let handle_scope = std::pin::pin!(v8::HandleScope::new(&mut *isolate));
        let scope = &mut handle_scope.init();
        let context = Local::new(scope, &self.context);
        let scope = &mut v8::ContextScope::new(scope, context);
        scope.perform_microtask_checkpoint();
    }

    /// Parses `html` as the page document and runs its scripts as the parser
    /// reads them.
    ///
    /// A script runs when the parser reaches its end tag, before the next
    /// token is read. The parser writes reach `MutationObserver` before the
    /// next script, and microtasks run before and after each script. The final
    /// tree replaces the document of the page.
    pub fn parse_html(&mut self, html: &str) {
        let _activation = RealmActivation::enter(self.id);
        let mut isolate = self.isolate.borrow_mut();
        let handle_scope = std::pin::pin!(v8::HandleScope::new(&mut *isolate));
        let scope = &mut handle_scope.init();
        let context = Local::new(scope, &self.context);
        let scope = &mut v8::ContextScope::new(scope, context);
        crate::live_parser::parse_html_live(scope, html);
    }

    /// Parses `xml` as the page document and runs its XHTML scripts as the
    /// parser reads them.
    ///
    /// Returns `false` when the text is not well formed; the page document
    /// keeps the part that was parsed.
    #[must_use]
    pub fn parse_xml(&mut self, xml: &str) -> bool {
        let _activation = RealmActivation::enter(self.id);
        let mut isolate = self.isolate.borrow_mut();
        let handle_scope = std::pin::pin!(v8::HandleScope::new(&mut *isolate));
        let scope = &mut handle_scope.init();
        let context = Local::new(scope, &self.context);
        let scope = &mut v8::ContextScope::new(scope, context);
        crate::live_parser::parse_xml_live(scope, xml)
    }

    /// Runs the script elements of the page document once, in tree order,
    /// in the open realm.
    ///
    /// The host calls this at the end of navigation over a document that the
    /// engine parsed. An inline script and a synchronous external script run in
    /// the realm; the changes the scripts make to the document, such as the
    /// title and the attributes, stay after the realm closes. Listeners and
    /// timers do not outlive this call.
    pub fn run_document_scripts(&mut self) {
        let _activation = RealmActivation::enter(self.id);
        let mut isolate = self.isolate.borrow_mut();
        let handle_scope = std::pin::pin!(v8::HandleScope::new(&mut *isolate));
        let scope = &mut handle_scope.init();
        let context = Local::new(scope, &self.context);
        let scope = &mut v8::ContextScope::new(scope, context);
        let _ = crate::js_modules::call_host(scope, "__zipRunDocumentScripts");
        scope.perform_microtask_checkpoint();
    }

    /// Returns a handle that stops the running script from another thread.
    pub fn abort_handle(&self) -> ScriptAbort {
        ScriptAbort {
            handle: self.isolate.borrow().thread_safe_handle(),
        }
    }

    /// Evaluates one script and returns its completion and counts.
    ///
    /// The counts cover this evaluation only. V8 runs pending promise jobs
    /// before this method returns. A thrown or unparsable script returns a
    /// typed [`ScriptError`] and the realm stays usable.
    pub fn eval(&mut self, source: &str) -> Result<ScriptEvaluation, ScriptError> {
        let _activation = RealmActivation::enter(self.id);
        let mut isolate = self.isolate.borrow_mut();
        let (writes_before, bytes_before, nodes_before) = crate::counts();
        let scripts = &mut self.scripts;
        let completion = {
            let handle_scope = std::pin::pin!(v8::HandleScope::new(&mut *isolate));
            let scope = &mut handle_scope.init();
            let context = Local::new(scope, &self.context);
            let scope = &mut v8::ContextScope::new(scope, context);
            scripts.eval(scope, source)?
        };
        let (writes, bytes, nodes) = crate::counts();
        Ok(ScriptEvaluation {
            completion,
            document_writes: writes.saturating_sub(writes_before),
            bytes_written: bytes.saturating_sub(bytes_before),
            nodes_added: nodes.saturating_sub(nodes_before),
        })
    }
}

impl Drop for ScriptRealm<'_> {
    fn drop(&mut self) {
        let _activation = RealmActivation::enter(self.id);
        let animations = {
            let mut isolate = self.isolate.borrow_mut();
            let handle_scope = std::pin::pin!(v8::HandleScope::new(&mut *isolate));
            let scope = &mut handle_scope.init();
            let context = Local::new(scope, &self.context);
            let scope = &mut v8::ContextScope::new(scope, context);
            crate::smil::snapshot(scope)
        };
        let webvtt = {
            let mut isolate = self.isolate.borrow_mut();
            let handle_scope = std::pin::pin!(v8::HandleScope::new(&mut *isolate));
            let scope = &mut handle_scope.init();
            let context = Local::new(scope, &self.context);
            let scope = &mut v8::ContextScope::new(scope, context);
            crate::webvtt::snapshot_active(scope)
        };
        crate::worker::shutdown();
        let session = crate::end();
        crate::realm::close_frame_realms();
        self.host.set_svg_animations(animations);
        self.host.set_webvtt_snapshot(webvtt);
        if let Some(session) = session {
            self.host.restore_document(session.document);
        }
    }
}
