//! Mixed content and secure context state of one realm.
//!
//! The rules live in `zip-net`. This module installs the JavaScript helper
//! that every request path calls, and the host functions that expose the
//! rules to it.

use crate::ScriptError;
use v8::{FunctionCallbackArguments, PinScope, ReturnValue, Value};
use zip_net::{MixedContentAction, is_potentially_trustworthy_url, mixed_content_action};

/// Installs the mixed-content helper and the host bridge into one realm.
///
/// The JavaScript helper holds the secure-context state and the URL rewriting.
pub(crate) fn install(scope: &mut PinScope<'_, '_>) -> Result<(), ScriptError> {
    crate::js_modules::set_function(scope, "__zipTrustworthyURL", trustworthy_url);
    crate::js_modules::set_function(scope, "__zipMixedContentAction", mixed_action);
    crate::js_modules::run(scope, "src/mixed.js")
}

/// Runs `__zipTrustworthyURL`: reports whether a URL is potentially trustworthy.
fn trustworthy_url(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let url = arguments.get(0).to_rust_string_lossy(scope);
    return_value.set(v8::Boolean::new(scope, is_potentially_trustworthy_url(&url)).into());
}

/// Runs `__zipMixedContentAction`: returns `0` allow, `1` upgrade, `2` block.
fn mixed_action(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let secure = arguments.get(0).boolean_value(scope);
    let target = arguments.get(1).to_rust_string_lossy(scope);
    let destination = arguments.get(2).to_rust_string_lossy(scope);
    let upgrade_all = arguments.get(3).boolean_value(scope);
    let action = mixed_content_action(secure, &target, &destination, upgrade_all);
    let code = match action {
        MixedContentAction::Allow => 0,
        MixedContentAction::Upgrade => 1,
        MixedContentAction::Block => 2,
    };
    return_value.set(v8::Integer::new(scope, code).into());
}
