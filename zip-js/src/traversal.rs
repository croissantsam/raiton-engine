//! `NodeFilter` and `TreeWalker` for page scripts.
//!
//! The traversal algorithms stay in JavaScript because they only read the
//! `Node` surface of the wrappers: the parent, child and sibling links. The
//! document stays private to the realm session, so a walker holds
//! wrapper objects and never a raw node identifier.

use crate::ScriptError;
use v8::{Local, Object, PinScope};

/// Installs `NodeFilter` and the `TreeWalker` factory into the realm.
pub(crate) fn install(scope: &mut PinScope<'_, '_>) -> Result<(), ScriptError> {
    crate::js_modules::run(scope, "src/traversal.js")
}

/// Copies a factory function from the global object onto `object`.
pub(crate) fn install_factory(
    scope: &mut PinScope<'_, '_>,
    object: Local<'_, Object>,
    name: &str,
    global_name: &str,
) {
    let Some(factory) = crate::js_modules::lookup(scope, global_name) else {
        return;
    };
    let Some(key) = v8::String::new(scope, name) else {
        return;
    };
    object.set(scope, key.into(), factory);
    // The method also belongs on the interface prototype, so a method of a
    // frame realm can be called with a document of the page as `this`.
    if let Some(prototype) = object
        .get_prototype(scope)
        .and_then(|value| Local::<Object>::try_from(value).ok())
        && prototype
            .get(scope, key.into())
            .is_none_or(|value| value.is_undefined())
    {
        let mut installed = factory;
        if let Some(builder) = crate::js_modules::lookup(scope, "__zipFactoryDispatcher")
            .and_then(|value| Local::<v8::Function>::try_from(value).ok())
            && let Some(name_value) = v8::String::new(scope, name)
            && let Some(dispatched) =
                builder.call(scope, prototype.into(), &[name_value.into(), factory])
        {
            installed = dispatched;
        }
        prototype.set(scope, key.into(), installed);
    }
}
