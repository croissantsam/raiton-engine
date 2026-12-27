use super::*;
use std::cell::RefCell;

thread_local! {
    /// The frame script that is running, for `document.write` insertion.
    static CURRENT_FRAME_SCRIPTS: RefCell<Vec<NodeId>> = const { RefCell::new(Vec::new()) };
    /// Set while a frame mutation observer notification runs.
    static IN_FRAME_MUTATION: std::cell::Cell<bool> = const { std::cell::Cell::new(false) };
}

/// Returns whether a frame mutation observer callback is running now.
pub(crate) fn in_frame_mutation() -> bool {
    IN_FRAME_MUTATION.with(|cell| cell.get())
}

/// Returns the frame script that is running now, if any.
pub(crate) fn current_frame_script() -> Option<NodeId> {
    CURRENT_FRAME_SCRIPTS.with(|cell| cell.borrow().last().copied())
}

/// Opens the realm of a frame document, or returns the one it already has.
///
/// Every frame document gets its own V8 context over the shared session, so
/// `contentWindow` is a real window of a real realm: its globals, its
/// prototypes and its node wrappers belong to the frame, as a browser gives one
/// realm per window. Both realms see one document arena, so a `NodeId` stays
/// unique across them, and one node has one wrapper for the whole page.
pub(crate) fn open_frame_realm<'s>(
    scope: &mut PinScope<'s, '_>,
    root: NodeId,
) -> Result<Local<'s, Object>, ScriptError> {
    let existing =
        FRAME_REALMS.with(|cell| cell.borrow().iter().position(|(id, _)| *id == root.get()));
    if let Some(index) = existing {
        let context = FRAME_REALMS.with(|cell| Local::new(scope, &cell.borrow()[index].1));
        return Ok(context.global(scope));
    }
    prune_frame_realms(scope);
    let options = v8::ContextOptions {
        global_template: crate::named::global_template(scope),
        ..Default::default()
    };
    let context = Context::new(scope, options);
    context.set_allow_generation_from_strings(false);
    // Register the realm before installing its globals: the installers wrap
    // nodes of the frame document, and the wrapper cache chooses a realm from
    // this table. Without the entry, a node of the frame would take the realm
    // of the page that parsed the document.
    DOCUMENT_REALMS.with(|cell| {
        cell.borrow_mut().remove(&root.get());
    });
    let handle = Global::new(scope, context);
    FRAME_REALMS.with(|cell| cell.borrow_mut().push((root.get(), handle)));
    // The document was parsed in the page realm; drop the child wrappers the
    // page named-property guard made before the frame realm existed.
    forget_subtree_wrappers(root);
    let installed = {
        let scope = &mut v8::ContextScope::new(scope, context);
        (|| -> Result<(), ScriptError> {
            if let Some(token) = origin_token(scope) {
                context.set_security_token(token);
            }
            crate::bindings::install_with_root(scope, context, Some(root))?;
            crate::mixed::install(scope)?;
            crate::media::install(scope)?;
            crate::crypto::install_lazy(scope)?;
            crate::named::install(scope)?;
            crate::custom_elements::install(scope)?;
            crate::url_api::install(scope)?;
            crate::urlpattern::install(scope)?;
            crate::search_params::install(scope)?;
            crate::blob::install(scope)?;
            crate::encode::install(scope)?;
            crate::cookie::install(scope)?;
            crate::net::install(scope)?;
            crate::font_math::install(scope)?;
            crate::wasm::install_lazy(scope)?;
            crate::xhr::install(scope)?;
            crate::events::install(scope)?;
            crate::midi::install(scope)?;
            crate::webcodecs::install(scope)?;
            crate::webvtt::install(scope)?;
            crate::webrtc::install_ice(scope)?;
            crate::interfaces::document_installed(scope);
            crate::worker::install(scope)?;
            crate::window::install(scope)?;
            crate::broadcast::install(scope)?;
            crate::fenced_frame::install(scope)?;
            crate::intersection_observer::install(scope)?;
            crate::locks::install(scope)?;
            crate::history::install(scope)?;
            crate::abort::install(scope)?;
            crate::observable::install_lazy(scope)?;
            crate::xpath::install_lazy(scope)?;
            crate::serializer::install_lazy(scope)?;
            crate::canvas::install_lazy(scope)?;
            crate::geometry::install_lazy(scope)?;
            crate::audio::install_lazy(scope)?;
            crate::positional::install(scope)?;
            crate::navigation::install(scope)?;
            crate::viewport::install(scope)?;
            crate::window_management::install(scope)?;
            crate::streaming::install(scope)?;
            crate::permissions::install(scope)?;
            crate::payment::install_lazy(scope)?;
            crate::region_capture::install_lazy(scope)?;
            crate::eyedropper::install_lazy(scope)?;
            crate::storage_access::install(scope)?;
            crate::storage::install(scope)?;
            crate::sw::install(scope)?;
            crate::storage_manager::install(scope)?;
            crate::netinfo::install(scope)?;
            crate::accessibility::install(scope)?;
            crate::input::install(scope)?;
            crate::timers::install_persistent(scope)?;
            crate::sensors::install(scope)?;
            crate::bluetooth::install(scope)?;
            crate::webhid::install(scope)?;
            crate::media_capabilities::install(scope)?;
            crate::badging::install(scope)?;
            crate::autoplay::install(scope)?;
            crate::audio_session::install(scope)?;
            crate::beacon::install(scope)?;
            crate::gpc::install(scope)?;
            crate::device_posture::install(scope)?;
            crate::virtual_keyboard::install(scope)?;
            crate::web_install::install(scope)?;
            crate::captured_mouse::install(scope)?;
            crate::delegated_ink::install(scope)?;
            crate::window::install_receivers(scope)?;
            crate::bindings::install_receivers(scope)?;
            crate::bindings::hide_interfaces(scope)?;
            Ok(())
        })()
    };
    if let Err(error) = installed {
        crate::js_modules::forget_context(scope, context);
        FRAME_REALMS.with(|cell| cell.borrow_mut().retain(|(id, _)| *id != root.get()));
        return Err(error);
    }
    Ok(context.global(scope))
}

