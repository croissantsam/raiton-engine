//! The Push API state, the subscription keys and the local push service.
//!
//! One store lives per page realm, shared by its frames, workers and service
//! workers, and dropped with the page. A subscription holds the P-256 ECDH
//! private key, the auth secret and the owner key (a registration scope, or
//! the window's `window:<origin>` slot). The endpoint is an HTTPS URL on the
//! page's origin with a unique token; a `POST` to it in `fetch` reaches
//! [`deliver`], which checks the RFC 8291 `aes128gcm` body, decrypts it with
//! the stored keys, and dispatches a `PushEvent` to the owning service worker
//! realm.
//!
//! The JS visible classes live in `src/sw/js/30-push.ts` and `ZIP` crypto
//! primitives in `zip-js/src/crypto.rs`.

use crate::ScriptError;
use aws_lc_rs::aead::{AES_128_GCM, Aad, LessSafeKey, Nonce, UnboundKey};
use aws_lc_rs::agreement::{self, UnparsedPublicKey};
use aws_lc_rs::encoding::{AsBigEndian, EcPrivateKeyBin};
use aws_lc_rs::hkdf::{self, HKDF_SHA256};
use aws_lc_rs::rand::{SecureRandom, SystemRandom};
use std::cell::RefCell;
use std::collections::{BTreeMap, HashMap};
use v8::{FunctionCallbackArguments, Integer, Local, PinScope, ReturnValue, Value};

struct Subscription {
    token: String,
    endpoint: String,
    origin: String,
    private_key: [u8; 32],
    public_key: Vec<u8>,
    auth_secret: [u8; 16],
    user_visible_only: bool,
    app_server_key: Option<Vec<u8>>,
    worker_realm: u64,
}

#[derive(Default)]
struct PushState {
    subscriptions: BTreeMap<String, Subscription>,
    by_token: HashMap<String, String>,
    next_token: u64,
}

static STATE: crate::realm_local::RealmLocal<RefCell<PushState>> =
    crate::realm_local::RealmLocal::new(Default::default);

/// Installs the push bridge and the Push API classes in the current realm.
pub(crate) fn install(scope: &mut PinScope<'_, '_>) -> Result<(), ScriptError> {
    crate::js_modules::set_function(scope, "__zipPushSubscribe", push_subscribe);
    crate::js_modules::set_function(scope, "__zipPushGetSubscription", push_get);
    crate::js_modules::set_function(scope, "__zipPushUnsubscribe", push_unsubscribe);
    crate::js_modules::set_function(scope, "__zipPushDeliver", push_deliver);
    crate::js_modules::set_function(scope, "__zipPushSetWorker", push_set_worker);
    crate::js_modules::run(scope, "src/sw/js/30-push.js")
}

/// Releases the push store of the page realm that closes.
pub(crate) fn clear() {
    STATE.clear_active();
}

fn json_string(value: &str) -> String {
    let mut out = String::with_capacity(value.len() + 2);
    out.push('"');
    for character in value.chars() {
        match character {
            '"' => out.push_str("\\\""),
            '\\' => out.push_str("\\\\"),
            '\n' => out.push_str("\\n"),
            '\r' => out.push_str("\\r"),
            '\t' => out.push_str("\\t"),
            c if (c as u32) < 0x20 => out.push_str(&format!("\\u{:04x}", c as u32)),
            c => out.push(c),
        }
    }
    out.push('"');
    out
}

fn json_bytes(bytes: &[u8]) -> String {
    let mut out = String::with_capacity(bytes.len() * 4 + 2);
    out.push('[');
    for (index, byte) in bytes.iter().enumerate() {
        if index > 0 {
            out.push(',');
        }
        out.push_str(&byte.to_string());
    }
    out.push(']');
    out
}

fn subscription_json(subscription: &Subscription) -> String {
    let app_key = match &subscription.app_server_key {
        Some(bytes) => json_bytes(bytes),
        None => "null".to_owned(),
    };
    format!(
        "{{\"endpoint\":{},\"userVisibleOnly\":{},\"appServerKey\":{},\"p256dh\":{},\"auth\":{}}}",
        json_string(&subscription.endpoint),
        subscription.user_visible_only,
        app_key,
        json_bytes(&subscription.public_key),
        json_bytes(&subscription.auth_secret),
    )
}

fn bytes_arg(scope: &mut PinScope<'_, '_>, value: Local<'_, Value>) -> Vec<u8> {
    crate::crypto::read_bytes(scope, value)
}

