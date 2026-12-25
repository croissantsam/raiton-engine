import type { FormEntry } from './types';

var ENTRIES = new WeakMap<object, FormEntry[]>();

function entriesOf(object: object): FormEntry[] {
  var entries = ENTRIES.get(object);
  if (entries === undefined) {
    throw new TypeError('Illegal invocation');
  }
  return entries;
}

// A name and a string value are `USVString`s, so an unpaired surrogate
// becomes U+FFFD before the entry keeps it.
function usvString(value: unknown): string {
  // A DOM string keeps a lone surrogate as a private-use code point outside
  // plane 0; a USVString turns it into the replacement character.
  var text = String(value).replace(/[\u{f0000}-\u{f07ff}]/gu, '\ufffd');
  if (typeof text.toWellFormed === 'function') {
    return text.toWellFormed();
  }
  var out = '';
  for (var index = 0; index < text.length; index++) {
    var code = text.charCodeAt(index);
    if (code >= 0xd800 && code <= 0xdbff && index + 1 < text.length) {
      var low = text.charCodeAt(index + 1);
      if (low >= 0xdc00 && low <= 0xdfff) {
        out += text.charAt(index) + text.charAt(index + 1);
        index += 1;
        continue;
      }
    }
    out += code >= 0xd800 && code <= 0xdfff ? '\ufffd' : text.charAt(index);
  }
  return out;
}

// A blob becomes a File in an entry: a Blob is named `blob`, and a File with
// a filename the author gave is a copy of it.
function fileFrom(blob: Blob & { lastModified?: unknown }, name: string): File {
  var type = typeof blob.type === 'string' ? blob.type : '';
  var lastModified = typeof blob.lastModified === 'number' ? blob.lastModified : Date.now();
  return new File([blob], name, { type: type, lastModified: lastModified });
}

function entryValue(value: unknown, filename: unknown, fromForm: boolean): unknown {
  if (typeof Blob !== 'undefined' && value instanceof Blob) {
    if (filename === undefined) {
      if (typeof File !== 'undefined' && value instanceof File) {
        return value;
      }
      return fileFrom(value, 'blob');
    }
    if (fromForm === true) {
      throw new TypeError('Failed to execute: a form-built FormData takes no filename');
    }
    return fileFrom(value, usvString(filename));
  }
  if (filename !== undefined) {
    throw new TypeError('Failed to execute: a filename needs a Blob value');
  }
  return String(value);
}

function notFound(message: string): Error {
  if (typeof globalThis.DOMException === 'function') {
    return new globalThis.DOMException(message, 'NotFoundError');
  }
  return new TypeError(message);
}

function invalidState(message: string): Error {
  if (typeof globalThis.DOMException === 'function') {
    return new globalThis.DOMException(message, 'InvalidStateError');
  }
  return new TypeError(message);
}

// The forms whose `formdata` event is running, so a listener cannot build a
// second entry list for the same form while the first one is dispatched.
var FIRING_FORM = new WeakSet<object>();

// A `FormData` built from a form takes no filename in `append` or `set`.
var FORM_BUILT = new WeakSet<object>();

export {
  ENTRIES,
  entriesOf,
  usvString,
  fileFrom,
  entryValue,
  notFound,
  invalidState,
  FIRING_FORM,
  FORM_BUILT,
};
