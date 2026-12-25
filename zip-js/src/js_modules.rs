//! The engine JavaScript modules of a realm.
//!
//! `scripts/build.mjs` joins every entry of `scripts/bundles.json` into one ES
//! module graph and writes one module per chunk under `src/generated/esm/`,
//! plus a generated Rust table that embeds them. This module loads those
//! modules with `v8::Module` and keeps one instance of each module per V8
//! context, so a page and each frame realm keep their own modules and host.
//!
//! The host object is created by Rust and exposed to engine modules through
//! the synthetic module `zip:host`, which exports `host`. Page scripts cannot
//! read that object and cannot call the synthetic module.
//!
//! A Rust module installs its entry with [`run`]. V8 compiles and evaluates an
//! entry and its dependencies once per context; later calls to [`run`] reuse
//! the evaluated module. Imports between modules are native ES imports bound by
//! V8, so two entries that share a module use the same module instance. The
//! first compile of each module generates a V8 code cache that later contexts
//! in the process reuse; a rejected cache is rebuilt from the source.

use crate::ScriptError;
use crate::realm_local::RealmLocal;
use std::cell::RefCell;
use std::collections::{HashMap, HashSet};
use std::hash::{Hash, Hasher};
use std::path::PathBuf;
use std::pin::pin;
use std::sync::{LazyLock, Mutex};
use v8::{
    Context, FixedArray, Function, FunctionCallback, Global, Local, MapFnTo, Module, ModuleStatus,
    Object, PinScope, Private, PromiseResolver, String as V8String, Value,
};

include!("generated/js_modules.rs");

/// Private key that marks the module context of one V8 context.
const CONTEXT_KEY: &str = "zip.js.modules.context";

/// Installer of one lazily loaded domain.
pub(crate) type LazyInstall = fn(&mut PinScope<'_, '_>) -> Result<(), ScriptError>;

/// State of one lazily loaded domain.
enum LazyState {
    Pending,
    Running,
    Done,
}

/// One lazily loaded domain of the current context.
struct LazyDomain {
    install: LazyInstall,
    state: LazyState,
}

/// The compiled module instances and the host object of one V8 context.
struct EngineModules {
    token: Global<Object>,
    host: Global<Object>,
    host_module: Option<Global<Module>>,
    entries: HashMap<String, Global<Module>>,
    lazy: Vec<LazyDomain>,
    lazy_names: HashMap<String, usize>,
    deleted_globals: HashSet<String>,
}

/// Per-page-realm table of the context states of its page and frame realms.
static CONTEXTS: RealmLocal<RefCell<Vec<EngineModules>>> =
    RealmLocal::new(|| RefCell::new(Vec::new()));

/// V8 code cache of the embedded engine modules, shared by later contexts in
/// the process. The table is bounded by the fixed module list.
static MODULE_CACHE: LazyLock<Mutex<HashMap<String, Vec<u8>>>> =
    LazyLock::new(|| Mutex::new(HashMap::new()));

/// Returns the directory that keeps the code cache between runs.
///
/// `ZIP_JS_CODE_CACHE_DIR` chooses the directory. Otherwise the per-user cache
/// directory of the platform is used, then the temporary directory.
fn disk_cache_dir() -> Option<PathBuf> {
    if let Some(value) = std::env::var_os("ZIP_JS_CODE_CACHE_DIR") {
        let path = PathBuf::from(value);
        if !path.as_os_str().is_empty() {
            return Some(path);
        }
    }
    #[cfg(target_os = "macos")]
    if let Some(home) = std::env::var_os("HOME") {
        return Some(PathBuf::from(home).join("Library/Caches/zip-js"));
    }
    #[cfg(windows)]
    if let Some(local) = std::env::var_os("LOCALAPPDATA") {
        return Some(PathBuf::from(local).join("zip-js"));
    }
    #[cfg(not(any(target_os = "macos", windows)))]
    {
        if let Some(cache) = std::env::var_os("XDG_CACHE_HOME")
            && !cache.is_empty()
        {
            return Some(PathBuf::from(cache).join("zip-js"));
        }
        if let Some(home) = std::env::var_os("HOME") {
            return Some(PathBuf::from(home).join(".cache/zip-js"));
        }
    }
    Some(std::env::temp_dir().join("zip-js-code-cache"))
}

