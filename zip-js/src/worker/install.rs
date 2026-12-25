use crate::ScriptError;
use crate::bindings::string;
use v8::{
    Context, FunctionCallbackArguments, Global, Integer, Local, PinScope, ReturnValue, Value,
};
use zip_net::{DataUrl, Url};

use super::errors::{StartOutcome, start_module, start_script, start_script_checked};
use super::messaging::{
    worker_clear_timer, worker_close, worker_error_to_page, worker_load_script,
    worker_post_message, worker_set_timer,
};
use super::state::{PageEvent, STATE, Worker};

/// Runs `__zipWorkerCreate`: loads a worker script and opens its realm.
pub(crate) fn worker_create(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let requested = arguments.get(0).to_rust_string_lossy(scope);
    let given = arguments.get(1);
    let shared = arguments.get(2).boolean_value(scope);
    let page = arguments.get(3).to_rust_string_lossy(scope);
    let policy = arguments.get(4).to_rust_string_lossy(scope);
    let is_module = arguments.get(5).boolean_value(scope);
    let owner =
        (!arguments.get(6).is_null_or_undefined()).then(|| Global::new(scope, arguments.get(6)));
    let owner_csp = owner
        .as_ref()
        .map(|document| csp_policies_of(scope, Local::new(scope, document)))
        .unwrap_or_default();
    let secure_arg = arguments.get(7);
    let secure = if secure_arg.is_undefined() {
        true
    } else {
        secure_arg.boolean_value(scope)
    };
    let name = arguments.get(8).to_rust_string_lossy(scope);
    let perf_base = arguments.get(9).number_value(scope).unwrap_or(0.0);
    let date_base = arguments.get(10).number_value(scope).unwrap_or(0.0);
    let force_failure = arguments.get(11).boolean_value(scope);
    let credentials_text = arguments.get(12).to_rust_string_lossy(scope);
    let top_level = arguments.get(13).boolean_value(scope);
    let hid_allowed = arguments.get(14).boolean_value(scope);
    let storage = crate::StorageAccess {
        top_level_origin: arguments.get(15).to_rust_string_lossy(scope),
        document_origin: arguments.get(16).to_rust_string_lossy(scope),
        has_access: arguments.get(17).boolean_value(scope),
    };
    let credentials = if credentials_text.is_empty() {
        "same-origin".to_owned()
    } else {
        credentials_text
    };
    let policy = if policy.is_empty() {
        "strict-origin-when-cross-origin".to_owned()
    } else {
        policy
    };
    let requested_for_failure = requested.clone();
    let loaded = if force_failure {
        None
    } else if given.is_null_or_undefined() {
        load_worker_script(
            &requested,
            (!page.is_empty()).then_some(page.as_str()),
            &policy,
            &credentials,
            "worker",
            "same-origin",
            &storage,
        )
    } else {
        Some((
            given.to_rust_string_lossy(scope),
            requested,
            Some(policy.clone()),
            None,
        ))
    };
    let (url, source, referrer_policy, csp) = match loaded {
        Some((source, url, referrer_policy, csp)) => (url, Some(source), referrer_policy, csp),
        None => (
            if requested_for_failure.is_empty() {
                page.clone()
            } else {
                requested_for_failure
            },
            None,
            Some(policy.clone()),
            None,
        ),
    };
    match spawn(
        scope,
        WorkerInstall {
            url: &url,
            source: source.as_deref(),
            shared,
            is_module,
            referrer_policy: referrer_policy.as_deref(),
            owner: owner.as_ref(),
            csp: csp.as_deref(),
            secure,
            name: &name,
            perf_base,
            date_base,
            credentials: &credentials,
            outside: &page,
            service_worker: false,
            scope: "",
            worker_key: 0,
            top_level,
            permissions_policy_hid: hid_allowed,
            storage_top: &storage.top_level_origin,
            storage_origin: &storage.document_origin,
            storage_has_access: storage.has_access,
            owner_csp: &owner_csp,
        },
    ) {
        Ok(id) => return_value.set(Integer::new(scope, id as i32).into()),
        Err(_) => return_value.set(Integer::new(scope, 0).into()),
    }
}

