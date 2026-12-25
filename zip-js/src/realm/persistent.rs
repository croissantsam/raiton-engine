//! A persistent page realm whose host keeps the document between calls.
//!
//! The V8 context, its globals, its event listeners and its timer queue stay
//! alive until the realm closes. Each call lends the host document to the
//! realm for its duration only, so the page can render and navigate between
//! calls while the realm keeps its state.

use super::*;

/// Installs the globals of a page realm over the open session.
///
/// A frame realm shares the origin token, so a frame reaches the page and the
/// page reaches a frame, as two documents of one origin do. A timer function
/// is installed here, before the receiver guards, so the guards wrap it.
pub(super) fn install_context(
    scope: &mut PinScope<'_, '_>,
    context: Local<Context>,
) -> Result<(), ScriptError> {
    if let Some(token) = origin_token(scope) {
        context.set_security_token(token);
    }
    let installed = crate::bindings::install(scope, context)
        .and_then(|()| crate::mixed::install(scope))
        .and_then(|()| crate::media::install(scope))
        .and_then(|()| crate::crypto::install_lazy(scope))
        .and_then(|()| crate::named::install(scope))
        .and_then(|()| crate::custom_elements::install(scope))
        .and_then(|()| crate::url_api::install(scope))
        .and_then(|()| crate::urlpattern::install(scope))
        .and_then(|()| crate::search_params::install(scope))
        .and_then(|()| crate::blob::install(scope))
        .and_then(|()| crate::encode::install(scope))
        .and_then(|()| crate::cookie::install(scope))
        .and_then(|()| crate::net::install(scope))
        .and_then(|()| crate::font_math::install(scope))
        .and_then(|()| crate::wasm::install_lazy(scope))
        .and_then(|()| crate::xhr::install(scope))
        .and_then(|()| crate::events::install(scope))
        .and_then(|()| crate::midi::install(scope))
        .and_then(|()| crate::webcodecs::install(scope))
        .and_then(|()| crate::webvtt::install(scope))
        .and_then(|()| crate::webrtc::install_ice(scope))
        .map(|()| crate::interfaces::document_installed(scope))
        .and_then(|()| crate::worker::install(scope))
        .and_then(|()| crate::window::install(scope))
        .and_then(|()| crate::timers::install(scope))
        .and_then(|()| crate::broadcast::install(scope))
        .and_then(|()| crate::fenced_frame::install(scope))
        .and_then(|()| crate::intersection_observer::install(scope))
        .and_then(|()| crate::locks::install(scope))
        .and_then(|()| crate::history::install(scope))
        .and_then(|()| crate::abort::install(scope))
        .and_then(|()| crate::observable::install_lazy(scope))
        .and_then(|()| crate::xpath::install_lazy(scope))
        .and_then(|()| crate::serializer::install_lazy(scope))
        .and_then(|()| crate::canvas::install_lazy(scope))
        .and_then(|()| crate::geometry::install_lazy(scope))
        .and_then(|()| crate::audio::install_lazy(scope))
        .and_then(|()| crate::positional::install(scope))
        .and_then(|()| crate::navigation::install(scope))
        .and_then(|()| crate::viewport::install(scope))
        .and_then(|()| crate::window_management::install(scope))
        .and_then(|()| crate::streaming::install(scope))
        .and_then(|()| crate::permissions::install(scope))
        .and_then(|()| crate::payment::install_lazy(scope))
        .and_then(|()| crate::region_capture::install_lazy(scope))
        .and_then(|()| crate::eyedropper::install_lazy(scope))
        .and_then(|()| crate::storage_access::install(scope))
        .and_then(|()| crate::storage::install(scope))
        .and_then(|()| crate::sw::install(scope))
        .and_then(|()| crate::storage_manager::install(scope))
        .and_then(|()| crate::netinfo::install(scope))
        .and_then(|()| crate::accessibility::install(scope))
        .and_then(|()| crate::input::install(scope))
        .and_then(|()| crate::sensors::install(scope))
        .and_then(|()| crate::bluetooth::install(scope))
        .and_then(|()| crate::webhid::install(scope))
        .and_then(|()| crate::media_capabilities::install(scope))
        .and_then(|()| crate::badging::install(scope))
        .and_then(|()| crate::autoplay::install(scope))
        .and_then(|()| crate::audio_session::install(scope))
        .and_then(|()| crate::beacon::install(scope))
        .and_then(|()| crate::gpc::install(scope))
        .and_then(|()| crate::device_posture::install(scope))
        .and_then(|()| crate::virtual_keyboard::install(scope))
        .and_then(|()| crate::web_install::install(scope))
        .and_then(|()| crate::captured_mouse::install(scope))
        .and_then(|()| crate::delegated_ink::install(scope))
        .and_then(|()| crate::window::install_receivers(scope))
        .and_then(|()| crate::bindings::install_receivers(scope))
        .and_then(|()| crate::bindings::hide_interfaces(scope));
    if installed.is_ok() {
        // A frame realm builds the wrapper of a page node in this context, so
        // it needs this one from the page realm.
        PAGE_REALM.with(|cell| *cell.borrow_mut() = Some(Global::new(scope, context)));
    }
    installed
}

