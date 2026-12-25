import { host as zipHost } from 'zip:host';
import type { XhrMimeRecord, XhrState, ZipXhrDocument } from './types';
import { toUSVString, utf8Bytes } from './body';
import { windowState } from '../../../shared/window-state';

// The body of `send`, as the standard reads it: the bytes to write and the
// content type they imply. `null` bytes mean "no body".
export function bodyInit(
  body: unknown,
  method: string,
): { text: string | null; contentType: string | null } {
  if (body === undefined || body === null || method === 'GET' || method === 'HEAD') {
    return { text: null, contentType: null };
  }
  // A buffer or a view of one is its bytes, and carries no content type of
  // its own, so the author header is the only one the request has.
  if (
    typeof globalThis.ArrayBuffer === 'function' &&
    (body instanceof globalThis.ArrayBuffer || globalThis.ArrayBuffer.isView(body))
  ) {
    var view = globalThis.ArrayBuffer.isView(body)
      ? new Uint8Array(
          (body as ArrayBufferView).buffer,
          (body as ArrayBufferView).byteOffset,
          (body as ArrayBufferView).byteLength,
        )
      : new Uint8Array(body as ArrayBufferLike);
    var bytes = '';
    for (var index = 0; index < view.length; index += 1) {
      bytes += String.fromCharCode(view[index]!);
    }
    return { text: bytes, contentType: null };
  }
  if (
    typeof globalThis.URLSearchParams === 'function' &&
    body instanceof globalThis.URLSearchParams
  ) {
    return {
      text: String(body),
      contentType: 'application/x-www-form-urlencoded;charset=UTF-8',
    };
  }
  // A Document body is serialized to markup before it is encoded, so a lone
  // surrogate becomes U+FFFD instead of a broken UTF-8 sequence.
  if (
    typeof body === 'object' &&
    body !== null &&
    (body as { nodeType?: number }).nodeType === 9 &&
    (body as { documentElement?: { outerHTML?: string } | null }).documentElement !== null &&
    (body as { documentElement?: { outerHTML?: string } | null }).documentElement !== undefined &&
    typeof (body as { documentElement?: { outerHTML?: string } | null }).documentElement!
      .outerHTML === 'string'
  ) {
    var markup = (body as { documentElement?: { outerHTML?: string } | null }).documentElement!
      .outerHTML!;
    var htmlDocument =
      (body as { contentType?: unknown }).contentType === undefined ||
      (body as { contentType?: unknown }).contentType === null ||
      String((body as { contentType?: unknown }).contentType).toLowerCase() === 'text/html';
    return {
      text: utf8Bytes(toUSVString(markup)),
      contentType: htmlDocument ? 'text/html;charset=UTF-8' : 'application/xml;charset=UTF-8',
    };
  }
  // A FormData body is encoded as multipart with the boundary of the shared
  // serializer, so fetch and XHR send the same bytes.
  if (
    typeof globalThis.FormData === 'function' &&
    body instanceof globalThis.FormData &&
    typeof zipHost.__zipSerializeFormData === 'function'
  ) {
    return {
      text: zipHost.__zipSerializeFormData(body) as string,
      contentType:
        'multipart/form-data;boundary=' + (zipHost.__zipFormBoundary as unknown as string),
    };
  }
  // A Blob is its stored bytes. Its type is the content type it implies,
  // and a Blob with no type leaves the header out, as the standard says.
  if (typeof globalThis.Blob === 'function' && body instanceof globalThis.Blob) {
    var stored = (globalThis.Blob as unknown as { __bytes: (body: unknown) => Uint8Array }).__bytes(
      body,
    );
    var blobText = '';
    for (var offset = 0; offset < stored.length; offset += 1) {
      blobText += String.fromCharCode(stored[offset]!);
    }
    var blobType = (body as Blob).type;
    return {
      text: blobText,
      contentType: blobType === '' ? null : blobType,
    };
  }
  return {
    text: utf8Bytes(toUSVString(body)),
    contentType: 'text/plain;charset=UTF-8',
  };
}

// The URL of the document that owns this realm, sent as the referrer of a
// request so the transport knows the origin of the page.