/// Returns the disk cache file of one embedded module.
fn disk_cache_path(id: &str) -> Option<PathBuf> {
    let mut hasher = std::collections::hash_map::DefaultHasher::new();
    "zip-js-esm-v1".hash(&mut hasher);
    id.hash(&mut hasher);
    Some(disk_cache_dir()?.join(format!("{:016x}.v8cache", hasher.finish())))
}

/// Reads the V8 code cache of a module from memory, then from disk.
fn load_cache(id: &str) -> Option<Vec<u8>> {
    if let Ok(cache) = MODULE_CACHE.lock()
        && let Some(bytes) = cache.get(id)
    {
        return Some(bytes.clone());
    }
    let path = disk_cache_path(id)?;
    let bytes = std::fs::read(path).ok()?;
    if bytes.is_empty() {
        return None;
    }
    if let Ok(mut cache) = MODULE_CACHE.lock() {
        cache.insert(id.to_owned(), bytes.clone());
    }
    Some(bytes)
}

/// Saves the V8 code cache of a module in memory and on disk.
fn save_cache(id: &str, bytes: &[u8]) {
    if let Ok(mut cache) = MODULE_CACHE.lock() {
        cache.insert(id.to_owned(), bytes.to_vec());
    }
    let Some(path) = disk_cache_path(id) else {
        return;
    };
    if let Some(parent) = path.parent() {
        let _ = std::fs::create_dir_all(parent);
    }
    let temporary = path.with_extension(format!("tmp-{}", std::process::id()));
    if std::fs::write(&temporary, bytes).is_ok() && std::fs::rename(&temporary, &path).is_err() {
        let _ = std::fs::remove_file(&temporary);
    }
}

/// Drops the module state of the realm that closes.
pub(crate) fn clear() {
    CONTEXTS.clear_active();
}

/// Drops the module state of one V8 context that a page released.
pub(crate) fn forget_context(scope: &mut PinScope<'_, '_>, context: Local<'_, Context>) {
    let global = context.global(scope);
    let Some(key_name) = V8String::new(scope, CONTEXT_KEY) else {
        return;
    };
    let key = Private::for_api(scope, Some(key_name));
    let Some(token) = global
        .get_private(scope, key)
        .and_then(|value| Local::<Object>::try_from(value).ok())
    else {
        return;
    };
    CONTEXTS.with(|list| {
        list.borrow_mut()
            .retain(|entry| !Local::new(scope, &entry.token).strict_equals(token.into()));
    });
}

/// Returns the state index of the current V8 context, making it when needed.
fn context_index(scope: &mut PinScope<'_, '_>) -> Option<usize> {
    let global = scope.get_current_context().global(scope);
    let key_name = V8String::new(scope, CONTEXT_KEY)?;
    let key = Private::for_api(scope, Some(key_name));
    let token = match global
        .get_private(scope, key)
        .and_then(|value| Local::<Object>::try_from(value).ok())
    {
        Some(token) => token,
        None => {
            let token = Object::new(scope);
            if global.set_private(scope, key, token.into()) != Some(true) {
                return None;
            }
            token
        }
    };
    if let Some(index) = CONTEXTS.with(|list| {
        list.borrow()
            .iter()
            .position(|entry| Local::new(scope, &entry.token).strict_equals(token.into()))
    }) {
        return Some(index);
    }
    let token = Global::new(scope, token);
    let host = Global::new(scope, Object::new(scope));
    let index = CONTEXTS.with(|list| {
        let mut list = list.borrow_mut();
        list.push(EngineModules {
            token,
            host,
            host_module: None,
            entries: HashMap::new(),
            lazy: Vec::new(),
            lazy_names: HashMap::new(),
            deleted_globals: HashSet::new(),
        });
        list.len() - 1
    });
    Some(index)
}

