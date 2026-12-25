//! The `crypto` global of a page realm.
//!
//! The host side holds the cryptographic primitives of `crypto.subtle` and
//! `crypto.getRandomValues`. The JS module `src/crypto.ts` owns the WebCrypto
//! shapes and calls these functions through the private host object. Bytes
//! cross the boundary as a byte string: one code point per byte, the same
//! convention as the network bridge.

use crate::ScriptError;
use aws_lc_rs::aead::{AES_128_GCM, Aad, LessSafeKey, Nonce, UnboundKey};
use aws_lc_rs::agreement::{self, UnparsedPublicKey};
use aws_lc_rs::encoding::{AsBigEndian, EcPrivateKeyBin};
use aws_lc_rs::hkdf::{self, HKDF_SHA256};
use aws_lc_rs::rand::{SecureRandom, SystemRandom};
use aws_lc_rs::signature::{ECDSA_P256_SHA256_FIXED_SIGNING, EcdsaKeyPair};
use v8::{Array, FunctionCallbackArguments, Local, PinScope, ReturnValue, Value};

/// Registers the `crypto` global for lazy loading.
///
/// A read of `crypto` runs [`install`] the first time.
pub(crate) fn install_lazy(scope: &mut PinScope<'_, '_>) -> Result<(), ScriptError> {
    crate::js_modules::register_lazy(scope, &["crypto"], install);
    Ok(())
}

/// Installs the `crypto` global in the current realm.
pub(crate) fn install(scope: &mut PinScope<'_, '_>) -> Result<(), ScriptError> {
    crate::js_modules::set_function(scope, "__zipCryptoRandom", crypto_random);
    crate::js_modules::set_function(scope, "__zipCryptoP256Generate", p256_generate);
    crate::js_modules::set_function(scope, "__zipCryptoP256Public", p256_public);
    crate::js_modules::set_function(scope, "__zipCryptoP256Derive", p256_derive);
    crate::js_modules::set_function(scope, "__zipCryptoP256Validate", p256_validate);
    crate::js_modules::set_function(scope, "__zipCryptoP256Sign", p256_sign);
    crate::js_modules::set_function(scope, "__zipCryptoHkdf", crypto_hkdf);
    crate::js_modules::set_function(scope, "__zipCryptoAesGcmDecrypt", aes_gcm_decrypt);
    crate::js_modules::set_function(scope, "__zipCryptoAesGcmEncrypt", aes_gcm_encrypt);
    crate::js_modules::run(scope, "src/crypto.js")
}

/// Converts bytes to the byte string that crosses the JS boundary.
pub(crate) fn byte_string(bytes: &[u8]) -> String {
    bytes.iter().map(|byte| char::from(*byte)).collect()
}

/// Reads the byte string a JS caller passed as the argument at `index`.
pub(crate) fn read_bytes(scope: &mut PinScope<'_, '_>, value: Local<'_, Value>) -> Vec<u8> {
    let text = value.to_rust_string_lossy(scope);
    let mut out = Vec::with_capacity(text.len());
    for character in text.chars() {
        let code = u32::from(character);
        out.push(if code <= 0xff { code as u8 } else { b'?' });
    }
    out
}

/// Runs `__zipCryptoRandom`: returns `length` random bytes.
fn crypto_random(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let length = arguments
        .get(0)
        .uint32_value(scope)
        .unwrap_or(0)
        .min(1024 * 1024) as usize;
    let mut bytes = vec![0u8; length];
    if SystemRandom::new().fill(&mut bytes).is_err() {
        return;
    }
    if let Some(text) = v8::String::new(scope, &byte_string(&bytes)) {
        return_value.set(text.into());
    }
}

/// Runs `__zipCryptoP256Generate`: returns `[private, public]` for a new P-256
/// ECDH key pair.
fn p256_generate(
    scope: &mut PinScope<'_, '_>,
    _arguments: FunctionCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let Ok(private) = agreement::PrivateKey::generate(&agreement::ECDH_P256) else {
        return;
    };
    let Ok(public) = private.compute_public_key() else {
        return;
    };
    let Ok(raw): Result<EcPrivateKeyBin<'static>, _> = private.as_be_bytes() else {
        return;
    };
    let private_bytes: &[u8] = raw.as_ref();
    let Some(private_text) = v8::String::new(scope, &byte_string(private_bytes)) else {
        return;
    };
    let Some(public_text) = v8::String::new(scope, &byte_string(public.as_ref())) else {
        return;
    };
    let array = Array::new(scope, 2);
    array.set_index(scope, 0, private_text.into());
    array.set_index(scope, 1, public_text.into());
    return_value.set(array.into());
}

/// Runs `__zipCryptoP256Public`: returns the uncompressed public key of a
/// P-256 private key, or `undefined` when the key is invalid.
fn p256_public(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let private_bytes = read_bytes(scope, arguments.get(0));
    let Ok(private) =
        agreement::PrivateKey::from_private_key(&agreement::ECDH_P256, &private_bytes)
    else {
        return;
    };
    let Ok(public) = private.compute_public_key() else {
        return;
    };
    if let Some(text) = v8::String::new(scope, &byte_string(public.as_ref())) {
        return_value.set(text.into());
    }
}

/// Runs `__zipCryptoP256Validate`: returns whether the bytes are a valid
/// uncompressed P-256 public point.
fn p256_validate(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let bytes = read_bytes(scope, arguments.get(0));
    let mut ok = false;
    if bytes.len() == 65 && bytes[0] == 0x04 {
        if let Ok(private) = agreement::PrivateKey::generate(&agreement::ECDH_P256) {
            let peer = UnparsedPublicKey::new(&agreement::ECDH_P256, bytes);
            ok = agreement::agree(&private, &peer, (), |_secret| Ok(())).is_ok();
        }
    }
    return_value.set(v8::Boolean::new(scope, ok).into());
}