export function pageUrl() {
  if (
    typeof document !== 'undefined' &&
    typeof document.URL === 'string' &&
    document.URL !== '' &&
    document.URL !== 'about:blank' &&
    document.URL !== 'about:srcdoc'
  ) {
    return document.URL;
  }
  var realm = windowState(globalThis)['realmDocumentUrl'];
  if (
    typeof realm === 'string' &&
    realm !== '' &&
    realm !== 'about:blank' &&
    realm !== 'about:srcdoc'
  ) {
    return realm;
  }
  if (
    typeof location !== 'undefined' &&
    typeof location.href === 'string' &&
    location.href !== ''
  ) {
    return location.href;
  }
  return '';
}

export function cspDocument(): ZipXhrDocument | null {
  if (typeof document !== 'undefined' && document !== null)
    return document as unknown as ZipXhrDocument;
  if (zipHost.__zipCSPWorkerDocument)
    return zipHost.__zipCSPWorkerDocument as unknown as ZipXhrDocument;
  return null;
}

export function cspAllowsConnect(url: string, original: unknown): boolean {
  var doc = cspDocument();
  if (typeof zipHost.__zipCSPAllowFetch !== 'function' || doc === null) {
    return true;
  }
  var target = url;
  try {
    target = new URL(url, doc.baseURI || doc.URL).href;
  } catch (ignored) {}
  var extra: { blockedURI?: string } = {};
  if (typeof original === 'string' && original !== '') extra.blockedURI = original;
  return zipHost.__zipCSPAllowFetch(doc, 'connect-src', target, extra) !== false;
}

export function referrerPolicy() {
  if (
    typeof document !== 'undefined' &&
    typeof (document as unknown as ZipXhrDocument).__zipReferrerPolicy === 'string' &&
    (document as unknown as ZipXhrDocument).__zipReferrerPolicy !== ''
  ) {
    return (document as unknown as ZipXhrDocument).__zipReferrerPolicy as string;
  }
  var policy = windowState(globalThis)['referrerPolicy'];
  if (typeof policy === 'string' && policy !== '') {
    return policy;
  }
  return 'strict-origin-when-cross-origin';
}

// The charset parameter of an author-set `Content-Type` becomes UTF-8 when
// the body is a `URLSearchParams`: the body is always UTF-8, and a browser
// reconciles the parameter. A value with no parameter stays as written.
export function withUtf8Charset(value: string): string {
  var match = /;\s*charset\s*=\s*[^;]*/i.exec(value);
  if (match === null) {
    return value;
  }
  return (
    value.slice(0, match.index) + ';charset=UTF-8' + value.slice(match.index + match[0].length)
  );
}

// The MIME type algorithms of the MIME Sniffing standard. The blob of a
// response carries the final MIME type, and `overrideMimeType` parses its
// argument, so both live here rather than in a second module.
export function isHttpWhitespace(character: string | undefined): boolean {
  return (
    character === '\u0020' ||
    character === '\u0009' ||
    character === '\u000a' ||
    character === '\u000d'
  );
}