/// Returns the state index of one V8 context, without making it.
fn context_index_of(scope: &mut PinScope<'_, '_>, context: Local<'_, Context>) -> Option<usize> {
    let global = context.global(scope);
    let key_name = V8String::new(scope, CONTEXT_KEY)?;
    let key = Private::for_api(scope, Some(key_name));
    let token = global
        .get_private(scope, key)
        .and_then(|value| Local::<Object>::try_from(value).ok())?;
    CONTEXTS.with(|list| {
        list.borrow()
            .iter()
            .position(|entry| Local::new(scope, &entry.token).strict_equals(token.into()))
    })
}

/// Records that a script deleted a global name of the current context.
///
/// A name deleted before its lazy domain installed stays absent: the named
/// resolver does not install the domain again for it.
pub(crate) fn mark_global_deleted(scope: &mut PinScope<'_, '_>, name: &str) {
    let Some(index) = context_index(scope) else {
        return;
    };
    CONTEXTS.with(|list| {
        if let Some(modules) = list.borrow_mut().get_mut(index) {
            modules.deleted_globals.insert(name.to_owned());
        }
    });
}

/// Tells whether a script deleted `name` in the context of `context`.
pub(crate) fn global_deleted_in(
    scope: &mut PinScope<'_, '_>,
    context: Local<'_, Context>,
    name: &str,
) -> bool {
    let Some(index) = context_index_of(scope, context) else {
        return false;
    };
    CONTEXTS.with(|list| {
        list.borrow()
            .get(index)
            .is_some_and(|modules| modules.deleted_globals.contains(name))
    })
}

/// Registers a domain whose installer runs when one of `names` is read from
/// the global object.
pub(crate) fn register_lazy(
    scope: &mut PinScope<'_, '_>,
    names: &'static [&'static str],
    install: LazyInstall,
) {
    // Install the lazy global accessors before the domain is registered. The
    // accessor query on the global runs the named property handler, and a
    // read of the trigger name during registration must not start the
    // installer before the rest of the realm is installed.
    let global = scope.get_current_context().global(scope);
    for name in names {
        install_lazy_accessor(scope, global, name);
    }
    let Some(index) = context_index(scope) else {
        return;
    };
    CONTEXTS.with(|list| {
        let mut list = list.borrow_mut();
        let modules = &mut list[index];
        let id = modules.lazy.len();
        modules.lazy.push(LazyDomain {
            install,
            state: LazyState::Pending,
        });
        for name in names {
            modules.lazy_names.insert((*name).to_owned(), id);
        }
    });
}

/// Gives a lazy global an own accessor, so a bare identifier still resolves
/// when a proxy on the prototype chain stops the global named property handler.
fn install_lazy_accessor(scope: &mut PinScope<'_, '_>, global: Local<'_, Object>, name: &str) {
    let Some(key) = V8String::new(scope, name) else {
        return;
    };
    if global.has_own_property(scope, key.into()) == Some(true) {
        return;
    }
    let configuration = v8::AccessorConfiguration::new(lazy_global_getter)
        .property_attribute(v8::PropertyAttribute::DONT_ENUM);
    global.set_accessor_with_configuration(scope, key.into(), configuration);
}

/// Reads a lazy global: removes its accessor, runs the installer, then returns
/// the property. A failed installer puts the accessor back.
fn lazy_global_getter(
    scope: &mut PinScope<'_, '_>,
    name: Local<'_, v8::Name>,
    _arguments: v8::PropertyCallbackArguments<'_>,
    mut return_value: v8::ReturnValue<'_, Value>,
) {
    let text = name.to_rust_string_lossy(scope);
    let Some(key) = V8String::new(scope, &text) else {
        return;
    };
    let context = scope.get_current_context();
    context.global(scope).delete(scope, key.into());
    let install = run_lazy_in_context(scope, context, &text);
    let context = scope.get_current_context();
    let global = context.global(scope);
    let Some(key) = V8String::new(scope, &text) else {
        return;
    };
    if let Some(value) = global.get(scope, key.into())
        && !value.is_undefined()
    {
        return_value.set(value);
        return;
    }
    if !matches!(install, Some(Ok(()))) {
        install_lazy_accessor(scope, global, &text);
    }
}

