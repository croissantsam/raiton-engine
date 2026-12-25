//! Service worker surfaces: the Cache Storage API and the service worker
//! interfaces and registration lifecycle.
//!
//! `caches` is one store per page, shared by the page realm, its frame realms
//! and its worker realms. The store is a plain JavaScript object held here and
//! given to every realm of the page, so a cache created in the page is visible
//! in a frame or a worker without a copy. The API classes themselves are
//! installed in each realm by `src/sw/js/00-intro.js`, over the `Request` and
//! `Response` internals that `net.js` exposes through `__zipNetBridge`.
//!
//! The registration registry and the service worker interfaces live in
//! `src/sw/js/10-container.js`. A service worker realm installs its
//! `ServiceWorkerGlobalScope` from `src/sw/js/20-global.js`. The host bridges
//! below create a service worker realm, dispatch its lifecycle events and read
//! the pending `waitUntil` work of the current event.

use crate::ScriptError;
use std::cell::RefCell;
use v8::{
    ContextScope, Function, FunctionCallbackArguments, Global, Integer, Local, Object, PinScope,
    ReturnValue, Value,
};

/// The shared cache store of the open page realm.
static STORE: crate::realm_local::RealmLocal<RefCell<Option<Global<Object>>>> =
    crate::realm_local::RealmLocal::new(Default::default);

/// The service worker registration registry shared by every realm of the page.
static REGISTRY: crate::realm_local::RealmLocal<RefCell<Option<Global<Object>>>> =
    crate::realm_local::RealmLocal::new(Default::default);

/// Installs the service worker and Cache Storage classes into one realm.
///
/// The first realm of a page makes the store; every later frame or worker
/// realm gets the same object, so the caches of one origin are one store.
pub(crate) fn install(scope: &mut PinScope<'_, '_>) -> Result<(), ScriptError> {
    let existing = STORE.with(|cell| cell.borrow().as_ref().map(|store| Local::new(scope, store)));
    let store = match existing {
        Some(store) => store,
        None => {
            let store = Object::new(scope);
            STORE.with(|cell| *cell.borrow_mut() = Some(Global::new(scope, store)));
            store
        }
    };
    if let Some(host) = crate::js_modules::host(scope)
        && let Some(key) = crate::bindings::string(scope, "__zipCacheStore")
    {
        host.set(scope, key.into(), store.into());
    }
    let existing_registry = REGISTRY.with(|cell| {
        cell.borrow()
            .as_ref()
            .map(|registry| Local::new(scope, registry))
    });
    let registry = match existing_registry {
        Some(registry) => registry,
        None => {
            let registry = Object::new(scope);
            REGISTRY.with(|cell| *cell.borrow_mut() = Some(Global::new(scope, registry)));
            registry
        }
    };
    if let Some(host) = crate::js_modules::host(scope)
        && let Some(key) = crate::bindings::string(scope, "__zipSwRegistry")
    {
        host.set(scope, key.into(), registry.into());
    }
    crate::js_modules::set_function(scope, "__zipSwCreate", sw_create);
    crate::js_modules::set_function(scope, "__zipSwDispatch", sw_dispatch);
    crate::js_modules::set_function(scope, "__zipSwPending", sw_pending);
    crate::js_modules::set_function(scope, "__zipSwAllowedScope", sw_allowed_scope);
    crate::js_modules::set_function(scope, "__zipSwFetch", sw_fetch);
    let scope = &mut ContextScope::new(scope, scope.get_current_context());
    crate::js_modules::run(scope, "src/sw/js/00-intro.js")?;
    crate::js_modules::run(scope, "src/sw/js/10-container.js")?;
    let service_worker = match crate::js_modules::host(scope) {
        Some(host) => match crate::bindings::string(scope, "__zipWorkerService") {
            Some(key) => host
                .get(scope, key.into())
                .map(|value| value.boolean_value(scope))
                .unwrap_or(false),
            None => false,
        },
        None => false,
    };
    if service_worker {
        crate::js_modules::run(scope, "src/sw/js/20-global.js")?;
    }
    crate::push::install(scope)?;
    Ok(())
}

/// Runs `__zipSwAllowedScope(url, referrer)`: the `Service-Worker-Allowed`
/// value of the script reply, or null.
fn sw_allowed_scope(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let url = arguments.get(0).to_rust_string_lossy(scope);
    let referrer = arguments.get(1).to_rust_string_lossy(scope);
    let allowed = crate::worker::service_worker_allowed_header(
        &url,
        (!referrer.is_empty()).then_some(referrer.as_str()),
    );
    match allowed {
        Some(value) => {
            if let Some(text) = v8::String::new(scope, &value) {
                return_value.set(text.into());
            }
        }
        None => return_value.set(v8::null(scope).into()),
    }
}

/// Releases the shared cache store when the page realm closes.
pub(crate) fn clear() {
    STORE.clear_active();
    REGISTRY.clear_active();
}

