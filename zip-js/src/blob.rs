//! `Blob`, `TextDecoder` and `TextEncoder`.
//!
//! The feature-module contract is in [`super`]. The classes live in JavaScript
//! because they need no DOM wrapper: a blob is bytes and a type, and the two
//! text classes are the UTF-8 bridges over those bytes.
//!
//! `Blob` is what `Response.blob()` of `net` reads, and what a test passes as a
//! request body. `TextDecoder` decodes the UTF-8 and Windows-1252 labels that a
//! page uses; any other label throws `RangeError`, as the Encoding standard
//! says. A malformed UTF-8 sequence becomes U+FFFD.

use crate::ScriptError;
use crate::bindings::error;
use v8::PinScope;

/// The blob and text classes of one realm.
const CLASSES: &str = r#"
(function (zipHost) {
  'use strict';

  if (zipHost.__zipBlobClasses === true) {
    return;
  }
  zipHost.__zipBlobClasses = true;

  var BYTES = new WeakMap();

  function encodeUtf8(text) {
    text = String(text);
    var bytes = [];
    for (var index = 0; index < text.length; index++) {
      var code = text.charCodeAt(index);
      if (code >= 0xd800 && code <= 0xdbff && index + 1 < text.length) {
        var low = text.charCodeAt(index + 1);
        if (low >= 0xdc00 && low <= 0xdfff) {
          code = 0x10000 + ((code - 0xd800) << 10) + (low - 0xdc00);
          index += 1;
        }
      }
      if (code >= 0xd800 && code <= 0xdfff) {
        code = 0xfffd;
      }
      if (code < 0x80) {
        bytes.push(code);
      } else if (code < 0x800) {
        bytes.push(0xc0 | (code >> 6), 0x80 | (code & 0x3f));
      } else if (code < 0x10000) {
        bytes.push(0xe0 | (code >> 12), 0x80 | ((code >> 6) & 0x3f),
                   0x80 | (code & 0x3f));
      } else {
        bytes.push(0xf0 | (code >> 18), 0x80 | ((code >> 12) & 0x3f),
                   0x80 | ((code >> 6) & 0x3f), 0x80 | (code & 0x3f));
      }
    }
    return new Uint8Array(bytes);
  }

  function decodeUtf8(bytes) {
    var text = '';
    var index = 0;
    while (index < bytes.length) {
      var byte = bytes[index];
      var code = 0xfffd;
      var width = 1;
      if (byte < 0x80) {
        code = byte;
      } else if (byte >= 0xc2 && byte <= 0xdf && index + 1 < bytes.length &&
                 (bytes[index + 1] & 0xc0) === 0x80) {
        code = ((byte & 0x1f) << 6) | (bytes[index + 1] & 0x3f);
        width = 2;
      } else if (byte >= 0xe0 && byte <= 0xef && index + 2 < bytes.length &&
                 (bytes[index + 1] & 0xc0) === 0x80 &&
                 (bytes[index + 2] & 0xc0) === 0x80) {
        code = ((byte & 0x0f) << 12) | ((bytes[index + 1] & 0x3f) << 6) |
               (bytes[index + 2] & 0x3f);
        width = 3;
      } else if (byte >= 0xf0 && byte <= 0xf4 && index + 3 < bytes.length &&
                 (bytes[index + 1] & 0xc0) === 0x80 &&
                 (bytes[index + 2] & 0xc0) === 0x80 &&
                 (bytes[index + 3] & 0xc0) === 0x80) {
        code = ((byte & 0x07) << 18) | ((bytes[index + 1] & 0x3f) << 12) |
               ((bytes[index + 2] & 0x3f) << 6) | (bytes[index + 3] & 0x3f);
        width = 4;
      }
      if (code > 0x10ffff) {
        code = 0xfffd;
      }
      if (code > 0xffff) {
        code -= 0x10000;
        text += String.fromCharCode(0xd800 + (code >> 10), 0xdc00 + (code & 0x3ff));
      } else {
        text += String.fromCharCode(code);
      }
      index += width;
    }
    return text;
  }

  // Windows-1252 maps the bytes that ISO-8859-1 leaves as C1 controls.
  var CP1252 = {
    0x80: 0x20ac, 0x82: 0x201a, 0x83: 0x0192, 0x84: 0x201e, 0x85: 0x2026,
    0x86: 0x2020, 0x87: 0x2021, 0x88: 0x02c6, 0x89: 0x2030, 0x8a: 0x0160,
    0x8b: 0x2039, 0x8c: 0x0152, 0x8e: 0x017d, 0x91: 0x2018, 0x92: 0x2019,
    0x93: 0x201c, 0x94: 0x201d, 0x95: 0x2022, 0x96: 0x2013, 0x97: 0x2014,
    0x98: 0x02dc, 0x99: 0x2122, 0x9a: 0x0161, 0x9b: 0x203a, 0x9c: 0x0153,
    0x9e: 0x017e, 0x9f: 0x0178
  };

  function decodeWindows1252(bytes) {
    var text = '';
    for (var index = 0; index < bytes.length; index++) {
      var byte = bytes[index];
      var code = CP1252[byte];
      text += String.fromCharCode(code === undefined ? byte : code);
    }
    return text;
  }

  function viewBytes(value) {
    if (value === null || value === undefined) {
      return new Uint8Array(0);
    }
    if (value instanceof ArrayBuffer) {
      if (value.byteLength === 0) return new Uint8Array(0);
      return new Uint8Array(value);
    }
    if (ArrayBuffer.isView(value)) {
      if (value.byteLength === 0) return new Uint8Array(0);
      return new Uint8Array(value.buffer, value.byteOffset, value.byteLength);
    }
    return encodeUtf8(String(value));
  }

  function partBytes(part) {
    if (typeof part === 'string') {
      return encodeUtf8(part);
    }
    if (part instanceof Blob) {
      return BYTES.get(part);
    }
    return viewBytes(part);
  }

  function blobBytes(blob) {
    var bytes = BYTES.get(blob);
    if (bytes === undefined && blob !== null && typeof blob === 'object') {
      var shared = blob.__zipSharedBytes;
      if (shared instanceof Uint8Array || ArrayBuffer.isView(shared)) {
        bytes = shared;
        BYTES.set(blob, bytes);
      }
    }
    if (bytes === undefined) {
      throw new TypeError('Illegal invocation');
    }
    return bytes;
  }

  function normalizeType(type) {
    var text = type === undefined || type === null ? '' : String(type);
    return /^[\u0020-\u007e]*$/.test(text) ? text.toLowerCase() : '';
  }

  function Blob(parts, options) {
    if (!new.target) {
      throw new TypeError("Failed to construct 'Blob': use 'new'");
    }
    options = options === undefined || options === null ? {} : options;
    var list = parts === undefined ? [] : parts;
    var chunks = [];
    var total = 0;
    for (var index = 0; index < list.length; index++) {
      var chunk = partBytes(list[index]);
      chunks.push(chunk);
      total += chunk.length;
    }
    var bytes = new Uint8Array(total);
    var offset = 0;
    for (index = 0; index < chunks.length; index++) {
      bytes.set(chunks[index], offset);
      offset += chunks[index].length;
    }
    BYTES.set(this, bytes);
    Object.defineProperty(this, '__zipSharedBytes', {
      value: bytes, writable: false, enumerable: false, configurable: true
    });
    this.__type = normalizeType(options.type);
  }

  Object.defineProperty(Blob.prototype, 'size', {
    get: function () { return blobBytes(this).length; }, configurable: true
  });
  Object.defineProperty(Blob.prototype, 'type', {
    get: function () {
      var type = this.__type;
      return typeof type === 'string' ? type : '';
    }, configurable: true
  });
  Blob.prototype.text = function text() {
    return Promise.resolve(decodeUtf8(blobBytes(this)));
  };
  Blob.prototype.arrayBuffer = function arrayBuffer() {
    var bytes = blobBytes(this);
    return Promise.resolve(bytes.buffer.slice(bytes.byteOffset,
                                              bytes.byteOffset + bytes.byteLength));
  };
  Blob.prototype.slice = function slice(start, end, type) {
    var bytes = blobBytes(this);
    var size = bytes.length;
    var from = start === undefined ? 0 : Number(start);
    if (from < 0) {
      from = Math.max(size + from, 0);
    }
    from = Math.min(from, size);
    var to = end === undefined ? size : Number(end);
    if (to < 0) {
      to = Math.max(size + to, 0);
    }
    to = Math.min(to, size);
    var copy = to > from ? bytes.slice(from, to) : new Uint8Array(0);
    var blob = new Blob([], { type: type });
    BYTES.set(blob, copy);
    blob.__type = normalizeType(type);
    return blob;
  };
  // The bytes of a Blob without a promise: the body of a request needs them
  // at once. It sits on the constructor, not on the prototype, so the
  // interface object stays as the IDL describes it.
  Object.defineProperty(Blob, '__bytes', {
    value: blobBytes, configurable: true
  });
  Object.defineProperty(Blob.prototype, Symbol.toStringTag, {
    value: 'Blob', configurable: true
  });

  function normalizeLabel(label) {
    var text = label === undefined ? 'utf-8' : String(label).trim().toLowerCase();
    if (text === '' || text === 'utf-8' || text === 'utf8' || text === 'unicode-1-1-utf-8') {
      return 'utf-8';
    }
    if (text === 'windows-1252' || text === 'iso-8859-1' || text === 'latin1' ||
        text === 'l1' || text === 'cp1252' || text === 'us-ascii' || text === 'ascii') {
      return 'windows-1252';
    }
    return null;
  }

  function TextDecoder(label, options) {
    if (!new.target) {
      throw new TypeError("Failed to construct 'TextDecoder': use 'new'");
    }
    var encoding = normalizeLabel(label);
    if (encoding === null) {
      throw new RangeError('The encoding label is not supported');
    }
    this.__encoding = encoding;
    options = options === undefined || options === null ? {} : options;
    this.__ignoreBom = options.ignoreBOM === true;
  }

  Object.defineProperty(TextDecoder.prototype, 'encoding', {
    get: function () { return this.__encoding; }, configurable: true
  });
  Object.defineProperty(TextDecoder.prototype, 'ignoreBOM', {
    get: function () { return this.__ignoreBom === true; }, configurable: true
  });
  TextDecoder.prototype.decode = function decode(input) {
    var bytes = viewBytes(input);
    var text = this.__encoding === 'windows-1252' ? decodeWindows1252(bytes) : decodeUtf8(bytes);
    // The UTF-8 BOM is dropped unless the caller asks to keep it.
    if (this.__encoding === 'utf-8' && this.__ignoreBom !== true &&
        text.length > 0 && text.charCodeAt(0) === 0xfeff) {
      text = text.slice(1);
    }
    return text;
  };
  Object.defineProperty(TextDecoder.prototype, Symbol.toStringTag, {
    value: 'TextDecoder', configurable: true
  });

  function TextEncoder() {
    if (!new.target) {
      throw new TypeError("Failed to construct 'TextEncoder': use 'new'");
    }
  }
  Object.defineProperty(TextEncoder.prototype, 'encoding', {
    get: function () { return 'utf-8'; }, configurable: true
  });
  TextEncoder.prototype.encode = function encode(input) {
    return encodeUtf8(input === undefined ? '' : String(input));
  };
  TextEncoder.prototype.encodeInto = function encodeInto(source, destination) {
    var buffer = destination !== null && destination !== undefined ? destination.buffer : undefined;
    if (buffer !== null && buffer !== undefined &&
        (buffer.growable === true || buffer.resizable === true)) {
      throw new TypeError('The destination view is backed by a growable SharedArrayBuffer');
    }
    var bytes = encodeUtf8(source === undefined ? '' : String(source));
    var room = Math.min(destination.length, bytes.length);
    for (var index = 0; index < room; index++) {
      destination[index] = bytes[index];
    }
    return { read: room, written: room };
  };

  globalThis.Blob = Blob;
  zipHost.__zipBlobPrototype = Blob.prototype;

  // A File is a Blob with a name and a modification time.
  function File(parts, name, options) {
    if (!new.target) {
      throw new TypeError("Failed to construct 'File': use 'new'");
    }
    if (arguments.length < 2) {
      throw new TypeError("Failed to construct 'File': 2 arguments required");
    }
    options = options === undefined || options === null ? {} : options;
    var file = Reflect.construct(Blob, [parts, options], new.target);
    file.__name = String(name);
    file.__lastModified = options.lastModified === undefined
      ? Date.now() : Number(options.lastModified);
    return file;
  }
  Object.setPrototypeOf(File.prototype, Blob.prototype);
  Object.defineProperty(File.prototype, 'name', {
    get: function () { return this.__name; }, configurable: true
  });
  Object.defineProperty(File.prototype, 'lastModified', {
    get: function () { return this.__lastModified; }, configurable: true
  });
  Object.defineProperty(File.prototype, Symbol.toStringTag, {
    value: 'File', configurable: true
  });
  globalThis.File = File;
  zipHost.__zipFilePrototype = File.prototype;

  globalThis.TextDecoder = TextDecoder;
  globalThis.TextEncoder = TextEncoder;
})
"#;

/// Installs the blob and text classes into the realm.
pub(crate) fn install(scope: &mut PinScope<'_, '_>) -> Result<(), ScriptError> {
    crate::js_modules::run_with_host(scope, CLASSES)
        .ok_or_else(|| error("cannot install the blob classes"))
}