/// Runs the lazy installer of `name` in the current context, if one exists.
///
/// A name that is already done or running returns `None`, so the named
/// property handler falls through to its ordinary document lookup.
pub(crate) fn run_lazy(
    scope: &mut PinScope<'_, '_>,
    name: &str,
) -> Option<Result<(), ScriptError>> {
    let index = context_index(scope)?;
    let id = CONTEXTS.with(|list| list.borrow()[index].lazy_names.get(name).copied())?;
    let install = CONTEXTS.with(|list| {
        let mut list = list.borrow_mut();
        let domain = &mut list[index].lazy[id];
        if !matches!(domain.state, LazyState::Pending) {
            return None;
        }
        domain.state = LazyState::Running;
        Some(domain.install)
    })?;
    let result = install(scope);
    CONTEXTS.with(|list| {
        let mut list = list.borrow_mut();
        let domain = &mut list[index].lazy[id];
        domain.state = if result.is_ok() {
            LazyState::Done
        } else {
            LazyState::Pending
        };
    });
    Some(result)
}

/// Runs the lazy installer of `name` while `context` is entered.
pub(crate) fn run_lazy_in_context(
    scope: &mut PinScope<'_, '_>,
    context: Local<'_, Context>,
    name: &str,
) -> Option<Result<(), ScriptError>> {
    let mut context_scope = v8::ContextScope::new(scope, context);
    run_lazy(&mut context_scope, name)
}

/// Returns the private host object of `context` without making its state.
pub(crate) fn host_for_context<'s, 'i>(
    scope: &mut PinScope<'s, 'i>,
    context: Local<'_, Context>,
) -> Option<Local<'s, Object>> {
    let global = context.global(scope);
    let key_name = V8String::new(scope, CONTEXT_KEY)?;
    let key = Private::for_api(scope, Some(key_name));
    let token = global
        .get_private(scope, key)
        .and_then(|value| Local::<Object>::try_from(value).ok())?;
    let index = CONTEXTS.with(|list| {
        list.borrow()
            .iter()
            .position(|entry| Local::new(scope, &entry.token).strict_equals(token.into()))
    })?;
    Some(CONTEXTS.with(|list| Local::new(scope, &list.borrow()[index].host)))
}

/// Returns the state index of the current V8 context without making it. The
/// context token is already present after the first [`host`] call.
fn context_index_static(scope: &PinScope<'_, '_>) -> Option<usize> {
    let global = scope.get_current_context().global(scope);
    let key_name = V8String::new(scope, CONTEXT_KEY)?;
    let key = Private::for_api(scope, Some(key_name));
    let token = global
        .get_private(scope, key)
        .and_then(|value| Local::<Object>::try_from(value).ok())?;
    CONTEXTS.with(|list| {
        list.borrow()
            .iter()
            .position(|entry| Local::new(scope, &entry.token).strict_equals(token.into()))
    })
}

/// Returns the private host object of the current realm.
///
/// Rust bindings set and read their `__zip*` functions on this object instead
/// of the page global, so page scripts never see them.
pub(crate) fn host<'s>(scope: &mut PinScope<'s, '_>) -> Option<Local<'s, Object>> {
    let index = context_index(scope)?;
    Some(CONTEXTS.with(|list| Local::new(scope, &list.borrow()[index].host)))
}

/// Adds a Rust function to the private host object of the current realm.
///
/// This is the replacement for `set_function(scope, global, name, callback)`
/// for `__zip*` names the host object owns.
pub(crate) fn set_function(
    scope: &mut PinScope<'_, '_>,
    name: &str,
    callback: impl MapFnTo<FunctionCallback>,
) {
    let Some(host) = host(scope) else {
        return;
    };
    crate::bindings::set_function(scope, host, name, callback);
}

/// Reads a value from the private host object, then falls back to the page
/// global.
///
/// A helper that takes a dynamic hook name uses this, so names that still live
/// on `globalThis` (the WPT harness, Rust-built page scripts, another realm)
/// keep working.
pub(crate) fn lookup<'s>(scope: &mut PinScope<'s, '_>, name: &str) -> Option<Local<'s, Value>> {
    if let Some(host) = host(scope)
        && let Some(key) = V8String::new(scope, name)
        && let Some(value) = host.get(scope, key.into())
        && !value.is_undefined()
    {
        return Some(value);
    }
    let global = scope.get_current_context().global(scope);
    let key = V8String::new(scope, name)?;
    global.get(scope, key.into())
}