/// Returns whether `public` is a valid uncompressed P-256 point.
fn valid_p256_point(public: &[u8]) -> bool {
    if public.len() != 65 || public[0] != 0x04 {
        return false;
    }
    let Ok(private) = agreement::PrivateKey::generate(&agreement::ECDH_P256) else {
        return false;
    };
    let peer = UnparsedPublicKey::new(&agreement::ECDH_P256, public);
    agreement::agree(&private, peer, (), |_secret| Ok(())).is_ok()
}

fn error_json(name: &str, message: &str) -> String {
    format!(
        "{{\"error\":{{\"name\":{},\"message\":{}}}}}",
        json_string(name),
        json_string(message)
    )
}

/// Runs `__zipPushSubscribe(owner, origin, topLevel, userVisibleOnly, appKey,
/// hasAppKey, workerRealm)`.
fn push_subscribe(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let owner = arguments.get(0).to_rust_string_lossy(scope);
    let origin = arguments.get(1).to_rust_string_lossy(scope);
    let top_level = arguments.get(2).boolean_value(scope);
    let user_visible_only = arguments.get(3).boolean_value(scope);
    let has_app_key = arguments.get(4).boolean_value(scope);
    let app_key_bytes = bytes_arg(scope, arguments.get(5));
    let worker_realm = arguments.get(6).number_value(scope).unwrap_or(0.0).max(0.0) as u64;

    let result = (|| -> Result<String, (String, String)> {
        if !top_level {
            return Err((
                "NotAllowedError".to_owned(),
                "Push is not allowed in a cross-origin frame".to_owned(),
            ));
        }
        let notifications = crate::permissions::get(&origin, "notifications");
        let push = crate::permissions::get(&origin, "push");
        if notifications == "denied" || push == "denied" {
            return Err((
                "NotAllowedError".to_owned(),
                "The push permission is denied".to_owned(),
            ));
        }
        if notifications != "granted" && push != "granted" {
            return Err((
                "NotAllowedError".to_owned(),
                "The push permission is not granted".to_owned(),
            ));
        }
        let app_server_key = if has_app_key {
            if app_key_bytes.is_empty() || !valid_p256_point(&app_key_bytes) {
                return Err((
                    "InvalidAccessError".to_owned(),
                    "The applicationServerKey is not a valid P-256 point".to_owned(),
                ));
            }
            Some(app_key_bytes)
        } else {
            None
        };
        let existing = STATE.with(|cell| {
            let mut state = cell.borrow_mut();
            state.subscriptions.get_mut(&owner).map(|existing| {
                if worker_realm > 0 {
                    existing.worker_realm = worker_realm;
                }
                subscription_json(existing)
            })
        });
        if let Some(json) = existing {
            return Ok(json);
        }
        let Ok(private) = agreement::PrivateKey::generate(&agreement::ECDH_P256) else {
            return Err((
                "NotSupportedError".to_owned(),
                "Cannot generate a P-256 key".to_owned(),
            ));
        };
        let Ok(raw): Result<EcPrivateKeyBin<'static>, _> = private.as_be_bytes() else {
            return Err((
                "NotSupportedError".to_owned(),
                "Cannot export the P-256 key".to_owned(),
            ));
        };
        let private_slice: &[u8] = raw.as_ref();
        let mut private_key = [0u8; 32];
        if private_slice.len() != 32 {
            return Err((
                "NotSupportedError".to_owned(),
                "Cannot export the P-256 key".to_owned(),
            ));
        }
        private_key.copy_from_slice(private_slice);
        let Ok(public) = private.compute_public_key() else {
            return Err((
                "NotSupportedError".to_owned(),
                "Cannot compute the P-256 key".to_owned(),
            ));
        };
        let mut auth_secret = [0u8; 16];
        if SystemRandom::new().fill(&mut auth_secret).is_err() {
            return Err((
                "NotSupportedError".to_owned(),
                "Cannot generate the auth secret".to_owned(),
            ));
        }
        let json = STATE.with(|cell| {
            let mut state = cell.borrow_mut();
            state.next_token += 1;
            let token = format!("{:016x}", state.next_token);
            let endpoint = format!("{origin}/__zip-push/{token}");
            let subscription = Subscription {
                token: token.clone(),
                endpoint,
                origin,
                private_key,
                public_key: public.as_ref().to_vec(),
                auth_secret,
                user_visible_only,
                app_server_key,
                worker_realm,
            };
            let json = subscription_json(&subscription);
            state.by_token.insert(token, owner.clone());
            state.subscriptions.insert(owner, subscription);
            json
        });
        Ok(json)
    })();
    let text = match result {
        Ok(json) => json,
        Err((name, message)) => error_json(&name, &message),
    };
    if let Some(value) = v8::String::new(scope, &text) {
        return_value.set(value.into());
    }
}