/// Why a service worker realm did not start.
pub(crate) enum ServiceWorkerStartError {
    /// The script request failed.
    Load,
    /// The script response has no JavaScript MIME type.
    Mime,
    /// The script request was redirected.
    Redirect,
    /// The script threw during its initial evaluation.
    Script,
}

/// Opens a service worker realm for a registration.
///
/// Loads the worker script with the service worker destination and opens its
/// realm in the `ServiceWorkerGlobalScope` role.
pub(crate) fn spawn_service_worker(
    scope: &mut PinScope<'_, '_>,
    url: &str,
    outside: Option<&str>,
    scope_href: &str,
    worker_key: u64,
    top_level: bool,
) -> Result<u64, ServiceWorkerStartError> {
    let loaded = match load_worker_script_detailed(
        url,
        outside,
        "strict-origin-when-cross-origin",
        "same-origin",
        "serviceworker",
        "same-origin",
        &crate::StorageAccess::default(),
    ) {
        Some(Ok(loaded)) => loaded,
        Some(Err(())) => return Err(ServiceWorkerStartError::Mime),
        None => return Err(ServiceWorkerStartError::Load),
    };
    let (source, final_url, policy, csp) = loaded;
    let requested_without_fragment = url.split('#').next().unwrap_or(url);
    let final_without_fragment = final_url.split('#').next().unwrap_or(&final_url);
    if final_without_fragment != requested_without_fragment {
        return Err(ServiceWorkerStartError::Redirect);
    }
    spawn(
        scope,
        WorkerInstall {
            url: &final_url,
            source: Some(&source),
            shared: false,
            is_module: false,
            referrer_policy: policy.as_deref(),
            owner: None,
            csp: csp.as_deref(),
            secure: true,
            name: "",
            perf_base: 0.0,
            date_base: 0.0,
            credentials: "same-origin",
            outside: outside.unwrap_or(""),
            service_worker: true,
            scope: scope_href,
            worker_key,
            top_level,
            permissions_policy_hid: false,
            storage_top: "",
            storage_origin: "",
            storage_has_access: false,
            owner_csp: &[],
        },
    )
    .map_err(|_| ServiceWorkerStartError::Script)
}

/// The source text, final URL, referrer policy and CSP of a loaded script.
type LoadedScript = (String, String, Option<String>, Option<String>);

/// Loads a worker script: `None` when loading fails, `Some(Err(()))` for a bad MIME type.
pub(super) fn load_worker_script_detailed(
    url: &str,
    referrer: Option<&str>,
    referrer_policy: &str,
    credentials: &str,
    destination: &str,
    mode: &str,
    storage: &crate::StorageAccess,
) -> Option<Result<LoadedScript, ()>> {
    if let Some(text) = data_script_source(url) {
        return Some(Ok((
            text,
            url.to_owned(),
            Some(referrer_policy.to_owned()),
            None,
        )));
    }
    let request = crate::ScriptRequest {
        url: url.to_owned(),
        client: referrer.map(str::to_owned),
        referrer: referrer.map(str::to_owned),
        referrer_policy: referrer_policy.to_owned(),
        credentials: credentials.to_owned(),
        destination: destination.to_owned(),
        mode: mode.to_owned(),
        charset: None,
        storage_access: storage.clone(),
    };
    let loaded = crate::load_worker_script_resource(&request)?;
    if !is_javascript_mime(loaded.content_type.as_deref()) {
        return Some(Err(()));
    }
    let initial_origin = Url::parse(url).ok().and_then(|parsed| parsed.origin());
    if destination != "script"
        && let Some(initial_origin) = initial_origin.as_deref()
    {
        let hops = if loaded.url_list.is_empty() {
            vec![loaded.url.as_str()]
        } else {
            loaded.url_list.iter().map(String::as_str).collect()
        };
        for hop in hops {
            if hop.is_empty() {
                continue;
            }
            if Url::parse(hop)
                .ok()
                .and_then(|parsed| parsed.origin())
                .as_deref()
                != Some(initial_origin)
            {
                return Some(Err(()));
            }
        }
    }
    let mut final_url = if loaded.url.is_empty() {
        url.to_owned()
    } else {
        loaded.url
    };
    if let Some(hash) = url.find('#')
        && !final_url.contains('#')
    {
        final_url.push_str(&url[hash..]);
    }
    let policy = loaded
        .referrer_policy
        .or_else(|| Some(referrer_policy.to_owned()));
    Some(Ok((loaded.text, final_url, policy, loaded.csp)))
}

