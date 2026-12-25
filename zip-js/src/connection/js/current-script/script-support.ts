import { host as zipHost } from 'zip:host';
import { windowState } from '../../../shared/window-state';
import { SVG } from './parse-state';
import { report } from './report';
import type { ConnDocument, ConnNode, ConnView } from './types';

// block, and a module waits for the module loader.
export var CLASSIC: Record<string, boolean> = {
  '': true,
  'text/javascript': true,
  'application/javascript': true,
  'application/ecmascript': true,
  'application/x-ecmascript': true,
  'application/x-javascript': true,
  'text/ecmascript': true,
  'text/javascript1.0': true,
  'text/javascript1.1': true,
  'text/javascript1.2': true,
  'text/javascript1.3': true,
  'text/javascript1.4': true,
  'text/javascript1.5': true,
  'text/jscript': true,
  'text/livescript': true,
  'text/x-ecmascript': true,
  'text/x-javascript': true,
};

// The text of a script element is the text of its own text children. A
// nested script element keeps its text for itself.

export function scriptText(node: ConnNode): string {
  var text = '';
  var children = node.childNodes;
  for (var index = 0; index < children.length; index++) {
    var child = children[index]!;
    if (child.nodeType === 3 || child.nodeType === 4) {
      text += child.data;
    }
  }
  return text;
}

// The legacy `language` values that a script with no `type` runs. The
// value is compared as written, without whitespace trimming.
export var LANGUAGE_JS: Record<string, boolean> = {
  '': true,
  javascript: true,
  ecmascript: true,
  'javascript1.0': true,
  'javascript1.1': true,
  'javascript1.2': true,
  'javascript1.3': true,
  'javascript1.4': true,
  'javascript1.5': true,
  jscript: true,
  livescript: true,
  'x-ecmascript': true,
  'x-javascript': true,
};

export function classicType(node: ConnNode): boolean {
  var type = node.getAttribute('type');
  if (type === null) {
    var language = node.getAttribute('language');
    if (language === null) {
      return true;
    }
    // An SVG script ignores `language`, as the browser suites expect.
    if (node.namespaceURI === 'http://www.w3.org/2000/svg') {
      return true;
    }
    return LANGUAGE_JS[String(language).toLowerCase()] === true;
  }
  var raw = String(type);
  if (raw === '') {
    return true;
  }
  // Strip ASCII whitespace around a MIME type. A value that is only
  // whitespace has no type and is not the empty string, so it blocks.
  var name = raw.replace(/^[\t\n\f\r ]+|[\t\n\f\r ]+$/g, '').toLowerCase();
  if (name === '') {
    return false;
  }
  return CLASSIC[name] === true;
}

export function moduleType(node: ConnNode): boolean {
  var type = node.getAttribute('type');
  if (type === null) {
    return false;
  }
  var raw = String(type);
  if (raw === '') {
    return false;
  }
  var name = raw.replace(/^[\t\n\f\r ]+|[\t\n\f\r ]+$/g, '').toLowerCase();
  return name === 'module';
}

export function javascriptMime(essence: string): boolean {
  return essence !== '' && CLASSIC[essence] === true;
}

// Reports whether the MIME type of a response blocks a classic script. An
// image, audio or video type and text/csv always block it. A type that is
// not JavaScript blocks a response with nosniff, while text/html and
// text/plain load without that field, as the HTML standard says. A response
// with nosniff and no usable MIME type blocks too.
export function blockedByMime(contentType: unknown, nosniff: unknown): boolean {
  var extracted =
    typeof zipHost.__zipExtractMimeType === 'function'
      ? (zipHost.__zipExtractMimeType(contentType) as string)
      : String(contentType || '');
  var essence = extracted.split(';')[0]!.trim().toLowerCase();
  if (nosniff === true && (essence === '' || !javascriptMime(essence))) {
    return true;
  }
  if (essence === '') {
    return false;
  }
  if (javascriptMime(essence)) {
    return false;
  }
  if (
    essence === 'text/csv' ||
    essence.indexOf('image/') === 0 ||
    essence.indexOf('audio/') === 0 ||
    essence.indexOf('video/') === 0
  ) {
    return true;
  }
  return nosniff === true;
}