/// Most frame realms retained for one page before old ones are evicted.
///
/// A frame document that reloads gets a new root and a new realm. A page keeps
/// only its current frame documents; retaining every old realm made a looping
/// frame grow the isolate heap without bound.
const MAX_FRAME_REALMS: usize = 128;

/// Releases the oldest frame realms when the page holds too many.
fn prune_frame_realms(scope: &mut PinScope<'_, '_>) {
    let remove = FRAME_REALMS.with(|cell| {
        let len = cell.borrow().len();
        len.saturating_sub(MAX_FRAME_REALMS - 1)
    });
    if remove == 0 {
        return;
    }
    let mut dropped = Vec::with_capacity(remove);
    FRAME_REALMS.with(|cell| {
        let mut list = cell.borrow_mut();
        for _ in 0..remove {
            if !list.is_empty() {
                dropped.push(list.remove(0));
            }
        }
    });
    for (_, context) in dropped {
        let context = Local::new(scope, &context);
        crate::js_modules::forget_context(scope, context);
    }
}

/// Runs `source` in the realm of the frame document `root`.
///
/// A script of a frame that throws leaves no trace, as a browser reports the
/// error and still loads the document.
pub(crate) fn eval_in_frame_realm(
    scope: &mut PinScope<'_, '_>,
    root: NodeId,
    script: NodeId,
    source: &str,
) {
    let index =
        FRAME_REALMS.with(|cell| cell.borrow().iter().position(|(id, _)| *id == root.get()));
    let Some(index) = index else {
        return;
    };
    let context = FRAME_REALMS.with(|cell| Local::new(scope, &cell.borrow()[index].1));
    let scope = &mut v8::ContextScope::new(scope, context);
    push_frame_script(scope, script);
    CURRENT_FRAME_SCRIPTS.with(|cell| cell.borrow_mut().push(script));
    if let Err(error) = crate::eval_in_scope(scope, source)
        && std::env::var_os("ZIP_HARNESS_DEBUG").is_some()
    {
        eprintln!("frame script error: {error}");
    }
    CURRENT_FRAME_SCRIPTS.with(|cell| {
        cell.borrow_mut().pop();
    });
    pop_frame_script(scope);
}

