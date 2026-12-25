//! `FormData` and `FormDataEvent`.
//!
//! The feature-module contract is in [`super`]. A `FormData` is an ordered
//! entry list; a form constructor copies the successful controls it can read
//! through the element wrappers. `FormDataEvent` carries that list, as the
//! form submission algorithm does.
//!
//! A submission of the form itself is here too: `__zipFormSubmit` builds the
//! entry list and the query of a GET submission, then gives a frame target to
//! the frame module and a `_blank` target to `window.open`. A POST body and a
//! navigation of the page need the host, so they stop here.

use crate::ScriptError;
use v8::PinScope;

/// Runs `__zipFormSubmitRequest`: notes a form submission for the host.
///
/// The realm has built the entry list and the absolute address. The host
/// answers whether it took the submission, so the realm can fall back to the
/// frame it can navigate itself.
fn form_submit_request(
    scope: &mut PinScope<'_, '_>,
    arguments: v8::FunctionCallbackArguments<'_>,
    mut return_value: v8::ReturnValue<'_, v8::Value>,
) {
    let url = arguments.get(0).to_rust_string_lossy(scope);
    let method = arguments.get(1).to_rust_string_lossy(scope);
    let target = arguments.get(2).to_rust_string_lossy(scope);
    let enctype = arguments.get(3).to_rust_string_lossy(scope);
    let body = arguments.get(4).to_rust_string_lossy(scope);
    let taken = crate::window::with_host(
        |host| host.submit_form(&url, &method, &target, &enctype, &body),
        false,
    );
    return_value.set(v8::Boolean::new(scope, taken).into());
}

/// Installs `FormData` and `FormDataEvent` into the realm.
pub(crate) fn install(scope: &mut PinScope<'_, '_>) -> Result<(), ScriptError> {
    crate::js_modules::set_function(scope, "__zipFormSubmitRequest", form_submit_request);
    crate::js_modules::run(scope, "src/form_data/js/header.js")
}