/// Reads the `Service-Worker-Allowed` field of a service worker script reply.
pub(crate) fn service_worker_allowed_header(url: &str, referrer: Option<&str>) -> Option<String> {
    let request = crate::ScriptRequest {
        url: url.to_owned(),
        client: referrer.map(str::to_owned),
        referrer: referrer.map(str::to_owned),
        referrer_policy: "strict-origin-when-cross-origin".to_owned(),
        credentials: "same-origin".to_owned(),
        destination: "serviceworker".to_owned(),
        mode: "same-origin".to_owned(),
        charset: None,
        storage_access: crate::StorageAccess::default(),
    };
    let loaded = crate::load_worker_script_resource(&request)?;
    loaded.service_worker_allowed
}

/// Loads a worker script: the decoded `data:` URL, or the host loader.
pub(super) fn load_worker_script(
    url: &str,
    referrer: Option<&str>,
    referrer_policy: &str,
    credentials: &str,
    destination: &str,
    mode: &str,
    storage: &crate::StorageAccess,
) -> Option<LoadedScript> {
    load_worker_script_detailed(
        url,
        referrer,
        referrer_policy,
        credentials,
        destination,
        mode,
        storage,
    )?
    .ok()
}

/// Reads the storage access context recorded on the worker realm.
pub(super) fn worker_storage_access(scope: &mut PinScope<'_, '_>) -> crate::StorageAccess {
    let read = |scope: &mut PinScope<'_, '_>, name: &str| {
        crate::js_modules::host(scope).and_then(|host| {
            let key = string(scope, name)?;
            let value = host.get(scope, key.into())?;
            Some(value.to_rust_string_lossy(scope))
        })
    };
    let has_access = crate::js_modules::host(scope)
        .and_then(|host| {
            let key = string(scope, "__zipWorkerStorageAccess")?;
            Some(host.get(scope, key.into())?.is_true())
        })
        .unwrap_or(false);
    crate::StorageAccess {
        top_level_origin: read(scope, "__zipWorkerStorageTop").unwrap_or_default(),
        document_origin: read(scope, "__zipWorkerStorageOrigin").unwrap_or_default(),
        has_access,
    }
}

/// Reports whether a worker script response has a JavaScript MIME type.
///
/// A classic worker script and `importScripts` require one, whatever the
/// response says about `nosniff`.
fn is_javascript_mime(content_type: Option<&str>) -> bool {
    let Some(value) = content_type else {
        return false;
    };
    let Some(serialized) = zip_net::extract_mime_type(value) else {
        return false;
    };
    let essence = serialized
        .split(';')
        .next()
        .unwrap_or("")
        .trim()
        .to_ascii_lowercase();
    matches!(
        essence.as_str(),
        "application/ecmascript"
            | "application/javascript"
            | "application/x-ecmascript"
            | "application/x-javascript"
            | "text/ecmascript"
            | "text/javascript"
            | "text/javascript1.0"
            | "text/javascript1.1"
            | "text/javascript1.2"
            | "text/javascript1.3"
            | "text/javascript1.4"
            | "text/javascript1.5"
            | "text/jscript"
            | "text/livescript"
            | "text/x-ecmascript"
            | "text/x-javascript"
    )
}