// The first item of a comma-separated `X-Content-Type-Options` value is the
// only one that counts, as "determine nosniff" says.
export function determineNosniff(value: unknown): boolean {
  if (value === null || value === undefined) return false;
  var first = String(value)
    .split(',')[0]!
    .replace(/^[\t\n\r ]+|[\t\n\r ]+$/g, '');
  return first.toLowerCase() === 'nosniff';
}

export function scriptCharset(contentType: unknown): string | null | undefined {
  if (typeof zipHost.__zipMimeCharset === 'function') {
    return zipHost.__zipMimeCharset(contentType) as string | null;
  }
  var match = /;\s*charset\s*=\s*(?:"([^"]*)"|([^;\s]*))/i.exec(String(contentType || ''));
  return match === null ? null : match[1] !== undefined ? match[1] : match[2];
}

export function decodeWindows1252(bytes: ArrayLike<number>): string {
  var high: Record<number, string> = {
    0x80: '\u20ac',
    0x82: '\u201a',
    0x83: '\u0192',
    0x84: '\u201e',
    0x85: '\u2026',
    0x86: '\u2020',
    0x87: '\u2021',
    0x88: '\u02c6',
    0x89: '\u2030',
    0x8a: '\u0160',
    0x8b: '\u2039',
    0x8c: '\u0152',
    0x8e: '\u017d',
    0x91: '\u2018',
    0x92: '\u2019',
    0x93: '\u201c',
    0x94: '\u201d',
    0x95: '\u2022',
    0x96: '\u2013',
    0x97: '\u2014',
    0x98: '\u02dc',
    0x99: '\u2122',
    0x9a: '\u0161',
    0x9b: '\u203a',
    0x9c: '\u0153',
    0x9e: '\u017e',
    0x9f: '\u0178',
  };
  var text = '';
  for (var index = 0; index < bytes.length; index++) {
    var byte = bytes[index]!;
    text += high[byte] !== undefined ? high[byte]! : String.fromCharCode(byte);
  }
  return text;
}

export function decodeScriptBytes(
  bytes: ArrayLike<number>,
  contentType: unknown,
  elementCharset?: unknown,
): string {
  var label =
    typeof elementCharset === 'string' && elementCharset.trim() !== ''
      ? elementCharset.trim()
      : scriptCharset(contentType);
  if (label !== null && label !== '') {
    if (/^(windows-1252|cp1252|iso-8859-1|latin1|us-ascii|ascii)$/i.test(label as string)) {
      return decodeWindows1252(bytes);
    }
    try {
      return new globalThis.TextDecoder(label).decode(bytes as unknown as BufferSource);
    } catch (error) {}
  }
  return new globalThis.TextDecoder('utf-8').decode(bytes as unknown as BufferSource);
}

// Fires the `load` or `error` event of a script element. The event module
// leaves `onload` of an element to its driver, so this calls that handler
// itself, as the frame module does for a frame.
export function fireScriptErrorLater(node: ConnNode): void {
  setTimeout(function () {
    fireScriptEvent(node, 'error');
  }, 0);
}

export function fireScriptEvent(node: ConnNode, type: string): void {
  var document = (node.ownerDocument || globalThis.document) as ConnDocument;
  var view =
    document === null || document === undefined
      ? null
      : (document.defaultView as unknown as ConnView | null);
  if (typeof node.dispatchEvent !== 'function') {
    return;
  }
  var event = new Event(type);
  node.dispatchEvent(event);
  if (type === 'load') {
    var handler = node.onload;
    if (typeof handler === 'function') {
      try {
        var invokeHandler = windowState(globalThis)['invokeEventHandler'] as
          | ((handler: unknown, node: unknown, event: Event) => void)
          | undefined;
        if (typeof invokeHandler === 'function') {
          invokeHandler(handler, node, event);
        } else {
          (handler as (...args: unknown[]) => unknown).call(node, event);
        }
      } catch (error) {
        report(error, view);
      }
    }
  }
}