/// Runs `__zipPushGetSubscription(owner, workerRealm)`.
fn push_get(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let owner = arguments.get(0).to_rust_string_lossy(scope);
    let worker_realm = arguments.get(1).number_value(scope).unwrap_or(0.0).max(0.0) as u64;
    let json = STATE.with(|cell| {
        let mut state = cell.borrow_mut();
        match state.subscriptions.get_mut(&owner) {
            Some(subscription) => {
                if worker_realm > 0 {
                    subscription.worker_realm = worker_realm;
                }
                subscription_json(subscription)
            }
            None => "null".to_owned(),
        }
    });
    if let Some(value) = v8::String::new(scope, &json) {
        return_value.set(value.into());
    }
}

/// Runs `__zipPushSetWorker(owner, workerRealm)`.
fn push_set_worker(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let owner = arguments.get(0).to_rust_string_lossy(scope);
    let worker_realm = arguments.get(1).number_value(scope).unwrap_or(0.0).max(0.0) as u64;
    let ok = STATE.with(|cell| {
        let mut state = cell.borrow_mut();
        match state.subscriptions.get_mut(&owner) {
            Some(subscription) => {
                if worker_realm > 0 {
                    subscription.worker_realm = worker_realm;
                }
                true
            }
            None => false,
        }
    });
    return_value.set(v8::Boolean::new(scope, ok).into());
}

/// Runs `__zipPushUnsubscribe(owner)`.
fn push_unsubscribe(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let owner = arguments.get(0).to_rust_string_lossy(scope);
    let removed = STATE.with(|cell| {
        let mut state = cell.borrow_mut();
        match state.subscriptions.remove(&owner) {
            Some(subscription) => {
                state.by_token.remove(&subscription.token);
                true
            }
            None => false,
        }
    });
    return_value.set(v8::Boolean::new(scope, removed).into());
}

fn hkdf32(salt: &[u8], ikm: &[u8], info: &[u8], length: usize) -> Option<Vec<u8>> {
    struct Len(usize);
    impl hkdf::KeyType for Len {
        fn len(&self) -> usize {
            self.0
        }
    }
    let salt = hkdf::Salt::new(HKDF_SHA256, salt);
    let prk = salt.extract(ikm);
    let slices: [&[u8]; 1] = [info];
    let okm = prk.expand(&slices, Len(length)).ok()?;
    let mut out = vec![0u8; length];
    okm.fill(&mut out).ok()?;
    Some(out)
}

/// Decrypts an RFC 8291 `aes128gcm` body with the subscription keys.
fn decrypt_push(body: &[u8], subscription: &Subscription) -> Option<Vec<u8>> {
    if body.len() < 21 {
        return None;
    }
    let salt = &body[..16];
    let record_size = u32::from_be_bytes([body[16], body[17], body[18], body[19]]) as usize;
    let record_size = if record_size == 0 { 4096 } else { record_size };
    let keyid_len = body[20] as usize;
    if body.len() < 21 + keyid_len || keyid_len != 65 {
        return None;
    }
    let app_public = &body[21..21 + keyid_len];
    let ciphertext = &body[21 + keyid_len..];
    if ciphertext.is_empty() || ciphertext.len() > record_size {
        return None;
    }
    let private =
        agreement::PrivateKey::from_private_key(&agreement::ECDH_P256, &subscription.private_key)
            .ok()?;
    let peer = UnparsedPublicKey::new(&agreement::ECDH_P256, app_public);
    let ecdh = agreement::agree(&private, peer, (), |secret| {
        Ok::<Vec<u8>, ()>(secret.to_vec())
    })
    .ok()?;
    let mut info = Vec::with_capacity(18 + subscription.public_key.len() + app_public.len());
    info.extend_from_slice(b"WebPush: info\0");
    info.extend_from_slice(&subscription.public_key);
    info.extend_from_slice(app_public);
    let ikm = hkdf32(&subscription.auth_secret, &ecdh, &info, 32)?;
    let key = hkdf32(salt, &ikm, b"Content-Encoding: aes128gcm\0", 16)?;
    let nonce = hkdf32(salt, &ikm, b"Content-Encoding: nonce\0", 12)?;
    let unbound = UnboundKey::new(&AES_128_GCM, &key).ok()?;
    let key = LessSafeKey::new(unbound);
    let mut nonce_bytes = [0u8; 12];
    nonce_bytes.copy_from_slice(&nonce);
    let nonce = Nonce::assume_unique_for_key(nonce_bytes);
    let mut in_out = ciphertext.to_vec();
    let plaintext = key.open_in_place(nonce, Aad::empty(), &mut in_out).ok()?;
    let mut end = plaintext.len();
    while end > 0 && plaintext[end - 1] == 0 {
        end -= 1;
    }
    if end == 0 || plaintext[end - 1] != 2 {
        return None;
    }
    Some(plaintext[..end - 1].to_vec())
}