/// Runs `__zipCryptoP256Derive`: returns the ECDH shared secret as a 32-byte
/// string, or `null` when the public key is not a valid point.
fn p256_derive(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let private_bytes = read_bytes(scope, arguments.get(0));
    let peer_bytes = read_bytes(scope, arguments.get(1));
    if peer_bytes.len() != 65 || peer_bytes[0] != 0x04 {
        return_value.set(v8::null(scope).into());
        return;
    }
    let Ok(private) =
        agreement::PrivateKey::from_private_key(&agreement::ECDH_P256, &private_bytes)
    else {
        return_value.set(v8::null(scope).into());
        return;
    };
    let peer = UnparsedPublicKey::new(&agreement::ECDH_P256, peer_bytes);
    let secret = agreement::agree(&private, &peer, (), |secret| {
        Ok::<Vec<u8>, ()>(secret.to_vec())
    })
    .ok();
    match secret {
        Some(bytes) => {
            if let Some(text) = v8::String::new(scope, &byte_string(&bytes)) {
                return_value.set(text.into());
            }
        }
        None => return_value.set(v8::null(scope).into()),
    }
}

/// Runs `__zipCryptoP256Sign`: returns the 64-byte `r || s` ECDSA-SHA256
/// signature of the message, or `null` when the key pair is invalid.
fn p256_sign(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let private_bytes = read_bytes(scope, arguments.get(0));
    let public_bytes = read_bytes(scope, arguments.get(1));
    let message = read_bytes(scope, arguments.get(2));
    let Ok(key_pair) = EcdsaKeyPair::from_private_key_and_public_key(
        &ECDSA_P256_SHA256_FIXED_SIGNING,
        &private_bytes,
        &public_bytes,
    ) else {
        return_value.set(v8::null(scope).into());
        return;
    };
    let Ok(signature) = key_pair.sign(&SystemRandom::new(), &message) else {
        return_value.set(v8::null(scope).into());
        return;
    };
    if let Some(text) = v8::String::new(scope, &byte_string(signature.as_ref())) {
        return_value.set(text.into());
    }
}

/// Runs `__zipCryptoHkdf`: derives `length` bytes with HKDF-SHA256.
fn crypto_hkdf(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let salt = read_bytes(scope, arguments.get(0));
    let ikm = read_bytes(scope, arguments.get(1));
    let info = read_bytes(scope, arguments.get(2));
    let length = arguments
        .get(3)
        .uint32_value(scope)
        .unwrap_or(0)
        .min(64 * 1024) as usize;
    struct HkdfLen(usize);
    impl hkdf::KeyType for HkdfLen {
        fn len(&self) -> usize {
            self.0
        }
    }
    let salt = hkdf::Salt::new(HKDF_SHA256, &salt);
    let prk = salt.extract(&ikm);
    let info_slices: [&[u8]; 1] = [&info];
    let Ok(okm) = prk.expand(&info_slices, HkdfLen(length)) else {
        return;
    };
    let mut out = vec![0u8; length];
    if okm.fill(&mut out).is_err() {
        return;
    }
    if let Some(text) = v8::String::new(scope, &byte_string(&out)) {
        return_value.set(text.into());
    }
}

/// Runs `__zipCryptoAesGcmEncrypt`: returns ciphertext with the 16-byte tag.
fn aes_gcm_encrypt(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let key_bytes = read_bytes(scope, arguments.get(0));
    let nonce_bytes = read_bytes(scope, arguments.get(1));
    let plaintext = read_bytes(scope, arguments.get(2));
    let Ok(unbound) = UnboundKey::new(&AES_128_GCM, &key_bytes) else {
        return;
    };
    let key = LessSafeKey::new(unbound);
    if nonce_bytes.len() != 12 {
        return;
    }
    let mut nonce = [0u8; 12];
    nonce.copy_from_slice(&nonce_bytes);
    let nonce = Nonce::assume_unique_for_key(nonce);
    let mut in_out = plaintext.clone();
    let Ok(tag) = key.seal_in_place_separate_tag(nonce, Aad::empty(), &mut in_out) else {
        return;
    };
    let mut out = in_out;
    out.extend_from_slice(tag.as_ref());
    if let Some(text) = v8::String::new(scope, &byte_string(&out)) {
        return_value.set(text.into());
    }
}

/// Runs `__zipCryptoAesGcmDecrypt`: returns the plaintext, or `null` when the
/// tag or lengths are invalid.
fn aes_gcm_decrypt(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let key_bytes = read_bytes(scope, arguments.get(0));
    let nonce_bytes = read_bytes(scope, arguments.get(1));
    let ciphertext = read_bytes(scope, arguments.get(2));
    let Ok(unbound) = UnboundKey::new(&AES_128_GCM, &key_bytes) else {
        return_value.set(v8::null(scope).into());
        return;
    };
    let key = LessSafeKey::new(unbound);
    if nonce_bytes.len() != 12 || ciphertext.len() < 16 {
        return_value.set(v8::null(scope).into());
        return;
    }
    let mut nonce = [0u8; 12];
    nonce.copy_from_slice(&nonce_bytes);
    let nonce = Nonce::assume_unique_for_key(nonce);
    let mut in_out = ciphertext;
    match key.open_in_place(nonce, Aad::empty(), &mut in_out) {
        Ok(plaintext) => {
            if let Some(text) = v8::String::new(scope, &byte_string(plaintext)) {
                return_value.set(text.into());
            }
        }
        Err(_) => return_value.set(v8::null(scope).into()),
    }
}
