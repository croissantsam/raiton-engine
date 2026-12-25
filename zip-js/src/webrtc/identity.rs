//! Host bridge for Identity for WebRTC 1.0: loads the IdP proxy script of one
//! provider through the page script loader.
//!
//! The IdP proxy is a script served from `https://<provider>/.well-known/idp-proxy/<protocol>`.
//! `zip-js` runs it in a function scope of the page realm with a `location` of
//! the proxy URL and an `rtcIdentityProvider` registrar. The host owns the
//! request and the certificate trust, so this crate opens no socket.

use crate::{ScriptError, ScriptRequest};
use v8::{FunctionCallbackArguments, PinScope, ReturnValue, Value};

/// Installs the identity host functions into one realm.
pub(crate) fn install(scope: &mut PinScope<'_, '_>) -> Result<(), ScriptError> {
    crate::js_modules::set_function(scope, "__zipIdentityLoad", identity_load);
    Ok(())
}

/// Runs `__zipIdentityLoad(url, pageUrl)`: returns `{ ok, text, url }`.
///
/// The reply is `ok: false` when the host cannot load the script (missing
/// provider, unreachable host, non-2xx reply). The status code is not exposed
/// by the script loader, so `httpRequestStatusCode` stays `null`.
fn identity_load(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let url = arguments.get(0).to_rust_string_lossy(scope);
    let client = arguments.get(1).to_rust_string_lossy(scope);
    let request = ScriptRequest {
        url: url.clone(),
        client: (!client.is_empty()).then(|| client.clone()),
        referrer: (!client.is_empty()).then(|| client.clone()),
        referrer_policy: "strict-origin-when-cross-origin".to_owned(),
        credentials: "include".to_owned(),
        destination: "script".to_owned(),
        mode: "no-cors".to_owned(),
        charset: None,
        storage_access: crate::StorageAccess::default(),
    };
    let loaded = crate::load_script_resource(&request);
    let object = v8::Object::new(scope);
    let set = |scope: &mut PinScope<'_, '_>, name: &str, value: v8::Local<'_, Value>| {
        if let Some(key) = crate::bindings::string(scope, name) {
            object.set(scope, key.into(), value);
        }
    };
    match loaded {
        Some(source) => {
            set(scope, "ok", v8::Boolean::new(scope, true).into());
            if let Some(text) = v8::String::new(scope, &source.text) {
                set(scope, "text", text.into());
            }
            let final_url = if source.url.is_empty() {
                url.as_str()
            } else {
                source.url.as_str()
            };
            if let Some(final_url) = v8::String::new(scope, final_url) {
                set(scope, "url", final_url.into());
            }
        }
        None => {
            set(scope, "ok", v8::Boolean::new(scope, false).into());
        }
    }
    return_value.set(object.into());
}
