import { host as zipHost } from 'zip:host';
import type { FetchAnswer, ImageSize } from './types';
import { BASE64, XLINK_NS, parseNumberText } from './api';

export var INTRINSIC_CACHE: Map<string, ImageSize | null> = new Map();

export function byteAt(text: string, index: number): number {
  return text.charCodeAt(index) & 255;
}
export function readU32(text: string, index: number): number {
  return (
    byteAt(text, index) * 0x1000000 +
    byteAt(text, index + 1) * 0x10000 +
    byteAt(text, index + 2) * 0x100 +
    byteAt(text, index + 3)
  );
}
export function decodeBase64(text: string): string {
  var clean = String(text).replace(/[^A-Za-z0-9+/=]/g, '');
  var out = '';
  for (var index = 0; index < clean.length; index += 4) {
    var c0 = BASE64.indexOf(clean.charAt(index));
    var c1 = BASE64.indexOf(clean.charAt(index + 1));
    var c2 = clean.charAt(index + 2) === '=' ? -1 : BASE64.indexOf(clean.charAt(index + 2));
    var c3 = clean.charAt(index + 3) === '=' ? -1 : BASE64.indexOf(clean.charAt(index + 3));
    if (c0 < 0 || c1 < 0) break;
    out += String.fromCharCode((c0 << 2) | (c1 >> 4));
    if (c2 >= 0) out += String.fromCharCode(((c1 & 15) << 4) | (c2 >> 2));
    if (c2 >= 0 && c3 >= 0) out += String.fromCharCode(((c2 & 3) << 6) | c3);
  }
  return out;
}
export function parsePng(text: string): ImageSize | null {
  if (text.length < 24) return null;
  if (
    byteAt(text, 0) !== 137 ||
    byteAt(text, 1) !== 80 ||
    byteAt(text, 2) !== 78 ||
    byteAt(text, 3) !== 71
  )
    return null;
  var width = readU32(text, 16);
  var height = readU32(text, 20);
  if (!(width > 0) || !(height > 0)) return null;
  return { width: width, height: height };
}
export function parseGif(text: string): ImageSize | null {
  if (text.length < 10) return null;
  if (byteAt(text, 0) !== 71 || byteAt(text, 1) !== 73 || byteAt(text, 2) !== 70) return null;
  var width = byteAt(text, 6) | (byteAt(text, 7) << 8);
  var height = byteAt(text, 8) | (byteAt(text, 9) << 8);
  if (!(width > 0) || !(height > 0)) return null;
  return { width: width, height: height };
}
export function parseSvg(text: string): ImageSize | null {
  var tag = /<svg\b([^>]*)>/i.exec(text);
  if (tag === null) return null;
  var attrs = tag[1]!;
  function attribute(name: string): string | null {
    var pattern = new RegExp('(^|\\s)' + name + '\\s*=\\s*["\']([^"\']*)["\']', 'i');
    var match = pattern.exec(attrs);
    return match === null ? null : match[2]!;
  }
  var width = parseNumberText(attribute('width'));
  var height = parseNumberText(attribute('height'));
  if (width !== null && height !== null && width > 0 && height > 0) {
    return { width: width, height: height };
  }
  var ratio = null;
  var viewBox: string | null = attribute('viewBox') || attribute('viewbox');
  if (viewBox !== null) {
    var parts = viewBox.replace(/^\s+|\s+$/g, '').split(/[\s,]+/);
    if (parts.length === 4) {
      var vw = Number(parts[2]),
        vh = Number(parts[3]);
      if (vw > 0 && vh > 0) ratio = vw / vh;
    }
  }
  var hasWidth = width !== null && width > 0;
  var hasHeight = height !== null && height > 0;
  if (hasWidth && hasHeight) return { width: width!, height: height! };
  if (hasWidth) {
    return { width: width!, height: ratio === null ? 150 : width! / ratio };
  }
  if (hasHeight) {
    return { width: ratio === null ? 300 : height! * ratio, height: height! };
  }
  if (ratio === null) return { width: 300, height: 150, noRatio: true };
  return { width: 300, height: 300 / ratio };
}
export function parseImageBytes(text: string): ImageSize | null {
  return parsePng(text) || parseGif(text) || parseSvg(text);
}
export function resolvedUrl(element: Element, href: string): string {
  try {
    var doc = element.ownerDocument || globalThis.document;
    var base = doc && typeof doc.baseURI === 'string' ? doc.baseURI : '';
    if (base === '' && globalThis.location && typeof globalThis.location.href === 'string') {
      base = globalThis.location.href;
    }
    if (typeof globalThis.URL === 'function' && base !== '') {
      return new globalThis.URL(href, base).href;
    }
  } catch (error) {}
  return href;
}
export function loadText(element: Element, href: string, url: string): string | null {
  if (/^data:/i.test(href)) {
    var comma = href.indexOf(',');
    if (comma < 0) return null;
    var meta = href.slice(5, comma);
    var data = href.slice(comma + 1);
    if (/;base64/i.test(meta)) {
      if (typeof globalThis.atob === 'function') {
        try {
          return globalThis.atob(data.replace(/\s+/g, ''));
        } catch (error) {}
      }
      return decodeBase64(data);
    }
    if (/image\/svg\+xml/i.test(meta) || !/image\//i.test(meta)) {
      try {
        return decodeURIComponent(data);
      } catch (error) {
        return data;
      }
    }
    return null;
  }
  if (typeof zipHost.__zipFetchSync !== 'function') return null;
  try {
    var doc = element.ownerDocument || globalThis.document;
    var referrer = doc && typeof doc.baseURI === 'string' ? doc.baseURI : '';
    var answer = (
      zipHost.__zipFetchSync as unknown as (...args: unknown[]) => FetchAnswer | null | undefined
    )('GET', url, '', null, 'follow', referrer, '', '', 'same-origin', 'cors', false);
    if (answer === null || answer === undefined) return null;
    var status = typeof answer[1] === 'number' ? answer[1] : 0;
    if (status !== 0 && (status < 200 || status >= 300)) return null;
    return typeof answer[4] === 'string' ? answer[4] : null;
  } catch (error) {
    return null;
  }
}

export function imageIntrinsic(element: Element): ImageSize | null {
  var href = element.getAttribute('href');
  if (href === null || href === undefined) {
    try {
      href = element.getAttributeNS(XLINK_NS, 'href');
    } catch (error) {
      href = null;
    }
  }
  if (href === null || href === undefined) {
    href = element.getAttribute('xlink:href');
  }
  if (href === null || href === undefined) return null;
  href = String(href).replace(/^\s+|\s+$/g, '');
  if (href === '') return null;
  var key = /^data:/i.test(href) ? href : resolvedUrl(element, href);
  if (INTRINSIC_CACHE.has(key)) return INTRINSIC_CACHE.get(key) ?? null;
  var bytes = loadText(element, href, key);
  var size = bytes === null ? null : parseImageBytes(bytes);
  if (INTRINSIC_CACHE.size >= 64) {
    var first = INTRINSIC_CACHE.keys().next();
    if (!first.done) INTRINSIC_CACHE.delete(first.value as string);
  }
  INTRINSIC_CACHE.set(key, size);
  return size;
}