export function isTokenCodePoint(character: string | undefined): boolean {
  if (character === undefined) return false;
  var code = character.charCodeAt(0);
  if (code < 0x21 || code > 0x7e) return false;
  return /[!#$%&'*+\-.^_`|~0-9A-Za-z]/.test(character);
}

export function isQuotedStringCodePoint(character: string | undefined): boolean {
  if (character === undefined) return false;
  var code = character.charCodeAt(0);
  return code === 0x09 || (code >= 0x20 && code <= 0x7e) || (code >= 0x80 && code <= 0xff);
}

export function allCodePoints(text: string, test: (character: string) => boolean): boolean {
  for (var index = 0; index < text.length; index += 1) {
    if (!test(text[index]!)) return false;
  }
  return text.length > 0;
}

// Collecting an HTTP quoted string: the opening quote, then a value that
// undoes the escapes of the quoted pair rule.
export function collectQuotedString(
  text: string,
  start: number,
): { value: string; position: number } {
  var quote = text[start]!;
  var position = start + 1;
  var value = '';
  while (position < text.length) {
    var character = text[position];
    if (character === quote) {
      return { value: value, position: position + 1 };
    }
    if (character === '\\') {
      position += 1;
      if (position >= text.length) {
        value += '\\';
        return { value: value, position: position };
      }
      var next = text[position];
      if (!isQuotedStringCodePoint(next)) {
        value += '\\';
        return { value: value, position: position };
      }
      value += next;
      position += 1;
      continue;
    }
    value += character;
    position += 1;
  }
  return { value: value, position: position };
}

// Parsing a MIME type gives a record or `null` for a failure.
export function parseMimeType(input: unknown): XhrMimeRecord | null {
  var text = String(input).replace(
    /^[\u0009\u000a\u000d\u0020]+|[\u0009\u000a\u000d\u0020]+$/g,
    '',
  );
  var position = 0;
  var type = '';
  while (position < text.length && text[position] !== '/') {
    type += text[position++]!;
  }
  if (!allCodePoints(type, isTokenCodePoint) || position >= text.length) {
    return null;
  }
  position += 1;
  var subtype = '';
  while (position < text.length && text[position] !== ';') {
    subtype += text[position++]!;
  }
  subtype = subtype.replace(/[\u0009\u000a\u000d\u0020]+$/, '');
  if (!allCodePoints(subtype, isTokenCodePoint)) {
    return null;
  }
  var record: XhrMimeRecord = {
    type: type.toLowerCase(),
    subtype: subtype.toLowerCase(),
    parameters: [],
  };
  var seen: string[] = [];
  while (position < text.length) {
    position += 1;
    while (position < text.length && isHttpWhitespace(text[position])) {
      position += 1;
    }
    var name = '';
    while (position < text.length && text[position] !== ';' && text[position] !== '=') {
      name += text[position++]!;
    }
    name = name.toLowerCase();
    if (position < text.length) {
      if (text[position] === ';') continue;
      position += 1;
    }
    if (position >= text.length) break;
    var value: string | null = null;
    if (text[position] === '"') {
      var collected = collectQuotedString(text, position);
      value = collected.value;
      position = collected.position;
      while (position < text.length && text[position] !== ';') {
        position += 1;
      }
    } else {
      value = '';
      while (position < text.length && text[position] !== ';') {
        value += text[position++]!;
      }
      value = value.replace(/[\u0009\u000a\u000d\u0020]+$/, '');
      if (value === '') continue;
    }
    // A quoted value may be empty; a value with a code point outside the
    // quoted-string set drops the whole parameter. An empty unquoted value has
    // already been skipped above.
    if (
      name === '' ||
      !allCodePoints(name, isTokenCodePoint) ||
      (value !== '' && !allCodePoints(value, isQuotedStringCodePoint)) ||
      seen.indexOf('\u0000' + name) !== -1
    ) {
      continue;
    }
    seen.push('\u0000' + name);
    record.parameters.push([name, value]);
  }
  return record;
}

// Serializing quotes a value that is empty or holds a code point outside the
// HTTP token set, and escapes a quote or a reverse solidus.
export function serializeMimeType(record: XhrMimeRecord): string {
  var text = record.type + '/' + record.subtype;
  for (var index = 0; index < record.parameters.length; index += 1) {
    var name = record.parameters[index]![0];
    var value = record.parameters[index]![1];
    text += ';' + name + '=';
    if (value === '' || !allCodePoints(value, isTokenCodePoint)) {
      value = value.replace(/["\\]/g, function (character) {
        return '\\' + character;
      });
      value = '"' + value + '"';
    }
    text += value;
  }
  return text;
}

// The last `Content-Type` of the response, or `text/xml` when it has none or
// an unparsable one, as the XHR standard does.
export function responseMimeType(state: XhrState): XhrMimeRecord {
  var raw = null;
  for (var index = 0; index < state.headers.length; index += 1) {
    if (state.headers[index]![0].toLowerCase() === 'content-type') {
      raw = state.headers[index]![1];
    }
  }
  if (raw === null) {
    return { type: 'text', subtype: 'xml', parameters: [] };
  }
  var parsed = parseMimeType(raw);
  return parsed === null ? { type: 'text', subtype: 'xml', parameters: [] } : parsed;
}

// The override wins over the header, and the header wins over `text/xml`.
export function finalMimeType(state: XhrState): XhrMimeRecord {
  return state.override === null ? responseMimeType(state) : state.override;
}

// The charset parameter of a MIME type, or null when it has none.
export function charsetOf(record: XhrMimeRecord): string | null {
  for (var index = 0; index < record.parameters.length; index += 1) {
    if (record.parameters[index]![0] === 'charset') {
      return String(record.parameters[index]![1]).trim();
    }
  }
  return null;
}

// The override charset wins, then the response charset, then UTF-8. An
// override without a charset keeps the charset of the response.
export function finalCharset(state: XhrState): string {
  var override = state.override === null ? null : charsetOf(state.override);
  if (override !== null) {
    return override;
  }
  var response = charsetOf(responseMimeType(state));
  return response === null ? 'utf-8' : response;
}

// UTF-16, which `TextDecoder` of the realm does not read: a byte order mark