/// A page realm kept alive across host calls.
///
/// The realm owns its V8 context and its realm-local state, but not the
/// document: each call gives the host document to the realm and takes it back
/// when the call ends. Event listeners, timers and globals stay alive between
/// calls. Drop with [`PersistentRealm::close`] to write the SVG and WebVTT
/// snapshots to the host; dropping the value otherwise clears the realm state
/// without writing them.
pub struct PersistentRealm {
    context: Global<v8::Context>,
    isolate: Rc<RefCell<OwnedIsolate>>,
    id: u64,
    scripts: crate::eval::ScriptCache,
    closed: bool,
}

impl PersistentRealm {
    /// Opens a realm over the host document and gives the document back.
    ///
    /// The host objects stay installed in the realm for every later call.
    pub fn open(
        host: &mut dyn ScriptHost,
        host_objects: crate::RealmHost,
    ) -> Result<Self, ScriptError> {
        let id = next_realm_id();
        let _activation = RealmActivation::enter(id);
        crate::timers::mark_persistent();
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
        let installed = {
            let mut isolate = shared_isolate.borrow_mut();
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
            install_context(scope, context).map(|()| Global::new(scope, context))
        };
        let session = crate::end();
        let context = match installed {
            Ok(context) => context,
            Err(error) => {
                crate::clear_realm();
                if let Some(session) = session {
                    host.restore_document(session.document);
                }
                return Err(error);
            }
        };
        if let Some(session) = session {
            host.restore_document(session.document);
        }
        Ok(Self {
            context,
            isolate: shared_isolate,
            id,
            scripts: crate::eval::ScriptCache::default(),
            closed: false,
        })
    }

    /// Runs `run` in the realm with the host document lent to the session.
    ///
    /// Returns the value of `run` and the write and node counts across the
    /// call, read while the session still holds the document.
    fn run_in_session<R>(
        &mut self,
        host: &mut dyn ScriptHost,
        run: impl for<'s, 'i> FnOnce(&mut PinScope<'s, 'i>, &mut crate::eval::ScriptCache) -> R,
    ) -> Result<(R, (usize, usize, usize)), ScriptError> {
        let _activation = RealmActivation::enter(self.id);
        let Some(document) = host.take_document() else {
            return Err(ScriptError {
                name: "Error".to_owned(),
                message: "page has no document".to_owned(),
            });
        };
        crate::begin(document);
        let (writes_before, bytes_before, nodes_before) = crate::counts();
        let result = {
            let mut isolate = self.isolate.borrow_mut();
            let handle_scope = std::pin::pin!(v8::HandleScope::new(&mut *isolate));
            let scope = &mut handle_scope.init();
            let context = Local::new(scope, &self.context);
            let scope = &mut v8::ContextScope::new(scope, context);
            run(scope, &mut self.scripts)
        };
        let (writes, bytes, nodes) = crate::counts();
        let counts = (
            writes.saturating_sub(writes_before),
            bytes.saturating_sub(bytes_before),
            nodes.saturating_sub(nodes_before),
        );
        let session = crate::end();
        if let Some(session) = session {
            host.restore_document(session.document);
        }
        Ok((result, counts))
    }

    /// Evaluates one script in the realm and returns its completion and counts.
    pub fn eval(
        &mut self,
        host: &mut dyn ScriptHost,
        source: &str,
    ) -> Result<ScriptEvaluation, ScriptError> {
        let (evaluation, (document_writes, bytes_written, nodes_added)) =
            self.run_in_session(host, |scope, scripts| scripts.eval(scope, source))?;
        Ok(ScriptEvaluation {
            completion: evaluation?,
            document_writes,
            bytes_written,
            nodes_added,
        })
    }

    /// Dispatches one trusted mouse event at `node` from the host input path.
    ///
    /// The event carries viewport coordinates in CSS pixels. Returns `true`
    /// when the event was not canceled. Microtasks queued by listeners run
    /// before the call returns.
    pub fn dispatch_pointer(
        &mut self,
        host: &mut dyn ScriptHost,
        node: NodeId,
        kind: &str,
        x: f32,
        y: f32,
        button: i32,
    ) -> bool {
        let outcome = self.run_in_session(host, |scope, _| {
            let Some(function) = crate::js_modules::lookup(scope, "__zipPagePointer") else {
                return false;
            };
            let Some(function) = Local::<v8::Function>::try_from(function).ok() else {
                return false;
            };
            let target = crate::bindings::node_object(scope, node);
            let Some(kind) = crate::bindings::string(scope, kind) else {
                return false;
            };
            let args = [
                target.into(),
                kind.into(),
                v8::Number::new(scope, f64::from(x)).into(),
                v8::Number::new(scope, f64::from(y)).into(),
                v8::Integer::new(scope, button).into(),
            ];
            let result = {
                let try_catch = std::pin::pin!(v8::TryCatch::new(scope));
                let try_catch = try_catch.init();
                function
                    .call(&try_catch, v8::undefined(&try_catch).into(), &args)
                    .is_some_and(|value| value.is_true())
            };
            scope.perform_microtask_checkpoint();
            result
        });
        outcome.is_ok_and(|(value, _)| value)
    }