/// Decodes a `data:` script source, or returns `None` for another URL.
fn data_script_source(url: &str) -> Option<String> {
    if !url.starts_with("data:") {
        return None;
    }
    let parsed = Url::parse(url).ok()?;
    let data = DataUrl::parse(&parsed).ok()??;
    String::from_utf8(data.bytes().to_vec()).ok()
}

/// The inputs of one worker script install.
pub(super) struct WorkerInstall<'a> {
    /// The URL of the worker script, as the worker sees it.
    pub(super) url: &'a str,
    /// The source text of the worker script, when the load succeeded.
    pub(super) source: Option<&'a str>,
    /// True for a shared worker.
    pub(super) shared: bool,
    /// True for a module worker.
    pub(super) is_module: bool,
    /// The referrer policy of the script request.
    pub(super) referrer_policy: Option<&'a str>,
    /// The document that owns the worker's CSP, when there is one.
    owner: Option<&'a Global<Value>>,
    /// The CSP text the worker inherits, when there is one.
    pub(super) csp: Option<&'a str>,
    /// True when the worker runs on a secure origin.
    pub(super) secure: bool,
    /// The name option of the worker.
    pub(super) name: &'a str,
    /// The page performance time when the worker was created.
    pub(super) perf_base: f64,
    /// The page wall clock when the worker was created.
    pub(super) date_base: f64,
    /// The credentials mode for module script requests.
    pub(super) credentials: &'a str,
    /// The URL of the settings that created the worker. Static module imports
    /// use its origin and referrer; the worker's own URL is the inside setting
    /// for dynamic imports.
    pub(super) outside: &'a str,
    /// True when this realm is a service worker global.
    pub(super) service_worker: bool,
    /// The registration scope of a service worker.
    scope: &'a str,
    /// The shared registry key of a service worker record.
    worker_key: u64,
    /// True when the document or worker that owns this realm is top-level.
    pub(super) top_level: bool,
    /// True when the owner's permissions policy allows the `hid` feature.
    pub(super) permissions_policy_hid: bool,
    /// Top-level origin of the document or worker that created this worker.
    pub(super) storage_top: &'a str,
    /// Own origin of the document or worker that created this worker.
    pub(super) storage_origin: &'a str,
    /// Whether that creator has storage access.
    pub(super) storage_has_access: bool,
    /// CSP policies inherited from the owner document.
    pub(super) owner_csp: &'a [(String, String, bool)],
}

/// Reads the CSP policies of an owner document in the creator realm.
fn csp_policies_of(
    scope: &mut PinScope<'_, '_>,
    document: Local<'_, Value>,
) -> Vec<(String, String, bool)> {
    let Some(function) = crate::js_modules::lookup(scope, "__zipCSPPoliciesOf")
        .and_then(|value| Local::<v8::Function>::try_from(value).ok())
    else {
        return Vec::new();
    };
    let global = scope.get_current_context().global(scope);
    let Some(result) = function.call(scope, global.into(), &[document]) else {
        return Vec::new();
    };
    let Ok(array) = Local::<v8::Array>::try_from(result) else {
        return Vec::new();
    };
    let mut policies = Vec::new();
    for index in 0..array.length() {
        let Some(item) = array.get_index(scope, index) else {
            continue;
        };
        let Ok(object) = Local::<v8::Object>::try_from(item) else {
            continue;
        };
        let raw = object_string(scope, object, "raw");
        if raw.is_empty() {
            continue;
        }
        let disposition = object_string(scope, object, "disposition");
        let header = string(scope, "header")
            .and_then(|key| object.get(scope, key.into()))
            .is_some_and(|value| value.is_true());
        policies.push((
            raw,
            if disposition.is_empty() {
                "enforce".to_owned()
            } else {
                disposition
            },
            header,
        ));
    }
    policies
}

