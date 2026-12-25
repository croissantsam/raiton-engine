// The `btoa` and `atob` functions.
import { host as zipHost } from 'zip:host';

(function () {
  'use strict';

  var host = zipHost as unknown as { __zipEncodeFunctions?: boolean };

  if (host.__zipEncodeFunctions === true) {
    return;
  }
  host.__zipEncodeFunctions = true;

  var ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  var LOOKUP: number[] = [];
  for (var index = 0; index < 128; index++) {
    LOOKUP[index] = -1;
  }
  for (var index = 0; index < ALPHABET.length; index++) {
    LOOKUP[ALPHABET.charCodeAt(index)] = index;
  }

  function invalid() {
    return new DOMException('The string contains invalid characters.', 'InvalidCharacterError');
  }

  (globalThis as unknown as { btoa: unknown }).btoa = function btoa(input: unknown) {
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
      var triple = (first << 16) | ((second < 0 ? 0 : second) << 8) | (third < 0 ? 0 : third);
      output += ALPHABET.charAt((triple >> 18) & 0x3f) + ALPHABET.charAt((triple >> 12) & 0x3f);
      output += second < 0 ? '=' : ALPHABET.charAt((triple >> 6) & 0x3f);
      output += third < 0 ? '=' : ALPHABET.charAt(triple & 0x3f);
    }
    return output;
  };

  (globalThis as unknown as { atob: unknown }).atob = function atob(input: unknown) {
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
      var digit = code < 128 ? (LOOKUP[code] ?? -1) : -1;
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
})();
