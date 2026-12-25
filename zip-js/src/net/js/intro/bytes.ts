import type { BodySource, StreamLike } from './types';
// ---------------------------------------------------------------- bytes --

// A header name or value is a byte string in the standard. A code point above
// 255 has no byte, so the conversion throws, as WebIDL says.
export function toByteString(value: unknown): string {
  var text = String(value);
  for (var index = 0; index < text.length; index++) {
    if (text.charCodeAt(index) > 0xff) {
      throw new TypeError('Value is not a byte string');
    }
  }
  return text;
}

// A body can come from another realm, as an iframe passes it to the page
// that calls `sendBeacon`. Brand checks that use `instanceof` fail across
// realms, so the helpers below accept the shared internal slot by its tag.
function isArrayBufferValue(value: unknown): boolean {
  return (
    value instanceof ArrayBuffer || Object.prototype.toString.call(value) === '[object ArrayBuffer]'
  );
}

function isBlobValue(value: unknown): boolean {
  if (value === null || value === undefined) return false;
  if (typeof Blob === 'function' && value instanceof Blob) return true;
  var tag = Object.prototype.toString.call(value);
  return tag === '[object Blob]' || tag === '[object File]';
}

function isFormDataValue(value: unknown): boolean {
  if (value === null || value === undefined) return false;
  if (typeof FormData === 'function' && value instanceof FormData) return true;
  return Object.prototype.toString.call(value) === '[object FormData]';
}

function isSearchParamsValue(value: unknown): boolean {
  if (value === null || value === undefined) return false;
  if (typeof URLSearchParams === 'function' && value instanceof URLSearchParams) return true;
  return Object.prototype.toString.call(value) === '[object URLSearchParams]';
}

// The content type a body implies, or null when it implies none. A Blob
// with no type and a buffer impose none.
export function bodyContentType(body: unknown): string | null {
  if (body === null || body === undefined) {
    return null;
  }
  if (typeof body === 'string') {
    return 'text/plain;charset=UTF-8';
  }
  if (isArrayBufferValue(body) || ArrayBuffer.isView(body)) {
    return null;
  }
  if (isSearchParamsValue(body)) {
    return 'application/x-www-form-urlencoded;charset=UTF-8';
  }
  if (isBlobValue(body)) {
    var blobType = (body as { type?: unknown }).type;
    return typeof blobType === 'string' && blobType !== '' ? blobType : null;
  }
  if (isFormDataValue(body)) {
    return 'multipart/form-data; boundary=' + FORM_BOUNDARY;
  }
  if (
    typeof globalThis.ReadableStream === 'function' &&
    body instanceof globalThis.ReadableStream
  ) {
    return null;
  }
  return 'text/plain;charset=UTF-8';
}

// The boundary of a FormData body that this page serializes, and the bytes
// of its multipart form. The same form goes into a request body and into a
// Response body, and `formData()` reads it back.
export var FORM_BOUNDARY = '----ZipFormBoundary7MA4YWxkTrZu0gW';

export function escapeMultipartName(text: unknown): string {
  return String(text).replace(/\r/g, '%0D').replace(/\n/g, '%0A').replace(/"/g, '%22');
}

export function unescapeMultipartName(text: unknown): string {
  return String(text).replace(/%22/g, '"').replace(/%0D/g, '\r').replace(/%0A/g, '\n');
}

export function serializeFormData(form: FormData): Uint8Array {
  var parts: Uint8Array[] = [];
  var iterator = form.entries();
  for (;;) {
    var step = iterator.next();
    if (step.done) {
      break;
    }
    var name = step.value[0];
    var value = step.value[1];
    parts.push(encodeUtf8('--' + FORM_BOUNDARY + '\r\n'));
    if (isBlobValue(value)) {
      var blobValue = value as unknown as { name?: unknown; type?: unknown };
      var filename =
        typeof blobValue.name === 'string' && blobValue.name !== '' ? blobValue.name : 'blob';
      var type =
        typeof blobValue.type === 'string' && blobValue.type !== ''
          ? blobValue.type
          : 'application/octet-stream';
      parts.push(
        encodeUtf8(
          'Content-Disposition: form-data; name="' +
            escapeMultipartName(name) +
            '"; filename="' +
            escapeMultipartName(filename) +
            '"\r\nContent-Type: ' +
            type +
            '\r\n\r\n',
        ),
      );
      if (typeof (Blob as unknown as { __bytes?: unknown }).__bytes === 'function') {
        parts.push(
          new Uint8Array(
            (Blob as unknown as { __bytes: (blob: unknown) => ArrayBufferLike }).__bytes(value),
          ),
        );
      }
      parts.push(encodeUtf8('\r\n'));
    } else {
      parts.push(
        encodeUtf8(
          'Content-Disposition: form-data; name="' + escapeMultipartName(name) + '"\r\n\r\n',
        ),
      );
      parts.push(encodeUtf8(String(value)));
      parts.push(encodeUtf8('\r\n'));
    }
  }
  parts.push(encodeUtf8('--' + FORM_BOUNDARY + '--\r\n'));
  var total = 0;
  for (var index = 0; index < parts.length; index++) {
    total += parts[index]!.length;
  }
  var out = new Uint8Array(total);
  var at = 0;
  for (index = 0; index < parts.length; index++) {
    out.set(parts[index]!, at);
    at += parts[index]!.length;
  }
  return out;
}

// The bytes of a body source, and the stream when the body is one. A
// `FormData` is serialized here so the host and `formData()` see the same
// bytes.
export function bodySource(body: unknown): BodySource {
  if (
    typeof globalThis.ReadableStream === 'function' &&
    body instanceof globalThis.ReadableStream
  ) {
    return { buffer: null, stream: body as unknown as StreamLike };
  }
  if (isFormDataValue(body)) {
    return { buffer: serializeFormData(body as FormData), stream: null };
  }
  return { buffer: toBodyBytes(body), stream: null };
}

// UTF-8 without TextEncoder: a lone surrogate becomes U+FFFD, as the
// standard encoder does.
export function encodeUtf8(text: string): Uint8Array {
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
      bytes.push(0xe0 | (code >> 12), 0x80 | ((code >> 6) & 0x3f), 0x80 | (code & 0x3f));
    } else {
      bytes.push(
        0xf0 | (code >> 18),
        0x80 | ((code >> 12) & 0x3f),
        0x80 | ((code >> 6) & 0x3f),
        0x80 | (code & 0x3f),
      );
    }
  }
  return new Uint8Array(bytes);
}

