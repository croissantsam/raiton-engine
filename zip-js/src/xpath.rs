//! `XPathResult` and `document.evaluate`.
//!
//! The evaluator runs over the DOM bindings, so it needs no tree access of its
//! own: it walks `firstChild`, `nextSibling`, `attributes` and `ownerElement`.
//! The source covers the part of XPath 1.0 that the DOM cases use: location
//! paths, the axes, name and node-type tests, positional predicates, unions,
//! the comparison of node-sets and the core functions. A prefixed name does not
//! resolve yet; a test compares the local name.
//!
//! A node-set keeps document order, because a predicate reads `position()` and
//! `last()`. An element sorts before its attributes, and an attribute before
//! the children of its element.

use crate::ScriptError;
use v8::{FunctionCallbackArguments, Local, PinScope, ReturnValue, Value};

/// Registers XPath for lazy loading.
///
/// A read of `XPathResult` or a call of `document.evaluate` runs [`install`]
/// the first time.
pub(crate) fn install_lazy(scope: &mut PinScope<'_, '_>) -> Result<(), ScriptError> {
    crate::js_modules::register_lazy(scope, &["XPathResult"], install);
    let global = scope.get_current_context().global(scope);
    let Some(key) = v8::String::new(scope, "document") else {
        return Ok(());
    };
    let Some(document) = global
        .get(scope, key.into())
        .and_then(|value| value.to_object(scope))
    else {
        return Ok(());
    };
    crate::bindings::set_function(scope, document, "evaluate", lazy_evaluate);
    Ok(())
}

/// Runs `document.evaluate` once the XPath domain is installed.
fn lazy_evaluate(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let _ = install(scope);
    let global = scope.get_current_context().global(scope);
    let Some(key) = v8::String::new(scope, "document") else {
        return;
    };
    let Some(document) = global
        .get(scope, key.into())
        .and_then(|value| value.to_object(scope))
    else {
        return;
    };
    let Some(function_key) = v8::String::new(scope, "evaluate") else {
        return;
    };
    let Some(function) = document
        .get(scope, function_key.into())
        .and_then(|value| Local::<v8::Function>::try_from(value).ok())
    else {
        return;
    };
    let values: Vec<Local<'_, Value>> = (0..arguments.length()).map(|i| arguments.get(i)).collect();
    if let Some(result) = function.call(scope, arguments.this().into(), &values) {
        return_value.set(result);
    }
}

/// Installs `XPathResult` and `document.evaluate` in the realm.
///
/// The caller runs this after [`super::bindings`], because the evaluator walks
/// the document and the method goes on the document object.
pub(crate) fn install(scope: &mut PinScope<'_, '_>) -> Result<(), ScriptError> {
    crate::js_modules::run(scope, "src/xpath/js/preamble.js")?;
    install_evaluate(scope);
    Ok(())
}

/// Puts the evaluator on the document object as `evaluate`.
///
/// The source leaves it on the host object as `__zipXPathEvaluate`, because the
/// document is an object of the bindings and not a class of this module.
fn install_evaluate(scope: &mut PinScope<'_, '_>) {
    let global = scope.get_current_context().global(scope);
    let Some(key) = v8::String::new(scope, "document") else {
        return;
    };
    let Some(document) = global
        .get(scope, key.into())
        .and_then(|value| value.to_object(scope))
    else {
        return;
    };
    super::traversal::install_factory(scope, document, "evaluate", "__zipXPathEvaluate");
}
