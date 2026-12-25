//! `btoa` and `atob`.
//!
//! The feature-module contract is in [`super`]. Both functions are pure
//! JavaScript: they work on one byte per code point, which is the form the rest
//! of this crate uses at the host boundary, so no host function is needed.
//!
//! A code unit above U+00FF throws `InvalidCharacterError`, because the string
//! cannot be a byte string. `atob` ignores the ASCII whitespace of the HTML
//! standard, rejects a character outside the base64 alphabet, and rejects a
//! length that leaves one character over. The two errors carry the name
//! `InvalidCharacterError`, which `assert_throws_dom` checks.

use crate::ScriptError;
use crate::bindings::error;
use v8::PinScope;

/// The two encoding functions of one realm.
const CLASSES: &str = r#"
(function (zipHost) {
  'use strict';

  if (zipHost.__zipEncodeFunctions === true) {
    return;
  }
  zipHost.__zipEncodeFunctions = true;

  var ALPHABET =
    'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  var LOOKUP = [];
  for (var index = 0; index < 128; index++) {
    LOOKUP[index] = -1;
  }
  for (var index = 0; index < ALPHABET.length; index++) {
    LOOKUP[ALPHABET.charCodeAt(index)] = index;
  }

  function invalid() {
    return new DOMException('The string contains invalid characters.',
                            'InvalidCharacterError');
  }

  globalThis.btoa = function btoa(input) {
    var text = String(input);
    var output = '';
    var index = 0;
    while (index < text.length) {
      var first = text.charCodeAt(index++);
      var second = index < text.length ? text.charCodeAt(index++) : -1;
      var third = index < text.length ? text.charCodeAt(index++) : -1;
      if (first > 0xff || second > 0xff || third > 0xff) {
        throw invalid();
      }
      var triple = (first << 16) |
                   ((second < 0 ? 0 : second) << 8) |
                   (third < 0 ? 0 : third);
      output += ALPHABET.charAt((triple >> 18) & 0x3f) +
                ALPHABET.charAt((triple >> 12) & 0x3f);
      output += second < 0 ? '=' : ALPHABET.charAt((triple >> 6) & 0x3f);
      output += third < 0 ? '=' : ALPHABET.charAt(triple & 0x3f);
    }
    return output;
  };

  globalThis.atob = function atob(input) {
    var text = String(input).replace(/[\t\n\f\r ]/g, '');
    if (text.length % 4 === 0) {
      if (text.slice(-2) === '==') {
        text = text.slice(0, -2);
      } else if (text.slice(-1) === '=') {
        text = text.slice(0, -1);
      }
    }
    if (text.length % 4 === 1) {
      throw invalid();
    }
    var output = '';
    var value = 0;
    var bits = 0;
    for (var index = 0; index < text.length; index++) {
      var code = text.charCodeAt(index);
      var digit = code < 128 ? LOOKUP[code] : -1;
      if (digit < 0) {
        throw invalid();
      }
      value = (value << 6) | digit;
      bits += 6;
      if (bits >= 8) {
        bits -= 8;
        output += String.fromCharCode((value >> bits) & 0xff);
      }
    }
    return output;
  };
})
"#;

/// Installs `btoa` and `atob` into the realm.
pub(crate) fn install(scope: &mut PinScope<'_, '_>) -> Result<(), ScriptError> {
    crate::js_modules::run_with_host(scope, CLASSES)
        .ok_or_else(|| error("cannot install the encoder"))
}
