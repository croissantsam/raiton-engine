//! A small ES module evaluator for scripts that use `import` or `import()`.
//!
//! Module graphs are loaded and evaluated synchronously through the script
//! loader of the host. A module request uses the page URL and the referrer
//! policy of the document that started the import.

use crate::ScriptError;
use std::cell::RefCell;
use v8::{
    FixedArray, Global, Local, Module, PinScope, Promise, PromiseResolver, String as V8String,
    Value,
};
use zip_net::{DataUrl, Url};

#[derive(Clone)]
struct ModuleEnv {
    base: String,
    page: String,
    policy: String,
    credentials: String,
}

static ENV: crate::realm_local::RealmLocal<RefCell<Option<ModuleEnv>>> =
    crate::realm_local::RealmLocal::new(Default::default);
static KEEP_ALIVE: crate::realm_local::RealmLocal<RefCell<Vec<Global<Module>>>> =
    crate::realm_local::RealmLocal::new(Default::default);
static MODULE_URLS: crate::realm_local::RealmLocal<
    RefCell<std::collections::HashMap<i32, String>>,
> = crate::realm_local::RealmLocal::new(Default::default);

/// Drops the module state of the realm that closes.
pub(crate) fn clear() {
    ENV.clear_active();
    KEEP_ALIVE.clear_active();
    MODULE_URLS.clear_active();
}

fn current_env() -> ModuleEnv {
    ENV.with(|cell| {
        cell.borrow().clone().unwrap_or(ModuleEnv {
            base: String::new(),
            page: String::new(),
            policy: "strict-origin-when-cross-origin".to_owned(),
            credentials: "same-origin".to_owned(),
        })
    })
}

/// Resolves `specifier` against `base`, returning an absolute URL.
fn resolve_specifier(base: &str, specifier: &str) -> Option<String> {
    if let Ok(url) = Url::parse(specifier) {
        return Some(url.to_string());
    }
    if base.is_empty() {
        return None;
    }
    Url::parse(base)
        .ok()?
        .join(specifier)
        .ok()
        .map(|url| url.to_string())
}

/// Loads the source text of a module URL, decoded from `data:` or `blob:`, or
/// from the script loader of the host.
fn load_module_source(
    scope: &mut PinScope<'_, '_>,
    url: &str,
    client: &str,
    referrer: &str,
    policy: &str,
    credentials: &str,
    destination: &str,
) -> Option<(String, String)> {
    if let Ok(parsed) = Url::parse(url)
        && let Ok(Some(data)) = DataUrl::parse(&parsed)
    {
        return String::from_utf8(data.bytes().to_vec())
            .ok()
            .map(|text| (text, url.to_owned()));
    }
    if url.starts_with("blob:")
        && let Some(host) = crate::js_modules::host(scope)
        && let Some(key) = V8String::new(scope, "__zipModuleLoadBlob")
        && let Some(value) = host.get(scope, key.into())
        && let Ok(function) = Local::<v8::Function>::try_from(value)
        && let Some(argument) = V8String::new(scope, url)
    {
        let global = scope.get_current_context().global(scope);
        if let Some(result) = function.call(scope, global.into(), &[argument.into()])
            && result.is_string()
        {
            return Some((result.to_rust_string_lossy(scope), url.to_owned()));
        }
    }
    let request = crate::ScriptRequest {
        url: url.to_owned(),
        client: (!client.is_empty()).then(|| client.to_owned()),
        referrer: (!referrer.is_empty()).then(|| referrer.to_owned()),
        referrer_policy: if policy.is_empty() {
            "strict-origin-when-cross-origin".to_owned()
        } else {
            policy.to_owned()
        },
        credentials: if credentials.is_empty() {
            "same-origin".to_owned()
        } else {
            credentials.to_owned()
        },
        destination: destination.to_owned(),
        mode: "cors".to_owned(),
        charset: None,
        storage_access: crate::StorageAccess::default(),
    };
    let source = crate::load_script_resource(&request)?;
    let final_url = if source.url.is_empty() {
        url.to_owned()
    } else {
        source.url
    };
    Some((source.text, final_url))
}

