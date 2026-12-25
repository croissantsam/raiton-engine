//! `NodeIterator`.
//!
//! The feature-module contract is in [`super`]: `install` adds the classes and
//! the globals of one realm, and `install_document` adds the `document`
//! methods. `NodeFilter` and `TreeWalker` stay in `traversal`.
//!
//! The traversal runs in JavaScript over the node wrappers. The pre-remove
//! steps need a signal before every removal, so `install_document` wraps the
//! five tree methods that remove or move a node. The wrapper runs after
//! `bindings` installs them, so it wraps the real bindings.

use crate::ScriptError;
use v8::{Local, Object, PinScope};

/// Installs the iterator classes and globals into the realm.
pub(crate) fn install(scope: &mut PinScope<'_, '_>) -> Result<(), ScriptError> {
    crate::js_modules::run(scope, "src/iterator/classes.js")
}

/// Adds `createNodeIterator` to the `document` object and installs the hook.
pub(crate) fn install_document(scope: &mut PinScope<'_, '_>, document: Local<'_, Object>) {
    let _ = crate::js_modules::run(scope, "src/iterator/wrappers.js");
    super::traversal::install_factory(
        scope,
        document,
        "createNodeIterator",
        "__zipCreateNodeIterator",
    );
}