/// Dispatches a `PushEvent` in the owning service worker realm.
fn dispatch_push(scope: &mut PinScope<'_, '_>, worker_realm: u64, data: Option<&[u8]>) -> bool {
    if worker_realm == 0 {
        return false;
    }
    let mut ok = false;
    crate::worker::with_worker_context(scope, worker_realm, |scope| {
        let context = scope.get_current_context();
        let global = context.global(scope);
        let Some(key) = crate::bindings::string(scope, "__zipSwDispatchPush") else {
            return;
        };
        let Some(value) = global.get(scope, key.into()) else {
            return;
        };
        let Ok(function) = Local::<v8::Function>::try_from(value) else {
            return;
        };
        let argument: Local<Value> = match data {
            Some(bytes) => match v8::String::new(scope, &crate::crypto::byte_string(bytes)) {
                Some(text) => text.into(),
                None => return,
            },
            None => v8::null(scope).into(),
        };
        if function.call(scope, global.into(), &[argument]).is_some() {
            ok = true;
        }
    });
    ok
}

/// Runs `__zipPushDeliver(method, url, body, contentEncoding, ttl)`.
///
/// Returns 0 when the URL is not a push endpoint of this page, otherwise the
/// HTTP status the fetch must resolve with.
fn push_deliver(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let method = arguments.get(0).to_rust_string_lossy(scope);
    let url = arguments.get(1).to_rust_string_lossy(scope);
    let body = bytes_arg(scope, arguments.get(2));
    let content_encoding = arguments.get(3).to_rust_string_lossy(scope);
    let ttl = arguments.get(4).to_rust_string_lossy(scope);
    let Some(at) = url.find("/__zip-push/") else {
        return_value.set(Integer::new(scope, 0).into());
        return;
    };
    let rest = &url[at + "/__zip-push/".len()..];
    let token: String = rest.split(['/', '?', '#']).next().unwrap_or("").to_owned();
    if token.is_empty() {
        return_value.set(Integer::new(scope, 0).into());
        return;
    }
    let (subscription, worker_realm, exists) = STATE.with(|cell| {
        let state = cell.borrow();
        match state
            .by_token
            .get(&token)
            .and_then(|owner| state.subscriptions.get(owner))
        {
            Some(subscription) => (
                Some(Subscription {
                    token: subscription.token.clone(),
                    endpoint: subscription.endpoint.clone(),
                    origin: subscription.origin.clone(),
                    private_key: subscription.private_key,
                    public_key: subscription.public_key.clone(),
                    auth_secret: subscription.auth_secret,
                    user_visible_only: subscription.user_visible_only,
                    app_server_key: subscription.app_server_key.clone(),
                    worker_realm: subscription.worker_realm,
                }),
                subscription.worker_realm,
                true,
            ),
            None => (None, 0, false),
        }
    });
    if !exists {
        return_value.set(Integer::new(scope, 404).into());
        return;
    }
    if !method.eq_ignore_ascii_case("POST") {
        return_value.set(Integer::new(scope, 405).into());
        return;
    }
    if ttl.trim().is_empty() {
        return_value.set(Integer::new(scope, 400).into());
        return;
    }
    let status = if body.is_empty() {
        let _ = dispatch_push(scope, worker_realm, None);
        201
    } else if !content_encoding.trim().eq_ignore_ascii_case("aes128gcm") {
        415
    } else {
        let subscription = subscription.expect("the token belongs to a subscription");
        match decrypt_push(&body, &subscription) {
            Some(data) => {
                let _ = dispatch_push(scope, worker_realm, Some(&data));
                201
            }
            None => 400,
        }
    };
    return_value.set(Integer::new(scope, status).into());
}