/// Reads a value from the existing host object, then from the page global.
///
/// A binding that holds only an immutable scope uses this; it never creates
/// the host object.
pub(crate) fn lookup_static<'s>(scope: &PinScope<'s, '_>, name: &str) -> Option<Local<'s, Value>> {
    let key = V8String::new(scope, name)?;
    if let Some(index) = context_index_static(scope)
        && let host = CONTEXTS.with(|list| Local::new(scope, &list.borrow()[index].host))
        && let Some(value) = host.get(scope, key.into())
        && !value.is_undefined()
    {
        return Some(value);
    }
    let global = scope.get_current_context().global(scope);
    global.get(scope, key.into())
}

/// Calls the host function `name` of the current realm with no arguments.
///
/// Returns `None` when no such function exists or when the call fails.
pub(crate) fn call_host(scope: &mut PinScope<'_, '_>, name: &str) -> Option<()> {
    let value = lookup(scope, name)?;
    if !value.is_function() {
        return None;
    }
    let function = value.cast::<Function>();
    let undefined = v8::undefined(scope);
    let receiver = host(scope)
        .map(|object| object.into())
        .unwrap_or_else(|| undefined.into());
    function.call(scope, receiver, &[]).map(|_| ())
}

/// Calls the host function `name` of the current realm with no arguments and
/// returns its result converted to text.
///
/// Returns `None` when the function is missing, throws, or returns `null` or
/// `undefined`.
pub(crate) fn call_host_result(scope: &mut PinScope<'_, '_>, name: &str) -> Option<String> {
    let value = lookup(scope, name)?;
    if !value.is_function() {
        return None;
    }
    let function = value.cast::<Function>();
    let undefined = v8::undefined(scope);
    let receiver = host(scope)
        .map(|object| object.into())
        .unwrap_or_else(|| undefined.into());
    let result = function.call(scope, receiver, &[])?;
    if result.is_undefined() || result.is_null() {
        return None;
    }
    Some(result.to_rust_string_lossy(scope))
}

/// Runs one engine entry module, then calls the host function `name` of the
/// current realm and returns its result converted to text.
pub(crate) fn run_host_result(
    scope: &mut PinScope<'_, '_>,
    id: &str,
    name: &str,
) -> Option<String> {
    run(scope, id).ok()?;
    call_host_result(scope, name)
}

/// Returns the compiled module `id` of the current context, if it exists.
fn cached_module<'s>(scope: &mut PinScope<'s, '_>, id: &str) -> Option<Local<'s, Module>> {
    let index = context_index(scope)?;
    CONTEXTS.with(|list| {
        list.borrow()[index]
            .entries
            .get(id)
            .map(|module| Local::new(scope, module))
    })
}

/// Saves a compiled module for the current context.
fn store_module(scope: &mut PinScope<'_, '_>, id: &str, module: Local<'_, Module>) {
    let Some(index) = context_index(scope) else {
        return;
    };
    let stored = Global::new(scope, module);
    CONTEXTS.with(|list| {
        list.borrow_mut()[index]
            .entries
            .insert(id.to_owned(), stored);
    });
}

/// Returns the synthetic `zip:host` module of the current context.
fn host_module<'s>(scope: &mut PinScope<'s, '_>) -> Option<Local<'s, Module>> {
    let index = context_index(scope)?;
    if let Some(module) = CONTEXTS.with(|list| {
        list.borrow()[index]
            .host_module
            .as_ref()
            .map(|module| Local::new(scope, module))
    }) {
        return Some(module);
    }
    let name = V8String::new(scope, "zip:host")?;
    let export_name = V8String::new(scope, "host")?;
    let module = Module::create_synthetic_module(scope, name, &[export_name], evaluate_host_module);
    let stored = Global::new(scope, module);
    CONTEXTS.with(|list| list.borrow_mut()[index].host_module = Some(stored));
    Some(module)
}

