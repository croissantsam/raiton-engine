import { host as zipHost } from 'zip:host';
import { windowState } from '../../../shared/window-state';
import { toByteString } from './bytes';
import type { HeaderState, MimeType } from './types';
// ---------------------------------------------------------------- names --

// An HTTP token: the name rule of the Fetch standard.
export var TOKEN = /^[!#$%&'*+\-.^_`|~0-9A-Za-z]+$/;

export function normalizeName(name: unknown): string {
  var text = toByteString(name);
  if (text === '' || !TOKEN.test(text)) {
    throw new TypeError("Invalid header name: '" + text + "'");
  }
  return text.toLowerCase();
}

// The value rule of the Fetch standard: trim HTTP whitespace, refuse a NUL,
// a CR or an LF that is not part of an obs-fold, then unfold.
export function normalizeValue(value: unknown): string {
  var text = toByteString(value).replace(/^[\t\n\r ]+|[\t\n\r ]+$/g, '');
  if (/[\0\r\n]/.test(text.replace(/\r\n[\t ]+/g, ''))) {
    throw new TypeError('Invalid header value');
  }
  return text.replace(/\r\n[\t ]+/g, ' ');
}

// --------------------------------------------------------------- guards --

// The header names a page cannot set on a request, from the Fetch standard.
export var FORBIDDEN_REQUEST: Record<string, boolean> = {
  'accept-charset': true,
  'accept-encoding': true,
  'access-control-request-headers': true,
  'access-control-request-method': true,
  connection: true,
  'content-length': true,
  cookie: true,
  cookie2: true,
  date: true,
  dnt: true,
  expect: true,
  host: true,
  'keep-alive': true,
  origin: true,
  referer: true,
  'set-cookie': true,
  te: true,
  trailer: true,
  'transfer-encoding': true,
  upgrade: true,
  via: true,
  // Compression dictionary names: forbidden for a request, allowed in a
  // response and in a list with no guard.
  'available-dictionary': true,
  'dictionary-id': true,
};

// The names that cannot be written on a response.
export var FORBIDDEN_RESPONSE: Record<string, boolean> = {
  'set-cookie': true,
  'set-cookie2': true,
};

// The three names whose value cannot carry an HTTP method of its own.
export var METHOD_OVERRIDE: Record<string, boolean> = {
  'x-http-method-override': true,
  'x-http-method': true,
  'x-method-override': true,
};

export var FORBIDDEN_METHODS: Record<string, boolean> = { CONNECT: true, TRACE: true, TRACK: true };

// The values of `RequestInit.redirect`.
export var REDIRECT_MODES: Record<string, boolean> = { follow: true, error: true, manual: true };

export var REQUEST_MODES: Record<string, boolean> = {
  cors: true,
  'no-cors': true,
  'same-origin': true,
  navigate: true,
};

export var REQUEST_PRIORITIES: Record<string, boolean> = { high: true, low: true, auto: true };

// The methods the standard normalizes to uppercase.
export var NORMALIZED_METHODS: Record<string, boolean> = {
  DELETE: true,
  GET: true,
  HEAD: true,
  OPTIONS: true,
  POST: true,
  PUT: true,
};

// The values of `RequestInit.cache` and `RequestInit.credentials`.
export var CACHE_MODES: Record<string, boolean> = {
  default: true,
  'no-store': true,
  reload: true,
  'no-cache': true,
  'force-cache': true,
  'only-if-cached': true,
};
export var CREDENTIALS_MODES: Record<string, boolean> = {
  omit: true,
  'same-origin': true,
  include: true,
};

// The values of `RequestInit.referrerPolicy`.
export var REFERRER_POLICIES: Record<string, boolean> = {
  'no-referrer': true,
  'no-referrer-when-downgrade': true,
  origin: true,
  'origin-when-cross-origin': true,
  'same-origin': true,
  'strict-origin': true,
  'strict-origin-when-cross-origin': true,
  'unsafe-url': true,
};

// The base URL of the document of this realm, as a page URL or a <base>
// element gives it.
export function documentBaseUrl() {
  if (typeof document !== 'undefined') {
    if (typeof document.baseURI === 'string' && document.baseURI !== '') {
      return document.baseURI;
    }
    if (typeof document.URL === 'string' && document.URL !== '') {
      return document.URL;
    }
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

// The URL of the document, whatever its referrer policy says. Origin checks
// and relative URLs use it; `Referer` uses `defaultReferrer`.
export function pageUrl() {
  if (
    typeof location !== 'undefined' &&
    typeof location.href === 'string' &&
    location.href !== '' &&
    location.href !== 'about:blank' &&
    location.href !== 'about:srcdoc'
  ) {
    return location.href;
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
  if (typeof document !== 'undefined') {
    if (typeof document.baseURI === 'string' && document.baseURI !== '') {
      return document.baseURI;
    }
    if (typeof document.URL === 'string' && document.URL !== '') {
      return document.URL;
    }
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

// The URL of the document that makes a request, which `Referer` carries.
// The transport turns it into the final value from the policy of the
// request. An opaque-origin document and an empty `about:blank` document
// have no URL to send, while a `srcdoc` document uses the address of the
// document that embeds it.
export function defaultReferrer() {
  var state = windowState(globalThis);
  if (state['opaqueOrigin'] === true) return '';
  var realm = state['realmDocumentUrl'];
  if (realm === 'about:blank') return '';
  var url = pageUrl();
  if (url === 'about:srcdoc') {
    if (
      typeof document !== 'undefined' &&
      typeof (document as unknown as { __zipReferrer?: unknown }).__zipReferrer === 'string'
    ) {
      return (document as unknown as { __zipReferrer: string }).__zipReferrer;
    }
    return '';
  }
  if (url === 'about:blank') {
    return '';
  }
  return url;
}

// Reads one parameter of a Content-Disposition value, quoted or not.
export function dispositionParam(disposition: string, key: string): string | null | undefined {
  var pattern = new RegExp(
    '(?:^|;)\\s*' + key + '\\s*=\\s*(?:"((?:[^"\\\\]|\\\\.)*)"|([^;\\s]*))',
    'i',
  );
  var match = pattern.exec(disposition);
  if (match === null) return null;
  if (match[1] !== undefined) {
    return match[1].replace(/\\(.)/g, '$1');
  }
  return match[2];
}

export function isForbidden(name: string): boolean {
  return (
    FORBIDDEN_REQUEST[name] === true || name.slice(0, 6) === 'proxy-' || name.slice(0, 4) === 'sec-'
  );
}

// A method-override value is refused when one of its comma-separated entries
// is a forbidden method. A longer token, or one inside quotes, is allowed.
export function carriesForbiddenMethod(value: string): boolean {
  var entries = value.split(',');
  for (var index = 0; index < entries.length; index++) {
    var entry = entries[index]!.replace(/^[\t\n\r ]+|[\t\n\r ]+$/g, '');
    if (FORBIDDEN_METHODS[entry.toUpperCase()] === true) {
      return true;
    }
  }
  return false;
}

// The MIME type of a value, lowercased, without its parameters. Spaces
// around the type and subtype are not part of a MIME type, so a value such
// as `multipart/ form-data` is not `multipart/form-data`.
export function mimeTypeOf(value: string): string {
  return value.split(';')[0]!.trim().toLowerCase();
}

export function isHttpWhitespace(character: string): boolean {
  return character === '\t' || character === '\n' || character === '\r' || character === ' ';
}

export function isHttpToken(character: string): boolean {
  return /[!#$%&'*+\-.^_`|~0-9A-Za-z]/.test(character);
}

export function isQuotedStringToken(character: string): boolean {
  var code = character.charCodeAt(0);
  return character === '\t' || (code >= 0x20 && code <= 0x7e) || (code >= 0x80 && code <= 0xff);
}

export function trimHttpWhitespace(text: string): string {
  return text.replace(/^[\t\n\r ]+|[\t\n\r ]+$/g, '');
}

// Splits a header value at commas outside a quoted string, as "getting,
// decoding, and splitting" does for `Content-Type`.
export function splitHeaderValues(value: string): string[] {
  var parts: string[] = [];
  var start = 0;
  var quoted = false;
  var escaped = false;
  for (var index = 0; index < value.length; index++) {
    var character = value[index]!;
    if (escaped) {
      escaped = false;
      continue;
    }
    if (quoted && character === '\\') {
      escaped = true;
      continue;
    }
    if (character === '"') {
      quoted = !quoted;
      continue;
    }
    if (character === ',' && !quoted) {
      parts.push(value.slice(start, index));
      start = index + 1;
    }
  }
  parts.push(value.slice(start));
  return parts;
}

// Parses one MIME type, as "parse a MIME type" does. Returns null for a
// value that is not a MIME type.
export function parseMimeType(input: unknown): MimeType | null {
  var text = trimHttpWhitespace(String(input));
  var position = 0;
  var start = position;
  while (position < text.length && text[position] !== '/') position++;
  if (position === start || position >= text.length) return null;
  var kind = text.slice(start, position);
  if (!kind.split('').every(isHttpToken)) return null;
  position += 1;
  start = position;
  while (position < text.length && text[position] !== ';') position++;
  var subtype = text.slice(start, position).replace(/[\t\n\r ]+$/g, '');
  if (subtype === '' || !subtype.split('').every(isHttpToken)) return null;
  var parameters: [string, string][] = [];
  while (position < text.length) {
    position += 1;
    while (position < text.length && isHttpWhitespace(text[position]!)) position++;
    start = position;
    while (position < text.length && text[position] !== ';' && text[position] !== '=') position++;
    var name = text.slice(start, position).toLowerCase();
    if (position >= text.length) break;
    if (text[position] === ';') continue;
    position += 1;
    var value = '';
    if (position < text.length && text[position] === '"') {
      position += 1;
      while (position < text.length) {
        var character = text[position]!;
        position += 1;
        if (character === '"') break;
        if (character === '\\') {
          if (position < text.length) {
            value += text[position]!;
            position += 1;
          } else {
            value += '\\';
            break;
          }
          continue;
        }
        value += character;
      }
      while (position < text.length && text[position] !== ';') position++;
    } else {
      start = position;
      while (position < text.length && text[position] !== ';') position++;
      value = text.slice(start, position).replace(/[\t\n\r ]+$/g, '');
      if (value === '') continue;
    }
    if (
      name !== '' &&
      name.split('').every(isHttpToken) &&
      value.split('').every(isQuotedStringToken) &&
      !parameters.some(function (entry) {
        return entry[0] === name;
      })
    ) {
      parameters.push([name, value]);
    }
  }
  return {
    essence: kind.toLowerCase() + '/' + subtype.toLowerCase(),
    parameters: parameters,
  };
}

export function mimeParameter(mime: MimeType, name: string): string | null {
  for (var index = 0; index < mime.parameters.length; index++) {
    if (mime.parameters[index]![0] === name) return mime.parameters[index]![1];
  }
  return null;
}

export function serializeMimeType(mime: MimeType): string {
  var text = mime.essence;
  for (var index = 0; index < mime.parameters.length; index++) {
    var name = mime.parameters[index]![0];
    var value = mime.parameters[index]![1];
    text += ';' + name + '=';
    if (value === '' || !value.split('').every(isHttpToken)) {
      text += '"' + value.replace(/["\\]/g, '\\$&') + '"';
    } else {
      text += value;
    }
  }
  return text;
}

// Extracts the MIME type of a `Content-Type` value, as the Fetch standard
// does: the last valid value wins, `*/*` is skipped, and a value without a
// charset inherits the charset of the value before it with the same essence.
export function extractMimeType(value: unknown): string {
  if (value === null || value === undefined) return '';
  var values = splitHeaderValues(String(value));
  var charset: string | null = null;
  var essence: string | null = null;
  var mime: MimeType | null = null;
  for (var index = 0; index < values.length; index++) {
    var candidate = parseMimeType(values[index]!);
    if (candidate === null || candidate.essence === '*/*') continue;
    mime = candidate;
    if (mime.essence !== essence) {
      charset = mimeParameter(mime, 'charset');
      essence = mime.essence;
    } else if (mimeParameter(mime, 'charset') === null && charset !== null) {
      mime.parameters.push(['charset', charset]);
    }
  }
  return mime === null ? '' : serializeMimeType(mime);
}

export function mimeTypeFromState(state: HeaderState): string {
  var values: string[] = [];
  for (var index = 0; index < state.list.length; index++) {
    if (state.list[index]![0] === 'content-type') {
      values.push(state.list[index]![1]);
    }
  }
  return values.length === 0 ? '' : extractMimeType(values.join(', '));
}

// Installs the MIME type globals the other script modules read.
export function installGuardGlobals(): void {
  zipHost.__zipExtractMimeType = extractMimeType;
  zipHost.__zipMimeCharset = function (value: unknown) {
    var mime = parseMimeType(extractMimeType(value));
    return mime === null ? null : mimeParameter(mime, 'charset');
  };
}

export var SAFELISTED_CONTENT_TYPES: Record<string, boolean> = {
  'application/x-www-form-urlencoded': true,
  'multipart/form-data': true,
  'text/plain': true,
};

// The bytes a CORS-safelisted value may not carry: C0 controls other than the
// tab, the double quote, the parentheses, and the delimiters of the list.
export var SAFELIST_FORBIDDEN: Record<number, boolean> = {
  0x22: true,
  0x28: true,
  0x29: true,
  0x3a: true,
  0x3c: true,
  0x3e: true,
  0x3f: true,
  0x40: true,
  0x5b: true,
  0x5c: true,
  0x5d: true,
  0x7b: true,
  0x7d: true,
  0x7f: true,
};

export function corsSafelistedValue(text: string): boolean {
  if (text.length > 128) {
    return false;
  }
  for (var index = 0; index < text.length; index++) {
    var code = text.charCodeAt(index);
    if ((code < 0x20 && code !== 0x09) || SAFELIST_FORBIDDEN[code] === true) {
      return false;
    }
  }
  return true;
}

// A no-CORS-safelisted request header: four names, a value at most 128 bytes
// of the allowed bytes, and for content-type a MIME essence a simple request
// may carry.
export function corsSafelisted(name: string, value: unknown): boolean {
  var text = toByteString(value);
  if (!corsSafelistedValue(text)) {
    return false;
  }
  if (name === 'content-type') {
    return SAFELISTED_CONTENT_TYPES[mimeTypeOf(text)] === true;
  }
  if (name === 'accept' || name === 'accept-language' || name === 'content-language') {
    return true;
  }
  return false;
}