/// Reads one string property of an object in a realm.
fn object_string(
    scope: &mut PinScope<'_, '_>,
    object: Local<'_, v8::Object>,
    name: &str,
) -> String {
    string(scope, name)
        .and_then(|key| object.get(scope, key.into()))
        .map(|value| value.to_rust_string_lossy(scope))
        .unwrap_or_default()
}

/// Creates the realm of one worker and starts its script.
fn spawn(scope: &mut PinScope<'_, '_>, install: WorkerInstall<'_>) -> Result<u64, ScriptError> {
    if !install.shared && !install.service_worker {
        return super::thread::spawn_threaded(scope, &install);
    }
    let WorkerInstall {
        url,
        source,
        shared,
        is_module,
        referrer_policy,
        owner,
        csp,
        secure,
        name,
        perf_base,
        date_base,
        credentials,
        outside,
        service_worker,
        scope: worker_scope,
        worker_key,
        top_level,
        permissions_policy_hid,
        storage_top,
        storage_origin,
        storage_has_access,
        owner_csp: _,
    } = install;
    let page_context = scope.get_current_context();
    let page_context_handle = Global::new(scope, page_context);
    let id = STATE.with(|cell| {
        let mut state = cell.borrow_mut();
        state.next_id += 1;
        state.next_id
    });
    let options = v8::ContextOptions {
        global_template: crate::named::worker_template(scope),
        ..Default::default()
    };
    let context = Context::new(scope, options);
    {
        let scope = &mut v8::ContextScope::new(scope, context);
        if let Some(token) = crate::realm::origin_token(scope) {
            context.set_security_token(token);
        }
        install_worker(
            scope,
            url,
            shared,
            is_module,
            referrer_policy,
            secure,
            name,
            perf_base,
            date_base,
            credentials,
            service_worker,
            worker_scope,
            worker_key,
            id,
            top_level,
            permissions_policy_hid,
            storage_top,
            storage_origin,
            storage_has_access,
        )?;
        if let Some(host) = crate::js_modules::host(scope) {
            if let Some(owner) = owner
                && let Some(key) = string(scope, "__zipCSPOwnerDocument")
            {
                host.set(scope, key.into(), Local::new(scope, owner));
            }
            if let Some(text) = csp
                && let Some(key) = string(scope, "__zipWorkerCSP")
                && let Some(value) = string(scope, text)
            {
                host.set(scope, key.into(), value.into());
            }
        }
        let _ = crate::js_modules::run_with_host(
            scope,
            "(function (zipHost) { if (zipHost.__zipCSPWorkerDocument) { if (zipHost.__zipCSPOwnerDocument && typeof zipHost.__zipCSPInherit === 'function') { zipHost.__zipCSPInherit(zipHost.__zipCSPOwnerDocument, zipHost.__zipCSPWorkerDocument); } var window_state = globalThis[Symbol.for('zip.window.state')]; if (typeof zipHost.__zipWorkerCSP === 'string' && zipHost.__zipWorkerCSP !== '' && window_state && typeof window_state.cspAddPolicy === 'function') { window_state.cspAddPolicy(zipHost.__zipCSPWorkerDocument, zipHost.__zipWorkerCSP, 'enforce'); } } })",
        );
    }
    let context_handle = Global::new(scope, context);
    STATE.with(|cell| {
        cell.borrow_mut().workers.insert(
            id,
            Worker {
                context: Some(context_handle),
                page_context: page_context_handle,
                closed: false,
                terminated: false,
                thread: None,
            },
        );
    });
    let failure = {
        let scope = &mut v8::ContextScope::new(scope, context);
        match source {
            None => true,
            Some(source) if is_module => {
                let policy = referrer_policy.unwrap_or("strict-origin-when-cross-origin");
                matches!(
                    start_module(scope, source, url, outside, policy, credentials),
                    StartOutcome::ParseFailed
                )
            }
            Some(source) if service_worker => !start_script_checked(scope, source, url),
            Some(source) => matches!(start_script(scope, source, url), StartOutcome::ParseFailed),
        }
    };
    if failure && service_worker {
        STATE.with(|cell| {
            cell.borrow_mut().workers.remove(&id);
        });
        return Err(ScriptError {
            name: "TypeError".to_owned(),
            message: "the service worker script failed".to_owned(),
        });
    }
    if failure {
        STATE.with(|cell| {
            cell.borrow_mut()
                .to_page
                .push_back(PageEvent::PlainError { worker: id });
        });
    }
    Ok(id)
}