/// Asks the current realm whether CSP allows a module URL.
fn module_allowed(
    scope: &mut PinScope<'_, '_>,
    context: Local<'_, v8::Context>,
    url: &str,
    kind: &str,
) -> bool {
    let global = context.global(scope);
    let Some(value) = crate::js_modules::lookup(scope, "__zipCSPAllowModule") else {
        return true;
    };
    let Ok(function) = Local::<v8::Function>::try_from(value) else {
        return true;
    };
    let Some(argument) = V8String::new(scope, url) else {
        return true;
    };
    let Some(kind_argument) = V8String::new(scope, kind) else {
        return true;
    };
    function
        .call(
            scope,
            global.into(),
            &[argument.into(), kind_argument.into()],
        )
        .is_none_or(|value| value.is_true())
}

/// Asks the current realm whether mixed-content rules allow a module URL.
fn mixed_allowed(scope: &mut PinScope<'_, '_>, context: Local<'_, v8::Context>, url: &str) -> bool {
    let global = context.global(scope);
    let Some(value) = crate::js_modules::lookup(scope, "__zipMixedContentURL") else {
        return true;
    };
    let Ok(function) = Local::<v8::Function>::try_from(value) else {
        return true;
    };
    let Some(argument) = V8String::new(scope, url) else {
        return true;
    };
    let Some(destination) = V8String::new(scope, "script") else {
        return true;
    };
    function
        .call(scope, global.into(), &[argument.into(), destination.into()])
        .is_none_or(|value| !value.is_null())
}

/// The fetch destination of a module with the given import type.
fn module_destination(kind: &str) -> &'static str {
    match kind {
        "text" => "text",
        "json" => "json",
        "css" => "style",
        _ => "script",
    }
}

/// Reads the `type` import attribute from a V8 import attributes array.
fn import_type(scope: &mut PinScope<'_, '_>, attributes: Local<'_, FixedArray>) -> String {
    let mut index = 0;
    while index + 1 < attributes.length() {
        let key = attributes.get(scope, index);
        let value = attributes.get(scope, index + 1);
        if let (Some(key), Some(value)) = (key, value)
            && let (Ok(key), Ok(value)) = (
                Local::<Value>::try_from(key),
                Local::<Value>::try_from(value),
            )
            && key.is_string()
            && value.is_string()
            && key.to_rust_string_lossy(scope) == "type"
        {
            return value.to_rust_string_lossy(scope).to_lowercase();
        }
        index += 2;
    }
    String::new()
}

/// Rejects a dynamic import promise with a `TypeError`.
fn reject_type_error(
    scope: &mut PinScope<'_, '_>,
    resolver: Local<'_, PromiseResolver>,
    message: &str,
) {
    if let Some(text) = V8String::new(scope, message) {
        let error = v8::Exception::type_error(scope, text);
        resolver.reject(scope, error);
    }
}

/// Compiles one module and keeps it alive while the graph is instantiated.
fn compile_module<'s>(
    scope: &mut PinScope<'s, '_>,
    source: &str,
    resource_name: &str,
) -> Option<Local<'s, Module>> {
    let text = V8String::new(scope, source)?;
    let name = V8String::new(scope, resource_name)?;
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
    let mut source = v8::script_compiler::Source::new(text, Some(&origin));
    let module = v8::script_compiler::compile_module(scope, &mut source)?;
    if let Some(script_id) = module.script_id() {
        MODULE_URLS.with(|cell| {
            cell.borrow_mut()
                .insert(script_id, resource_name.to_owned());
        });
    }
    let global = Global::new(scope, module);
    KEEP_ALIVE.with(|cell| cell.borrow_mut().push(global));
    Some(module)
}

/// Resolves a static `import` while V8 instantiates a module graph.
#[allow(clippy::unnecessary_wraps)]
fn resolve_module_callback<'s>(
    context: Local<'s, v8::Context>,
    specifier: Local<'s, V8String>,
    import_attributes: Local<'s, FixedArray>,
    referrer: Local<'s, Module>,
) -> Option<Local<'s, Module>> {
    v8::callback_scope!(unsafe scope, context);
    let specifier = specifier.to_rust_string_lossy(scope);
    let kind = import_type(scope, import_attributes);
    let env = current_env();
    let referrer_url = referrer
        .script_id()
        .and_then(|id| MODULE_URLS.with(|cell| cell.borrow().get(&id).cloned()));
    let base = referrer_url.as_deref().unwrap_or(&env.base);
    let url = resolve_specifier(base, &specifier)?;
    if !mixed_allowed(scope, context, &url) {
        return None;
    }
    let destination = module_destination(&kind);
    let (source, final_url) = load_module_source(
        scope,
        &url,
        &env.page,
        base,
        &env.policy,
        &env.credentials,
        destination,
    )?;
    if !module_allowed(scope, context, &final_url, &kind) {
        return None;
    }
    compile_module(scope, &source, &url)
}