// UTF-8 without TextDecoder. A malformed sequence becomes U+FFFD. One
// leading byte order mark is not part of the text, as the UTF-8 decode
// algorithm of the Encoding standard says.
export function decodeUtf8(bytes: Uint8Array, keepBom: boolean): string {
  var text = '';
  var index = 0;
  if (
    !keepBom &&
    bytes.length >= 3 &&
    bytes[0]! === 0xef &&
    bytes[1]! === 0xbb &&
    bytes[2]! === 0xbf
  ) {
    index = 3;
  }
  while (index < bytes.length) {
    var byte = bytes[index]!;
    var code = 0xfffd;
    var width = 1;
    if (byte < 0x80) {
      code = byte;
    } else if (
      byte >= 0xc2 &&
      byte <= 0xdf &&
      index + 1 < bytes.length &&
      (bytes[index + 1]! & 0xc0) === 0x80
    ) {
      code = ((byte & 0x1f) << 6) | (bytes[index + 1]! & 0x3f);
      width = 2;
    } else if (
      byte >= 0xe0 &&
      byte <= 0xef &&
      index + 2 < bytes.length &&
      (bytes[index + 1]! & 0xc0) === 0x80 &&
      (bytes[index + 2]! & 0xc0) === 0x80
    ) {
      code = ((byte & 0x0f) << 12) | ((bytes[index + 1]! & 0x3f) << 6) | (bytes[index + 2]! & 0x3f);
      width = 3;
    } else if (
      byte >= 0xf0 &&
      byte <= 0xf4 &&
      index + 3 < bytes.length &&
      (bytes[index + 1]! & 0xc0) === 0x80 &&
      (bytes[index + 2]! & 0xc0) === 0x80 &&
      (bytes[index + 3]! & 0xc0) === 0x80
    ) {
      code =
        ((byte & 0x07) << 18) |
        ((bytes[index + 1]! & 0x3f) << 12) |
        ((bytes[index + 2]! & 0x3f) << 6) |
        (bytes[index + 3]! & 0x3f);
      width = 4;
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

// A body is bytes. A string is encoded as UTF-8, a buffer is copied.
export function toBodyBytes(body: unknown): Uint8Array | null {
  if (body === null || body === undefined) {
    return null;
  }
  // A BodyInit is a BufferSource without [AllowResizable]: a resizable
  // ArrayBuffer or a growable SharedArrayBuffer throws TypeError.
  if (isArrayBufferValue(body) || ArrayBuffer.isView(body)) {
    var buffer = isArrayBufferValue(body)
      ? (body as ArrayBuffer)
      : (body as ArrayBufferView).buffer;
    var sizes = buffer as unknown as { resizable?: boolean; growable?: boolean };
    if (sizes.resizable === true || sizes.growable === true) {
      throw new TypeError('The body source is a resizable buffer');
    }
  }
  if (typeof body === 'string') {
    return encodeUtf8(body);
  }
  if (isArrayBufferValue(body)) {
    return new Uint8Array((body as ArrayBuffer).slice(0));
  }
  if (ArrayBuffer.isView(body)) {
    return new Uint8Array(body.buffer.slice(body.byteOffset, body.byteOffset + body.byteLength));
  }
  if (isSearchParamsValue(body)) {
    return encodeUtf8(String(body));
  }
  // A Blob keeps its bytes in the realm, so they are read here without a
  // promise. A Blob of another realm shares its bytes through
  // `__zipSharedBytes`, so this realm's `Blob.__bytes` reads it too. Another
  // body with `arrayBuffer` is a stream of the page, which the host cannot
  // read: it stays empty.
  if (
    isBlobValue(body) &&
    typeof (Blob as unknown as { __bytes?: unknown }).__bytes === 'function'
  ) {
    return new Uint8Array(
      (Blob as unknown as { __bytes: (blob: unknown) => ArrayBufferLike }).__bytes(body),
    );
  }
  if (
    typeof body === 'object' &&
    typeof (body as { arrayBuffer?: unknown }).arrayBuffer === 'function'
  ) {
    return null;
  }
  if (
    typeof globalThis.ReadableStream === 'function' &&
    body instanceof globalThis.ReadableStream
  ) {
    return null;
  }
  return encodeUtf8(String(body));
}

// The bytes of one string, one byte per character: the host form.
export function toByteStringBody(bytes: Uint8Array): string {
  var text = '';
  for (var index = 0; index < bytes.length; index += 0x2000) {
    text += String.fromCharCode.apply(
      null,
      bytes.subarray(index, Math.min(index + 0x2000, bytes.length)) as unknown as number[],
    );
  }
  return text;
}

// The reverse: a string with one code point per byte.
export function fromByteStringBody(text: string): Uint8Array {
  var bytes = new Uint8Array(text.length);
  for (var index = 0; index < text.length; index++) {
    bytes[index] = text.charCodeAt(index) & 0xff;
  }
  return bytes;
}