/// Runs `__zipSwCreate`: opens a service worker realm for a script URL.
fn sw_create(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let url = arguments.get(0).to_rust_string_lossy(scope);
    let page = arguments.get(1).to_rust_string_lossy(scope);
    let scope_href = arguments.get(2).to_rust_string_lossy(scope);
    let worker_key = arguments.get(3).number_value(scope).unwrap_or(0.0) as u64;
    let top_level = arguments.get(4).boolean_value(scope);
    let outside = (!page.is_empty()).then_some(page.as_str());
    let code = match crate::worker::spawn_service_worker(
        scope,
        &url,
        outside,
        &scope_href,
        worker_key,
        top_level,
    ) {
        Ok(id) => id as i32,
        Err(crate::worker::ServiceWorkerStartError::Load) => 0,
        Err(crate::worker::ServiceWorkerStartError::Script) => -1,
        Err(crate::worker::ServiceWorkerStartError::Mime) => -2,
        Err(crate::worker::ServiceWorkerStartError::Redirect) => -3,
    };
    return_value.set(Integer::new(scope, code).into());
}

/// Runs `__zipSwDispatch`: dispatches one lifecycle step in a service worker realm.
fn sw_dispatch(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let mut ok = false;
    let raw = arguments.get(0).number_value(scope).unwrap_or(0.0);
    if raw.is_finite() && raw > 0.0 {
        let id = raw as u64;
        let kind = arguments.get(1).to_rust_string_lossy(scope);
        crate::worker::with_worker_context(scope, id, |scope| {
            let context = scope.get_current_context();
            let global = context.global(scope);
            let Some(key) = crate::bindings::string(scope, "__zipSwDispatchLifecycle") else {
                return;
            };
            let Some(value) = global.get(scope, key.into()) else {
                return;
            };
            let Ok(function) = Local::<Function>::try_from(value) else {
                return;
            };
            let Some(argument) = v8::String::new(scope, &kind) else {
                return;
            };
            if function
                .call(scope, global.into(), &[argument.into()])
                .is_some()
            {
                ok = true;
            }
        });
    }
    return_value.set(v8::Boolean::new(scope, ok).into());
}

/// Runs `__zipSwFetch(id, url, method, headers, referrer)`: dispatches a `fetch`
/// event in a service worker realm and returns its synchronous response, or
/// undefined when the event has no response.
fn sw_fetch(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let raw = arguments.get(0).number_value(scope).unwrap_or(0.0);
    if !(raw.is_finite() && raw > 0.0) {
        return;
    }
    let id = raw as u64;
    let url = arguments.get(1).to_rust_string_lossy(scope);
    let method = arguments.get(2).to_rust_string_lossy(scope);
    let headers = arguments.get(3).to_rust_string_lossy(scope);
    let referrer = arguments.get(4).to_rust_string_lossy(scope);
    let mut output: Option<String> = None;
    crate::worker::with_worker_context(scope, id, |scope| {
        let context = scope.get_current_context();
        let global = context.global(scope);
        let Some(key) = crate::bindings::string(scope, "__zipSwDispatchFetch") else {
            return;
        };
        let Some(value) = global.get(scope, key.into()) else {
            return;
        };
        let Ok(function) = Local::<Function>::try_from(value) else {
            return;
        };
        let (Some(url), Some(method), Some(headers), Some(referrer)) = (
            v8::String::new(scope, &url),
            v8::String::new(scope, &method),
            v8::String::new(scope, &headers),
            v8::String::new(scope, &referrer),
        ) else {
            return;
        };
        if let Some(result) = function.call(
            scope,
            global.into(),
            &[url.into(), method.into(), headers.into(), referrer.into()],
        ) {
            let text = result.to_rust_string_lossy(scope);
            if !text.is_empty() {
                output = Some(text);
            }
        }
    });
    if let Some(text) = output
        && let Some(value) = v8::String::new(scope, &text)
    {
        return_value.set(value.into());
    }
}

/// Runs `__zipSwPending`: reads the pending `waitUntil` count of a service worker.
fn sw_pending(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let mut pending = 0i32;
    let raw = arguments.get(0).number_value(scope).unwrap_or(0.0);
    if raw.is_finite() && raw > 0.0 {
        let id = raw as u64;
        crate::worker::with_worker_context(scope, id, |scope| {
            let context = scope.get_current_context();
            let global = context.global(scope);
            let Some(key) = crate::bindings::string(scope, "__zipSwPendingCount") else {
                return;
            };
            let Some(value) = global.get(scope, key.into()) else {
                return;
            };
            let Ok(function) = Local::<Function>::try_from(value) else {
                return;
            };
            let undefined: Local<Value> = v8::undefined(scope).into();
            if let Some(result) = function.call(scope, global.into(), &[undefined]) {
                pending = result.integer_value(scope).unwrap_or(0) as i32;
            }
        });
    }
    return_value.set(Integer::new(scope, pending).into());
}