#[allow(clippy::too_many_arguments)]
pub(super) fn install_worker(
    scope: &mut PinScope<'_, '_>,
    url: &str,
    shared: bool,
    is_module: bool,
    referrer_policy: Option<&str>,
    secure: bool,
    name: &str,
    perf_base: f64,
    date_base: f64,
    credentials: &str,
    service_worker: bool,
    worker_scope: &str,
    worker_key: u64,
    worker_id: u64,
    top_level: bool,
    permissions_policy_hid: bool,
    storage_top: &str,
    storage_origin: &str,
    storage_has_access: bool,
) -> Result<(), ScriptError> {
    crate::js_modules::run(scope, "src/worker/js/preamble.js")?;
    crate::crypto::install_lazy(scope)?;
    crate::url_api::install(scope)?;
    crate::urlpattern::install(scope)?;
    crate::search_params::install(scope)?;
    crate::blob::install(scope)?;
    crate::encode::install(scope)?;
    crate::net::install(scope)?;
    {
        let global = scope.get_current_context().global(scope);
        if let Some(key) = string(scope, "__zipSecureContext") {
            global.set(scope, key.into(), v8::Boolean::new(scope, secure).into());
        }
        if let Some(key) = string(scope, "crossOriginIsolated") {
            global.set(
                scope,
                key.into(),
                v8::Boolean::new(scope, crate::cross_origin_isolated()).into(),
            );
        }
    }
    crate::mixed::install(scope)?;
    crate::wasm::install_lazy(scope)?;
    crate::xhr::install(scope)?;
    crate::csp::install(scope)?;
    crate::events::install(scope)?;
    crate::broadcast::install(scope)?;
    crate::locks::install(scope)?;
    crate::abort::install(scope)?;
    // A worker can create nested workers, so it has the page-side Worker
    // class and its delivery hooks too.
    super::install(scope)?;
    if let Some(value) = string(scope, url)
        && let Some(key) = string(scope, "__zipWorkerUrl")
        && let Some(host) = crate::js_modules::host(scope)
    {
        host.set(scope, key.into(), value.into());
    }
    if let Some(host) = crate::js_modules::host(scope) {
        if let Some(key) = string(scope, "__zipWorkerPerfBase") {
            host.set(scope, key.into(), v8::Number::new(scope, perf_base).into());
        }
        if let Some(key) = string(scope, "__zipWorkerDateBase") {
            host.set(scope, key.into(), v8::Number::new(scope, date_base).into());
        }
        if let Some(key) = string(scope, "__zipWorkerTopLevel") {
            host.set(scope, key.into(), v8::Boolean::new(scope, top_level).into());
        }
        if let Some(value) = string(scope, storage_top) {
            if let Some(key) = string(scope, "__zipWorkerStorageTop") {
                host.set(scope, key.into(), value.into());
            }
        }
        if let Some(value) = string(scope, storage_origin) {
            if let Some(key) = string(scope, "__zipWorkerStorageOrigin") {
                host.set(scope, key.into(), value.into());
            }
        }
        if let Some(key) = string(scope, "__zipWorkerStorageAccess") {
            host.set(
                scope,
                key.into(),
                v8::Boolean::new(scope, storage_has_access).into(),
            );
        }
    }
    let _ = crate::js_modules::run_with_host(
        scope,
        "(function (zipHost) { var key = Symbol.for('zip.window.state'); var state = globalThis[key]; if (!state || typeof state !== 'object') { state = {}; Object.defineProperty(globalThis, key, { value: state, writable: true, configurable: true }); } var top = String(zipHost.__zipWorkerStorageTop || ''); var origin = String(zipHost.__zipWorkerStorageOrigin || ''); var hasAccess = zipHost.__zipWorkerStorageAccess === true; state.storageAccessContext = function () { return { topLevelOrigin: top, origin: origin, hasAccess: hasAccess }; }; })",
    );
    if shared && let Some(key) = string(scope, "__zipWorkerShared") {
        if let Some(host) = crate::js_modules::host(scope) {
            host.set(scope, key.into(), v8::Boolean::new(scope, true).into());
        }
    }
    if is_module && let Some(key) = string(scope, "__zipWorkerModule") {
        if let Some(host) = crate::js_modules::host(scope) {
            host.set(scope, key.into(), v8::Boolean::new(scope, true).into());
        }
    }
    if let Some(value) = string(scope, credentials)
        && let Some(key) = string(scope, "__zipWorkerCredentials")
        && let Some(host) = crate::js_modules::host(scope)
    {
        host.set(scope, key.into(), value.into());
    }
    if let Some(value) = string(scope, name)
        && let Some(key) = string(scope, "__zipWorkerName")
        && let Some(host) = crate::js_modules::host(scope)
    {
        host.set(scope, key.into(), value.into());
    }
    if let Some(policy) = referrer_policy
        && let Some(value) = string(scope, policy)
        && let Some(host) = crate::js_modules::host(scope)
        && let Some(key) = string(scope, "__zipWorkerReferrerPolicy")
    {
        host.set(scope, key.into(), value.into());
        let _ = crate::js_modules::run_with_host(
            scope,
            "(function (zipHost) { var key = Symbol.for('zip.window.state'); var state = globalThis[key]; if (!state || typeof state !== 'object') { state = {}; Object.defineProperty(globalThis, key, { value: state, writable: true, configurable: true }); } state.referrerPolicy = zipHost.__zipWorkerReferrerPolicy; })",
        );
    }
    crate::js_modules::set_function(scope, "__zipWorkerPostMessage", worker_post_message);
    crate::js_modules::set_function(scope, "__zipWorkerErrorToPage", worker_error_to_page);
    crate::js_modules::set_function(scope, "__zipWorkerClose", worker_close);
    crate::js_modules::set_function(scope, "__zipWorkerSetTimer", worker_set_timer);
    crate::js_modules::set_function(scope, "__zipWorkerClearTimer", worker_clear_timer);
    crate::js_modules::set_function(scope, "__zipWorkerLoadScript", worker_load_script);
    crate::js_modules::run(scope, "src/worker/js/surface.js")?;
    if service_worker && let Some(host) = crate::js_modules::host(scope) {
        if let Some(key) = string(scope, "__zipWorkerService") {
            host.set(scope, key.into(), v8::Boolean::new(scope, true).into());
        }
        if let Some(key) = string(scope, "__zipSwScope")
            && let Some(value) = string(scope, worker_scope)
        {
            host.set(scope, key.into(), value.into());
        }
        if let Some(key) = string(scope, "__zipSwWorkerId") {
            host.set(
                scope,
                key.into(),
                v8::Number::new(scope, worker_id as f64).into(),
            );
        }
        if let Some(key) = string(scope, "__zipSwWorkerKey") {
            host.set(
                scope,
                key.into(),
                v8::Number::new(scope, worker_key as f64).into(),
            );
        }
    }
    crate::permissions::install(scope)?;
    crate::sw::install(scope)?;
    crate::storage_manager::install(scope)?;
    crate::netinfo::install(scope)?;
    if let Some(host) = crate::js_modules::host(scope)
        && let Some(key) = string(scope, "__zipWorkerPermissionsPolicyHid")
    {
        host.set(
            scope,
            key.into(),
            v8::Boolean::new(scope, permissions_policy_hid).into(),
        );
    }
    crate::webhid::install(scope)?;
    crate::media_capabilities::install(scope)?;
    crate::badging::install(scope)?;
    crate::gpc::install(scope)
}
