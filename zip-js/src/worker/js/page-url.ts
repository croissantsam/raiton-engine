// URL, document-encoding and blob-source helpers of the page worker classes.
import { host as zipHost } from 'zip:host';
import { windowState } from '../../shared/window-state';

export function documentCharset(): string {
  if (typeof document !== 'undefined' && document !== null) {
    var charset = (document as unknown as { characterSet?: unknown }).characterSet;
    if (typeof charset === 'string') return charset.toLowerCase();
    var legacy = (document as unknown as { charset?: unknown }).charset;
    if (typeof legacy === 'string') return legacy.toLowerCase();
  }
  return 'utf-8';
}
var windows1252: Record<number, number> = {
  0x20ac: 0x80,
  0x201a: 0x82,
  0x0192: 0x83,
  0x201e: 0x84,
  0x2026: 0x85,
  0x2020: 0x86,
  0x2021: 0x87,
  0x02c6: 0x88,
  0x2030: 0x89,
  0x0160: 0x8a,
  0x2039: 0x8b,
  0x0152: 0x8c,
  0x017d: 0x8e,
  0x2018: 0x91,
  0x2019: 0x92,
  0x201c: 0x93,
  0x201d: 0x94,
  0x2022: 0x95,
  0x2013: 0x96,
  0x2014: 0x97,
  0x02dc: 0x98,
  0x2122: 0x99,
  0x0161: 0x9a,
  0x203a: 0x9b,
  0x0153: 0x9c,
  0x017e: 0x9e,
  0x0178: 0x9f,
};
export function legacyByte(code: number, charset: string): number | null {
  if (code <= 0x7f) return code;
  if (charset === 'windows-1252' || charset === 'cp1252') {
    if (windows1252[code] !== undefined) return windows1252[code]!;
    if (code >= 0xa0 && code <= 0xff) return code;
    return null;
  }
  if (charset === 'iso-8859-1' || charset === 'latin1' || charset === 'windows-1252') {
    return code <= 0xff ? code : null;
  }
  return null;
}
export function encodeForDocumentEncoding(href: string): string {
  var charset = documentCharset();
  if (charset === '' || charset === 'utf-8') return href;
  var mark = href.indexOf('?');
  if (mark < 0) return href;
  var hashAt = href.indexOf('#', mark);
  var query = hashAt < 0 ? href.slice(mark + 1) : href.slice(mark + 1, hashAt);
  var tail = hashAt < 0 ? '' : href.slice(hashAt);
  var decoded: string;
  try {
    decoded = decodeURIComponent(query);
  } catch (error) {
    return href;
  }
  var out = '';
  for (var index = 0; index < decoded.length; index += 1) {
    var code = decoded.charCodeAt(index);
    if (code <= 0x7f) {
      out += decoded.charAt(index);
      continue;
    }
    var byte = legacyByte(code, charset);
    if (byte === null) {
      out += encodeURIComponent(decoded.charAt(index));
    } else {
      out += '%' + (byte < 16 ? '0' : '') + byte.toString(16).toUpperCase();
    }
  }
  return href.slice(0, mark + 1) + out + tail;
}

export function pageUrl() {
  if (
    typeof document !== 'undefined' &&
    typeof document.baseURI === 'string' &&
    document.baseURI !== ''
  ) {
    return document.baseURI;
  }
  if (typeof document !== 'undefined' && typeof document.URL === 'string' && document.URL !== '') {
    return document.URL;
  }
  if (typeof location !== 'undefined' && typeof location.href === 'string') {
    return location.href;
  }
  return '';
}

export function pageOrigin(): string {
  if (windowState(globalThis)['opaqueOrigin'] === true) return 'null';
  var base = pageUrl();
  if (base.indexOf('data:') === 0) return 'null';
  if (typeof globalThis.URL === 'function') {
    try {
      return new globalThis.URL(base).origin || 'null';
    } catch (error) {
      return 'null';
    }
  }
  return 'null';
}

export function partitionSite(): string {
  try {
    if (
      typeof globalThis.top !== 'undefined' &&
      globalThis.top !== null &&
      globalThis.top !== globalThis
    ) {
      var topUrl = String(globalThis.top.location.href);
      if (topUrl !== '') return new globalThis.URL(topUrl).origin || 'null';
    }
  } catch (error) {
    return pageOrigin();
  }
  return pageOrigin();
}

export function crossOriginScript(href: string): boolean {
  if (href.indexOf('data:') === 0 || href.indexOf('blob:') === 0) return false;
  if (typeof globalThis.URL !== 'function') return false;
  var target: string;
  try {
    target = new globalThis.URL(href).origin || 'null';
  } catch (error) {
    return true;
  }
  var origin = pageOrigin();
  return origin === 'null' || origin !== target;
}

export function resolveUrl(input: unknown): string {
  var text = String(input);
  if (text.indexOf('blob:') === 0) return text;
  var base = pageUrl();
  if (typeof globalThis.URL === 'function') {
    try {
      return encodeForDocumentEncoding(new globalThis.URL(text, base).href);
    } catch (error) {
      throw new globalThis.DOMException('Invalid URL', 'SyntaxError');
    }
  }
  return text;
}

export function blobSource(href: string): string | null {
  if (href.indexOf('blob:') !== 0) return null;
  var blob =
    typeof zipHost.__zipObjectUrl === 'function' ? zipHost.__zipObjectUrl(href) : undefined;
  if (
    blob !== undefined &&
    blob !== null &&
    typeof globalThis.Blob === 'function' &&
    typeof (globalThis.Blob as unknown as { __bytes?: unknown }).__bytes === 'function'
  ) {
    try {
      var bytes = new Uint8Array(
        (globalThis.Blob as unknown as { __bytes: (value: unknown) => ArrayBufferLike }).__bytes(
          blob,
        ),
      );
      return new globalThis.TextDecoder('utf-8').decode(bytes);
    } catch (error) {
      return null;
    }
  }
  return null;
}
