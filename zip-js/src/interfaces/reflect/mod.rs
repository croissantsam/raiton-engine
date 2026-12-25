//! The reflection of HTML content attributes and the URL parts of a link.
//!
//! The feature-module contract is in [`super`]. The standard defines one
//! algorithm per IDL type: a string, a URL, a boolean, an enumerated value, a
//! number, or a clamped number. One table names, for every HTML element, the
//! IDL attributes it reflects and their type, so one accessor serves every
//! tag.
//!
//! A parsed element keeps `Element.prototype`, so the accessors live there
//! and read the table by local name. An accessor that an earlier module
//! defined for a tag the table does not name stays reachable: the wrapper
//! keeps the old descriptor and calls it when the table has no entry.
//!
//! A custom getter (a value the page computes, such as the text of an option)
//! keeps the old getter when one exists; its setter still reflects, because
//! the suite checks that the setter writes the content attribute.
//!
//! A link (`a` and `area`) also gets its URL parts: `protocol`, `host`,
//! `pathname`, `search`, `hash` and the rest. The reflection cases build
//! absolute URLs with them, so a link that has them is what makes the URL
//! reflection checkable.

mod reflect_table;

use crate::ScriptError;
use v8::{Function, Local, Object, PinScope};

/// Installs the reflection table and its accessors into the realm.
pub(crate) fn install(scope: &mut PinScope<'_, '_>) -> Result<(), ScriptError> {
    let error = || ScriptError {
        name: "Error".to_owned(),
        message: "cannot install attribute reflection".to_owned(),
    };
    crate::js_modules::run_with_host(scope, reflect_table::TABLE_JS).ok_or_else(error)?;
    crate::js_modules::run(scope, "src/interfaces/reflect/js/engine.js")
}

/// Gives `document` its reflected properties: `dir`, `fgColor` and the rest.
pub(crate) fn install_document(scope: &mut PinScope<'_, '_>, document: Local<'_, Object>) {
    let global = scope.get_current_context().global(scope);
    let Some(hook) = crate::js_modules::lookup(scope, "__zipReflectDocument") else {
        return;
    };
    if !hook.is_function() {
        return;
    }
    let hook = hook.cast::<Function>();
    let try_catch = std::pin::pin!(v8::TryCatch::new(scope));
    let try_catch = try_catch.init();
    let _ = hook.call(&try_catch, global.into(), &[document.into()]);
}
