//! `PaymentRequest` and `MerchantValidationEvent`: the page surface of the
//! Payment Request and Merchant Validation APIs.
//!
//! The feature-module contract is in [`super`]. This module validates a
//! payment method identifier (PMI) for the constructor of `PaymentRequest` and
//! for `MerchantValidationEvent`:
//!
//! - a string that parses as an absolute URL is a URL-based PMI, and it is
//!   valid when the scheme is `https` and the username and password are empty;
//! - any other string is a standardized PMI, valid when it matches
//!   `^[a-z][a-z0-9]*(-[a-z][a-z0-9]*)*$`.
//!
//! The URL parser belongs to the `whatwg-url-parser` brick, re-exported by
//! `zip-net`, so no URL rule lives here. Both interfaces are
//! `[SecureContext, Exposed=Window]`: the lazy names are registered only in a
//! secure context, so `in` stays false in an insecure realm. The rest of the
//! Payment Request API (`show`, `abort`, `canMakePayment`, events and
//! responses) is not implemented yet; see `docs/conformance/gaps.md`.

use crate::ScriptError;
use v8::{FunctionCallbackArguments, PinScope, ReturnValue, Value};
use zip_net::Url;

/// Registers `PaymentRequest` and `MerchantValidationEvent` for lazy loading in
/// a secure page realm.
///
/// The worker realm never registers them, because the interfaces are exposed on
/// `Window` only. The secure-context check happens here because a lazy global
/// accessor is an own property of the window, which would make `in` true even
/// where the interface must be absent.
pub(crate) fn install_lazy(scope: &mut PinScope<'_, '_>) -> Result<(), ScriptError> {
    if !is_secure_context(scope) {
        return Ok(());
    }
    crate::js_modules::register_lazy(
        scope,
        &["PaymentRequest", "MerchantValidationEvent"],
        install,
    );
    Ok(())
}

/// Reports whether the current realm is a secure context, reading the
/// `isSecureContext` getter that the mixed-content module installed.
fn is_secure_context(scope: &mut PinScope<'_, '_>) -> bool {
    crate::js_modules::lookup(scope, "isSecureContext")
        .map(|value| value.boolean_value(scope))
        .unwrap_or(false)
}

/// Installs the payment classes and their host function into the realm.
pub(crate) fn install(scope: &mut PinScope<'_, '_>) -> Result<(), ScriptError> {
    crate::js_modules::set_function(scope, "__zipPaymentMethodValid", method_valid);
    crate::js_modules::run(scope, "src/payment.js")
}

/// Runs `__zipPaymentMethodValid(pmi)`: whether `pmi` is a valid payment method
/// identifier.
fn method_valid(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let value = arguments.get(0).to_rust_string_lossy(scope);
    return_value.set(v8::Boolean::new(scope, valid_identifier(&value)).into());
}

/// Checks one payment method identifier against the two forms of the spec.
fn valid_identifier(value: &str) -> bool {
    match Url::parse(value) {
        Ok(url) => {
            url.scheme() == "https"
                && url.username().unwrap_or("").is_empty()
                && url.password().unwrap_or("").is_empty()
        }
        Err(_) => valid_standardized(value),
    }
}

/// Checks a standardized payment method identifier: a lowercase letter first,
/// then lowercase letters or digits in single-hyphen-separated groups.
fn valid_standardized(value: &str) -> bool {
    let mut bytes = value.bytes();
    let Some(first) = bytes.next() else {
        return false;
    };
    if !first.is_ascii_lowercase() {
        return false;
    }
    let mut after_hyphen = false;
    for byte in bytes {
        if byte == b'-' {
            if after_hyphen {
                return false;
            }
            after_hyphen = true;
        } else if byte.is_ascii_lowercase() {
            after_hyphen = false;
        } else if byte.is_ascii_digit() {
            if after_hyphen {
                return false;
            }
        } else {
            return false;
        }
    }
    !after_hyphen
}
