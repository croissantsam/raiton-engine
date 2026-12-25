//! Named access on the page global: `window.frames`, `window.<id>`, `window.<name>`.
//!
//! A browser resolves an unknown property of a window through the named
//! properties of its document: `frames` is the collection of the child windows,
//! then comes the `id` of an element, then its `name`, both in tree order. The
//! page runs on the V8 global object, so this module installs one named property
//! handler on the global template. V8 consults that handler only when a real
//! global misses, so `document`, a function and a page global keep their own
//! meaning, and the handler can never shadow them.
//!
//! The handler itself is small: it asks the JavaScript helper for the value of
//! the name, because the frames, the wrappers and the document all live in
//! script. A name the helper does not know stays absent, so `window.nothing` is
//! `undefined` and `typeof nothing` is `"undefined"`.

use super::bindings::string;
use crate::ScriptError;
use std::cell::{Cell, RefCell};
use v8::{
    Boolean, Function, FunctionTemplate, Global, IndexedPropertyHandlerConfiguration, Intercepted,
    Local, Name, NamedPropertyHandlerConfiguration, ObjectTemplate, PinScope,
    PropertyCallbackArguments, ReturnValue, Value,
};

/// The global template of the open isolate.
///
/// V8 takes the named property handler of a window from the template that
/// makes its context, and every context of the page must use the same one.
/// The template is built before the first context, while no context is
/// entered, and freed with the realms of the page.
static GLOBAL_TEMPLATE: crate::realm_local::RealmLocal<RefCell<Option<Global<ObjectTemplate>>>> =
    crate::realm_local::RealmLocal::new(Default::default);

/// The global template of a worker or service worker realm.
///
/// A worker global object is a `WorkerGlobalScope`, whose prototype the worker
/// script installs after the realm opens, so this template keeps a mutable
/// prototype and no window prototype object is made from it.
static WORKER_TEMPLATE: crate::realm_local::RealmLocal<RefCell<Option<Global<ObjectTemplate>>>> =
    crate::realm_local::RealmLocal::new(Default::default);

thread_local! {
    /// Set while the handler resolves a name.
    ///
    /// The handler reads the helper itself from the global, and that read misses
    /// too, so a second entry would walk the same miss forever and overflow the
    /// stack. The flag makes the nested lookup an ordinary miss.
    static RESOLVING: Cell<bool> = const { Cell::new(false) };
}

/// Builds the global template of the isolate and keeps it for its contexts.
///
/// The template is built while no context is entered, because V8 installs the
/// handler of a window when it makes the context: a handler set on the global
/// object later does not see a variable of the global scope.
pub(crate) fn prepare<'s, 'i>(scope: &mut PinScope<'s, 'i, ()>) -> Local<'s, ObjectTemplate> {
    // A window realm's global object is a `Window` instance whose prototype is
    // the `Window.prototype` object that V8 makes from the prototype template.
    // WebIDL makes the interface prototype object of a global interface an
    // immutable prototype exotic object, and the window chain never changes
    // its prototype. V8 installs that invariant when it creates the global
    // object, so it comes from the template and not from script.
    let window = FunctionTemplate::new_without_callback(scope);
    let _window_prototype = window.prototype_template(scope);
    // The flag lives on the instance template of the `Window` function, which
    // is the constructor of the global object template that V8 uses to make
    // the inner global object.
    window.instance_template(scope).set_immutable_proto();
    let template = ObjectTemplate::new_from_template(scope, window);
    configure_handlers(template);
    GLOBAL_TEMPLATE.with(|cell| *cell.borrow_mut() = Some(Global::new(scope, template)));
    let worker = ObjectTemplate::new(scope);
    configure_handlers(worker);
    WORKER_TEMPLATE.with(|cell| *cell.borrow_mut() = Some(Global::new(scope, worker)));
    template
}