/// Why one module graph did not finish.
pub(crate) enum ModuleFailure {
    /// The module source did not compile.
    Parse,
    /// A static import could not be resolved or linked.
    Link,
    /// Evaluating the module graph threw or rejected.
    Runtime { exception: Option<Global<Value>> },
}

/// Compiles, instantiates and evaluates `source` as a module in the current
/// realm, reporting the phase of a failure.
pub(crate) fn evaluate_module_status(
    scope: &mut PinScope<'_, '_>,
    source: &str,
    base: &str,
    page: &str,
    policy: &str,
    credentials: &str,
) -> Result<(), ModuleFailure> {
    let previous = ENV.with(|cell| {
        cell.borrow_mut().replace(ModuleEnv {
            base: base.to_owned(),
            page: page.to_owned(),
            policy: if policy.is_empty() {
                "strict-origin-when-cross-origin".to_owned()
            } else {
                policy.to_owned()
            },
            credentials: if credentials.is_empty() {
                "same-origin".to_owned()
            } else {
                credentials.to_owned()
            },
        })
    });
    KEEP_ALIVE.with(|cell| cell.borrow_mut().clear());
    let failure = (|| {
        let Some(module) = compile_module(scope, source, base) else {
            return Err(ModuleFailure::Parse);
        };
        if module
            .instantiate_module(scope, resolve_module_callback)
            .is_none_or(|ok| !ok)
        {
            return Err(ModuleFailure::Link);
        }
        if module.evaluate(scope).is_none() || module.get_status() == v8::ModuleStatus::Errored {
            let exception = (module.get_status() == v8::ModuleStatus::Errored)
                .then(|| Global::new(scope, module.get_exception()));
            return Err(ModuleFailure::Runtime { exception });
        }
        Ok(())
    })();
    KEEP_ALIVE.with(|cell| cell.borrow_mut().clear());
    ENV.with(|cell| *cell.borrow_mut() = previous);
    failure
}

/// Compiles, instantiates and evaluates `source` as a module in the current
/// realm. `base` resolves its static imports.
pub(crate) fn evaluate_module(
    scope: &mut PinScope<'_, '_>,
    source: &str,
    base: &str,
    page: &str,
    policy: &str,
    credentials: &str,
) -> Result<(), ScriptError> {
    evaluate_module_status(scope, source, base, page, policy, credentials).map_err(|failure| {
        match failure {
            ModuleFailure::Parse => ScriptError {
                name: "SyntaxError".to_owned(),
                message: "module parse failed".to_owned(),
            },
            ModuleFailure::Link => ScriptError {
                name: "TypeError".to_owned(),
                message: "module link failed".to_owned(),
            },
            ModuleFailure::Runtime { exception } => {
                let (name, message) = match exception {
                    Some(exception) => {
                        let value = Local::new(scope, &exception);
                        crate::eval::describe_exception(scope, value)
                    }
                    None => ("Error".to_owned(), "module evaluation failed".to_owned()),
                };
                ScriptError { name, message }
            }
        }
    })
}

/// Reads `[pageUrl, policy]` from the global of the current realm.
fn import_context(
    scope: &mut PinScope<'_, '_>,
    context: Local<'_, v8::Context>,
) -> (String, String, String) {
    let global = context.global(scope);
    let mut page = String::new();
    let mut policy = "strict-origin-when-cross-origin".to_owned();
    let mut credentials = String::new();
    if let Some(value) = crate::js_modules::lookup(scope, "__zipModuleImportContext")
        && let Ok(function) = v8::Local::<v8::Function>::try_from(value)
        && let Some(value) = function.call(scope, global.into(), &[])
        && let Ok(array) = v8::Local::<v8::Array>::try_from(value)
    {
        for (index, slot) in ["0", "1", "2"].into_iter().enumerate() {
            if let Some(key) = V8String::new(scope, slot)
                && let Some(item) = array.get(scope, key.into())
                && !item.is_undefined()
                && !item.is_null()
            {
                let text = item.to_rust_string_lossy(scope);
                if index == 0 {
                    page = text;
                } else if index == 1 {
                    if !text.is_empty() {
                        policy = text;
                    }
                } else if !text.is_empty() {
                    credentials = text;
                }
            }
        }
    }
    (page, policy, credentials)
}

