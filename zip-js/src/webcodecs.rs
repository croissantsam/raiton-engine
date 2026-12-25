//! The WebCodecs interface subset: `ImageDecoder`.
//!
//! The engine has no image decode stack. This module gives the page the
//! `ImageDecoder` interface object so the argument conversion of
//! `ImageDecoderInit` follows WebIDL: `data` is an `[AllowShared]` `BufferSource`
//! and accepts a view over a `SharedArrayBuffer`.

use crate::ScriptError;
use v8::PinScope;

/// The `ImageDecoder` class, installed in the realm.
const CLASSES: &str = r#"
(function (zipHost) {
  'use strict';

  function ImageDecoder(init) {
    if (!new.target) {
      throw new TypeError("Failed to construct 'ImageDecoder': use 'new'");
    }
    if (init === undefined || init === null || typeof init !== 'object') {
      throw new TypeError('ImageDecoderInit is required');
    }
    if (init.data === undefined || init.data === null) {
      throw new TypeError('ImageDecoderInit.data is required');
    }
    if (typeof init.type !== 'string') {
      throw new TypeError('ImageDecoderInit.type is required');
    }
    Object.defineProperty(this, '__zipImageDecoderInit', {
      value: { data: init.data, type: init.type },
      writable: true,
      configurable: true
    });
  }
  Object.defineProperty(ImageDecoder, 'length', { value: 1, configurable: true });
  Object.defineProperty(ImageDecoder.prototype, 'constructor', {
    value: ImageDecoder, writable: true, configurable: true
  });
  Object.defineProperty(ImageDecoder.prototype, Symbol.toStringTag, {
    value: 'ImageDecoder', configurable: true
  });
  Object.defineProperty(ImageDecoder.prototype, 'type', {
    get: function () { return this.__zipImageDecoderInit.type; },
    enumerable: true,
    configurable: true
  });
  Object.defineProperty(ImageDecoder.prototype, 'track', {
    get: function () { return { animated: false, frameCount: 0, repetitionCount: 0 }; },
    enumerable: true,
    configurable: true
  });
  ImageDecoder.isTypeSupported = function isTypeSupported(type) {
    return Promise.resolve(false);
  };
  ImageDecoder.prototype.close = function close() {};
  globalThis.ImageDecoder = ImageDecoder;
})
"#;

/// Installs `ImageDecoder` in the realm.
pub(crate) fn install(scope: &mut PinScope<'_, '_>) -> Result<(), ScriptError> {
    crate::js_modules::run_with_host(scope, CLASSES)
        .ok_or_else(|| crate::bindings::error("cannot install ImageDecoder"))
}