    /// Dispatches one trusted keyboard event from the host input path and
    /// applies its default action. Returns `false` when no input hook ran.
    pub fn dispatch_key(
        &mut self,
        host: &mut dyn ScriptHost,
        kind: &str,
        key: &str,
        code: &str,
        repeat: bool,
    ) -> bool {
        let outcome = self.run_in_session(host, |scope, _| {
            let Some(function) = crate::js_modules::lookup(scope, "__zipPageKey") else {
                return false;
            };
            let Some(function) = Local::<v8::Function>::try_from(function).ok() else {
                return false;
            };
            let (Some(kind), Some(key), Some(code)) = (
                crate::bindings::string(scope, kind),
                crate::bindings::string(scope, key),
                crate::bindings::string(scope, code),
            ) else {
                return false;
            };
            let args = [
                kind.into(),
                key.into(),
                code.into(),
                v8::Boolean::new(scope, repeat).into(),
            ];
            let result = {
                let try_catch = std::pin::pin!(v8::TryCatch::new(scope));
                let try_catch = try_catch.init();
                function
                    .call(&try_catch, v8::undefined(&try_catch).into(), &args)
                    .is_some_and(|value| value.is_true())
            };
            scope.perform_microtask_checkpoint();
            result
        });
        outcome.is_ok_and(|(value, _)| value)
    }

    /// Runs the script elements of the page document once, in tree order.
    pub fn run_document_scripts(&mut self, host: &mut dyn ScriptHost) {
        let _ = self.run_in_session(host, |scope, _| {
            let _ = crate::js_modules::run_with_host(
                scope,
                "(function (zipHost) { if (typeof zipHost.__zipRunDocumentScripts === 'function') zipHost.__zipRunDocumentScripts(); })",
            );
            scope.perform_microtask_checkpoint();
        });
    }

    /// Runs one turn of the page event loop: network work, timers and their
    /// microtasks, at most `budget` timer callbacks.
    pub fn tick(&mut self, host: &mut dyn ScriptHost, budget: usize) -> usize {
        let _activation = RealmActivation::enter(self.id);
        let Some(document) = host.take_document() else {
            return 0;
        };
        crate::begin(document);
        let work = {
            let mut isolate = self.isolate.borrow_mut();
            let platform = v8::V8::get_current_platform();
            let mut ran_task = false;
            for _ in 0..TASKS_PER_TURN {
                if !v8::Platform::pump_message_loop(&platform, &isolate, false) {
                    break;
                }
                ran_task = true;
            }
            let finished = crate::net::take_finished();
            let parts = crate::net::take_parts();
            let webtransport = crate::net::take_webtransport_events();
            let mut count = finished.len() + parts.len() + webtransport.len();
            if ran_task {
                count += 1;
            }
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
            let picked = crate::eyedropper::pump(scope);
            count += picked;
            let keyboard = crate::virtual_keyboard::pump(scope);
            count += keyboard;
            if ran_task || count > 0 {
                scope.perform_microtask_checkpoint();
            }
            let timers = crate::timers::run_due(scope, budget);
            count += timers;
            if timers > 0 {
                scope.perform_microtask_checkpoint();
            }
            count
        };
        let session = crate::end();
        if let Some(session) = session {
            host.restore_document(session.document);
        }
        work
    }

    /// Returns a handle that stops the running script from another thread.
    pub fn abort_handle(&self) -> ScriptAbort {
        ScriptAbort {
            handle: self.isolate.borrow().thread_safe_handle(),
        }
    }

    /// Closes the realm and writes its SVG and WebVTT snapshots to the host.
    ///
    /// The document is lent to the realm for the snapshots, then given back.
    /// If the host has no document, the snapshots stay empty.
    pub fn close(mut self, host: &mut dyn ScriptHost) {
        let _activation = RealmActivation::enter(self.id);
        let Some(document) = host.take_document() else {
            self.shutdown();
            return;
        };
        crate::begin(document);
        let snapshots = self.snapshot();
        close_frame_realms();
        self.closed = true;
        let session = crate::end();
        if let Some(session) = session {
            host.restore_document(session.document);
        }
        host.set_svg_animations(snapshots.0);
        host.set_webvtt_snapshot(snapshots.1);
    }

    /// Reads the SVG animation and WebVTT snapshots of the live realm.
    fn snapshot(&self) -> (Vec<(u32, String, String)>, crate::WebVttSnapshot) {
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
        (animations, webvtt)
    }

    /// Drops the realm-local state without taking snapshots.
    fn shutdown(&mut self) {
        if self.closed {
            return;
        }
        let _activation = RealmActivation::enter(self.id);
        close_frame_realms();
        self.closed = true;
    }
}

impl Drop for PersistentRealm {
    fn drop(&mut self) {
        self.shutdown();
    }
}