/// Announces one frame script node to the mutation observers of the frame
/// realm, as the parser adds it before the script runs.
pub(crate) fn announce_frame_script(
    scope: &mut PinScope<'_, '_>,
    root: NodeId,
    script: NodeId,
    allow_checkpoint: bool,
) {
    let index =
        FRAME_REALMS.with(|cell| cell.borrow().iter().position(|(id, _)| *id == root.get()));
    let Some(index) = index else {
        return;
    };
    let context = FRAME_REALMS.with(|cell| Local::new(scope, &cell.borrow()[index].1));
    let announced = {
        let frame_scope = &mut v8::ContextScope::new(scope, context);
        let info = crate::with_session(|session| {
            let document = &session.document;
            let parent = document.node(script)?.parent()?;
            let siblings = document.node(parent)?.children().to_vec();
            let position = siblings.iter().position(|child| *child == script)?;
            let previous = position
                .checked_sub(1)
                .and_then(|index| siblings.get(index).copied());
            let next = siblings.get(position + 1).copied();
            Some((parent, previous, next))
        })
        .flatten();
        if let Some((parent, previous, next)) = info {
            crate::mutation::announce_child_list_exact(
                frame_scope,
                parent,
                &[script],
                &[],
                previous,
                next,
            );
            let previous = IN_FRAME_MUTATION.with(|cell| cell.replace(true));
            crate::js_modules::call_host(frame_scope, "__zipFlushMutationObservers");
            IN_FRAME_MUTATION.with(|cell| cell.set(previous));
            true
        } else {
            false
        }
    };
    if announced && allow_checkpoint {
        scope.perform_microtask_checkpoint();
    }
}

/// Marks `script` as the current script of the frame realm while it runs.
fn push_frame_script(scope: &mut PinScope<'_, '_>, script: NodeId) {
    let global = scope.get_current_context().global(scope);
    let Some(function) = crate::js_modules::lookup(scope, "__zipPushCurrentScript")
        .filter(|value| value.is_function())
    else {
        return;
    };
    let wrapper = crate::bindings::node_object(scope, script);
    let try_catch = std::pin::pin!(v8::TryCatch::new(scope));
    let try_catch = try_catch.init();
    let _ = function
        .cast::<v8::Function>()
        .call(&try_catch, global.into(), &[wrapper.into()]);
}

/// Clears the current script of the frame realm after it ran.
fn pop_frame_script(scope: &mut PinScope<'_, '_>) {
    let global = scope.get_current_context().global(scope);
    let Some(function) = crate::js_modules::lookup(scope, "__zipPopCurrentScript")
        .filter(|value| value.is_function())
    else {
        return;
    };
    let try_catch = std::pin::pin!(v8::TryCatch::new(scope));
    let try_catch = try_catch.init();
    let _ = function
        .cast::<v8::Function>()
        .call(&try_catch, global.into(), &[]);
}

/// Runs `source` as an ES module in the realm of the frame document `root`.
pub(crate) fn eval_module_in_frame_realm(
    scope: &mut PinScope<'_, '_>,
    root: NodeId,
    script: NodeId,
    source: &str,
    base: &str,
    page: &str,
    policy: &str,
) {
    let index =
        FRAME_REALMS.with(|cell| cell.borrow().iter().position(|(id, _)| *id == root.get()));
    let Some(index) = index else {
        return;
    };
    let context = FRAME_REALMS.with(|cell| Local::new(scope, &cell.borrow()[index].1));
    let scope = &mut v8::ContextScope::new(scope, context);
    push_frame_script(scope, script);
    CURRENT_FRAME_SCRIPTS.with(|cell| cell.borrow_mut().push(script));
    if let Err(error) =
        crate::es_modules::evaluate_module(scope, source, base, page, policy, "same-origin")
        && std::env::var_os("ZIP_HARNESS_DEBUG").is_some()
    {
        eprintln!("frame module error: {error}");
    }
    CURRENT_FRAME_SCRIPTS.with(|cell| {
        cell.borrow_mut().pop();
    });
    pop_frame_script(scope);
}
/// Releases the frame realms, wrappers and host bridges of the closing realm.
///
/// The contexts and the wrappers belong to the page isolate, so they go away
/// before it does. A dropped `Global` frees its V8 handle, so the contexts and
/// the wrappers are released here.
pub(crate) fn close_frame_realms() {
    crate::clear_realm();
    crate::events::clear_current_realms();
}