/// Evaluation step of the synthetic `zip:host` module.
///
/// V8 requires a resolved promise from a synthetic module evaluation step.
#[allow(clippy::unnecessary_wraps)]
fn evaluate_host_module<'s>(
    context: Local<'s, Context>,
    module: Local<'s, Module>,
) -> Option<Local<'s, Value>> {
    v8::callback_scope!(unsafe scope, context);
    let host_object = host(scope)?;
    let export_name = V8String::new(scope, "host")?;
    if module.set_synthetic_module_export(scope, export_name, host_object.into()) != Some(true) {
        return None;
    }
    let resolver = PromiseResolver::new(scope)?;
    resolver.resolve(scope, v8::undefined(scope).into());
    Some(resolver.get_promise(scope).into())
}

/// Resolves a static `import` of an engine module.
fn resolve_engine_module<'s>(
    context: Local<'s, Context>,
    specifier: Local<'s, V8String>,
    _import_attributes: Local<'s, FixedArray>,
    _referrer: Local<'s, Module>,
) -> Option<Local<'s, Module>> {
    v8::callback_scope!(unsafe scope, context);
    let name = specifier.to_rust_string_lossy(scope);
    if name == "zip:host" {
        return host_module(scope);
    }
    module_by_id(scope, &name)
}

/// Finds, compiles and caches one engine module of the current context.
fn module_by_id<'s>(scope: &mut PinScope<'s, '_>, id: &str) -> Option<Local<'s, Module>> {
    if let Some(module) = cached_module(scope, id) {
        return Some(module);
    }
    let source = MODULES
        .iter()
        .find(|(name, _)| *name == id)
        .map(|(_, source)| *source)?;
    let cached = load_cache(id);
    let had_cache = cached.is_some();
    let text = V8String::new(scope, source)?;
    let name = V8String::new(scope, id)?;
    let origin = v8::ScriptOrigin::new(
        scope,
        name.into(),
        0,
        0,
        false,
        0,
        None,
        false,
        false,
        true,
        None,
    );
    let mut source = match cached.as_deref() {
        Some(bytes) => v8::script_compiler::Source::new_with_cached_data(
            text,
            Some(&origin),
            v8::CachedData::new(bytes),
        ),
        None => v8::script_compiler::Source::new(text, Some(&origin)),
    };
    let module = v8::script_compiler::compile_module(scope, &mut source)?;
    let rejected = source.get_cached_data().is_some_and(|data| data.rejected());
    if (!had_cache || rejected)
        && let Some(cache) = module.get_unbound_module_script(scope).create_code_cache()
    {
        save_cache(id, &cache);
    }
    store_module(scope, id, module);
    Some(module)
}

/// Runs one engine entry module in the current realm.
///
/// `id` is the entry path of the bundle, relative to `zip-js/` (for example
/// `src/observable/observable.js`). The call returns a [`ScriptError`] if the
/// module throws.
pub(crate) fn run(scope: &mut PinScope<'_, '_>, id: &str) -> Result<(), ScriptError> {
    let try_catch = pin!(v8::TryCatch::new(scope));
    let mut try_catch = try_catch.init();
    let outcome = (|| -> Option<()> {
        host_module(&mut try_catch)?;
        let module = module_by_id(&mut try_catch, id)?;
        match module.get_status() {
            ModuleStatus::Evaluated => return Some(()),
            ModuleStatus::Instantiated => {}
            ModuleStatus::Uninstantiated => {
                if module.instantiate_module(&try_catch, resolve_engine_module) != Some(true) {
                    return None;
                }
            }
            _ => return None,
        }
        module.evaluate(&try_catch)?;
        Some(())
    })();
    if try_catch.has_caught() || outcome.is_none() {
        if let Some(index) = context_index(&mut try_catch) {
            CONTEXTS.with(|list| {
                list.borrow_mut()[index].entries.remove(id);
            });
        }
        let exception = try_catch.exception();
        let (name, message) = match exception {
            Some(exception) => crate::eval::describe_exception(&try_catch, exception),
            None => ("Error".to_owned(), format!("cannot run engine module {id}")),
        };
        return Err(ScriptError { name, message });
    }
    Ok(())
}