/// Installs the named and indexed handlers that resolve a missing window name.
fn configure_handlers(template: Local<'_, ObjectTemplate>) {
    // NON_MASKING keeps every real global in front of the handler. Without it V8
    // asks the handler for `Array`, `test` and the other globals before their own
    // property, and an element whose id is `test` would then hide the `test()`
    // function of the test harness.
    let configuration = NamedPropertyHandlerConfiguration::new()
        .getter(named_getter)
        .deleter(named_deleter)
        .flags(v8::PropertyHandlerFlags::NON_MASKING);
    template.set_named_property_handler(configuration);
    // `window[0]` is an index, and V8 sends an index to the indexed handler
    // before the named one, so the child windows need this second handler.
    let indexed = IndexedPropertyHandlerConfiguration::new()
        .getter(indexed_getter)
        .flags(v8::PropertyHandlerFlags::NON_MASKING);
    template.set_indexed_property_handler(indexed);
}

/// Returns the global template of the isolate, for a context made after it.
pub(crate) fn global_template<'s>(
    scope: &mut PinScope<'s, '_>,
) -> Option<Local<'s, ObjectTemplate>> {
    GLOBAL_TEMPLATE.with(|cell| {
        cell.borrow()
            .as_ref()
            .map(|template| Local::new(scope, template))
    })
}

/// Returns the worker global template of the isolate, for a worker context.
pub(crate) fn worker_template<'s>(
    scope: &mut PinScope<'s, '_, ()>,
) -> Option<Local<'s, ObjectTemplate>> {
    WORKER_TEMPLATE.with(|cell| {
        cell.borrow()
            .as_ref()
            .map(|template| Local::new(scope, template))
    })
}

/// Drops the templates with the realms of the page that used them.
pub(crate) fn clear() {
    GLOBAL_TEMPLATE.clear_active();
    WORKER_TEMPLATE.clear_active();
}

/// Installs the JavaScript side of the lookup, after `document` exists.
pub(crate) fn install(scope: &mut PinScope<'_, '_>) -> Result<(), ScriptError> {
    crate::js_modules::run(scope, "src/named.js")?;
    crate::js_modules::set_function(scope, "__zipResolveGlobal", resolve_global_js);
    Ok(())
}

/// Resolves a missing property of the global object, for the named properties
/// object when a proxy on the prototype chain stops the global handler.
fn resolve_global_js(
    scope: &mut PinScope<'_, '_>,
    arguments: v8::FunctionCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let argument = arguments.get(0);
    if argument.is_undefined() {
        return;
    }
    let Some(key) = argument.to_string(scope) else {
        return;
    };
    let text = key.to_rust_string_lossy(scope);
    if text.is_empty() {
        return;
    }
    let target = scope.get_current_context();
    if crate::js_modules::global_deleted_in(scope, target, &text) {
        return;
    }
    if let Some(result) = crate::js_modules::run_lazy_in_context(scope, target, &text) {
        let global = target.global(scope);
        if result.is_ok()
            && let Some(value) =
                string(scope, &text).and_then(|name| global.get(scope, name.into()))
            && !value.is_undefined()
        {
            return_value.set(value);
        }
        return;
    }
    let Some(helper) = crate::js_modules::host_for_context(scope, target).and_then(|host| {
        string(scope, "__zipNamedLookup").and_then(|name| host.get(scope, name.into()))
    }) else {
        return;
    };
    if !helper.is_function() {
        return;
    }
    let Some(argument) = string(scope, &text) else {
        return;
    };
    let function = helper.cast::<v8::Function>();
    let global = target.global(scope);
    let try_catch = std::pin::pin!(v8::TryCatch::new(scope));
    let try_catch = try_catch.init();
    if let Some(result) = function.call(&try_catch, global.into(), &[argument.into()])
        && !result.is_undefined()
    {
        return_value.set(result);
    }
}

/// Answers one unknown property of the global through the document.
///
/// A symbol key and a name the document does not carry answer `Intercepted::kNo`,
/// so V8 continues as a normal miss and the property stays absent. The handler
/// reads the helper from the global itself, and such a read misses as well, so a
/// flag turns the nested miss into an ordinary one.
fn named_getter(
    scope: &mut PinScope<'_, '_>,
    name: Local<'_, Name>,
    arguments: PropertyCallbackArguments<'_>,
    return_value: ReturnValue<'_, Value>,
) -> Intercepted {
    let key: Local<'_, Value> = name.into();
    if !key.is_string() {
        return Intercepted::kNo;
    }
    if RESOLVING.with(|flag| flag.replace(true)) {
        return Intercepted::kNo;
    }
    let _guard = Resolving;
    let context = arguments.holder().get_creation_context(scope);
    resolve(scope, name, context, return_value)
}