/// Host callback for `import(specifier)`.
fn dynamic_import<'s>(
    scope: &mut PinScope<'s, '_>,
    _host_defined_options: Local<'s, v8::Data>,
    resource_name: Local<'s, Value>,
    specifier: Local<'s, V8String>,
    import_attributes: Local<'s, FixedArray>,
) -> Option<Local<'s, Promise>> {
    let resolver = PromiseResolver::new(scope)?;
    let promise = resolver.get_promise(scope);
    let context = scope.get_current_context();
    let (page, policy, credentials) = import_context(scope, context);
    let specifier = specifier.to_rust_string_lossy(scope);
    let kind = import_type(scope, import_attributes);
    let base = if resource_name.is_string() {
        let name = resource_name.to_rust_string_lossy(scope);
        if name.is_empty() { page.clone() } else { name }
    } else {
        page.clone()
    };
    let Some(url) = resolve_specifier(&base, &specifier) else {
        reject_type_error(scope, resolver, "cannot resolve module");
        return Some(promise);
    };
    if !mixed_allowed(scope, context, &url) {
        reject_type_error(scope, resolver, "cannot load module");
        return Some(promise);
    }
    let destination = module_destination(&kind);
    let Some((source, final_url)) = load_module_source(
        scope,
        &url,
        &page,
        &base,
        &policy,
        &credentials,
        destination,
    ) else {
        reject_type_error(scope, resolver, "cannot load module");
        return Some(promise);
    };
    let check_kind = if kind.is_empty() {
        "dynamic".to_owned()
    } else {
        kind.clone()
    };
    if !module_allowed(scope, context, &final_url, &check_kind) {
        reject_type_error(scope, resolver, "cannot load module");
        return Some(promise);
    }
    if kind == "css" || kind == "json" || kind == "text" {
        let default_value = if kind == "json" {
            let Some(text) = V8String::new(scope, &source) else {
                reject_type_error(scope, resolver, "cannot load module");
                return Some(promise);
            };
            let Some(parsed) = v8::json::parse(scope, text) else {
                reject_type_error(scope, resolver, "cannot parse module");
                return Some(promise);
            };
            parsed
        } else {
            let Some(text) = V8String::new(scope, &source) else {
                reject_type_error(scope, resolver, "cannot load module");
                return Some(promise);
            };
            text.into()
        };
        let namespace = v8::Object::new(scope);
        if let Some(key) = V8String::new(scope, "default") {
            namespace.set(scope, key.into(), default_value);
        }
        resolver.resolve(scope, namespace.into());
        return Some(promise);
    }
    let previous = ENV.with(|cell| {
        cell.borrow_mut().replace(ModuleEnv {
            base: url.clone(),
            page: page.clone(),
            policy: policy.clone(),
            credentials: credentials.clone(),
        })
    });
    KEEP_ALIVE.with(|cell| cell.borrow_mut().clear());
    let evaluated = (|| {
        let module = compile_module(scope, &source, &url)?;
        if module
            .instantiate_module(scope, resolve_module_callback)
            .is_none_or(|ok| !ok)
        {
            return None;
        }
        module.evaluate(scope)?;
        Some(module.get_module_namespace())
    })();
    KEEP_ALIVE.with(|cell| cell.borrow_mut().clear());
    ENV.with(|cell| *cell.borrow_mut() = previous);
    match evaluated {
        Some(namespace) => {
            resolver.resolve(scope, namespace);
        }
        None => {
            reject_type_error(scope, resolver, "module evaluation failed");
        }
    }
    Some(promise)
}

/// Sets `import.meta.url` to the URL of the compiled module.
extern "C" fn initialize_import_meta(
    context: Local<'_, v8::Context>,
    module: Local<'_, Module>,
    meta: Local<'_, v8::Object>,
) {
    v8::callback_scope!(unsafe scope, context);
    let Some(script_id) = module.script_id() else {
        return;
    };
    let url = MODULE_URLS.with(|cell| cell.borrow().get(&script_id).cloned());
    let Some(url) = url else {
        return;
    };
    if let Some(key) = V8String::new(scope, "url")
        && let Some(value) = V8String::new(scope, &url)
    {
        let _ = meta.set(scope, key.into(), value.into());
    }
}

/// Installs the dynamic import callback on an isolate.
pub(crate) fn install(isolate: &mut v8::OwnedIsolate) {
    isolate.set_host_import_module_dynamically_callback(dynamic_import);
    isolate.set_host_initialize_import_meta_object_callback(initialize_import_meta);
}