/// Records the deletion of an absent global name, so a lazy domain does not
/// define it later. The deletion itself succeeds, as for a missing property.
fn named_deleter(
    scope: &mut PinScope<'_, '_>,
    name: Local<'_, Name>,
    _arguments: PropertyCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Boolean>,
) -> Intercepted {
    if !name.is_string() {
        return Intercepted::kNo;
    }
    let key = name.to_rust_string_lossy(scope);
    if key.starts_with("__zip") {
        return Intercepted::kNo;
    }
    crate::js_modules::mark_global_deleted(scope, &key);
    return_value.set_bool(true);
    Intercepted::kYes
}

/// Answers one index of the global through the child windows.
///
/// V8 asks this handler for `window[0]` because the key is an array index, and
/// the documented lookup of a number is the window of that child frame.
fn indexed_getter(
    scope: &mut PinScope<'_, '_>,
    index: u32,
    arguments: PropertyCallbackArguments<'_>,
    return_value: ReturnValue<'_, Value>,
) -> Intercepted {
    if RESOLVING.with(|flag| flag.replace(true)) {
        return Intercepted::kNo;
    }
    let _guard = Resolving;
    let context = arguments.holder().get_creation_context(scope);
    resolve_text(scope, &index.to_string(), context, return_value)
}

/// Clears the resolving flag when the handler returns, on every path.
struct Resolving;

impl Drop for Resolving {
    fn drop(&mut self) {
        RESOLVING.with(|flag| flag.set(false));
    }
}

/// Resolves one name through the JavaScript helper of the realm.
fn resolve(
    scope: &mut PinScope<'_, '_>,
    name: Local<'_, Name>,
    context: Option<Local<'_, v8::Context>>,
    return_value: ReturnValue<'_, Value>,
) -> Intercepted {
    let key = name.to_rust_string_lossy(scope);
    resolve_text(scope, &key, context, return_value)
}

/// Resolves one name, as text, through the JavaScript helper of the realm.
fn resolve_text(
    scope: &mut PinScope<'_, '_>,
    key: &str,
    context: Option<Local<'_, v8::Context>>,
    mut return_value: ReturnValue<'_, Value>,
) -> Intercepted {
    if key.is_empty() {
        return Intercepted::kNo;
    }
    let target = context.unwrap_or_else(|| scope.get_current_context());
    if crate::js_modules::global_deleted_in(scope, target, key) {
        return Intercepted::kNo;
    }
    let global = target.global(scope);
    if let Some(result) = crate::js_modules::run_lazy_in_context(scope, target, key) {
        if result.is_ok()
            && let Some(value) = string(scope, key).and_then(|key| global.get(scope, key.into()))
            && !value.is_undefined()
        {
            return_value.set(value);
            return Intercepted::kYes;
        }
        if let Err(error) = result
            && std::env::var_os("ZIP_HARNESS_DEBUG").is_some()
        {
            eprintln!("lazy install of {key} failed: {error}");
        }
        return Intercepted::kNo;
    }
    let Some(helper) = crate::js_modules::host_for_context(scope, target).and_then(|host| {
        string(scope, "__zipNamedLookup").and_then(|key| host.get(scope, key.into()))
    }) else {
        return Intercepted::kNo;
    };
    if !helper.is_function() {
        return Intercepted::kNo;
    }
    let Some(argument) = string(scope, key) else {
        return Intercepted::kNo;
    };
    let function = helper.cast::<Function>();
    // A named property never throws, so an exception of the document is
    // answered as an absent property and never reaches the lookup that caused
    // it.
    let try_catch = std::pin::pin!(v8::TryCatch::new(scope));
    let try_catch = try_catch.init();
    let Some(result) = function.call(&try_catch, global.into(), &[argument.into()]) else {
        return Intercepted::kNo;
    };
    if result.is_undefined() {
        return Intercepted::kNo;
    }
    return_value.set(result);
    Intercepted::kYes
}
