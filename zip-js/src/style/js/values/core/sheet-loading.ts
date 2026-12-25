import { host as zipHost } from 'zip:host';
import { windowState } from '../../../../shared/window-state';
import { LINK_SHEETS, LINK_STATE } from './state';
import { find } from './properties';
import { isStylesheetLink } from './stylesheets';
import { absolutizeCssUrls } from './computed-values';
import { computedItems } from './computed-items';
import { handler, method } from './declaration';

export function cssPageInfo(element: Element | Document | null | undefined): {
  doc: Document | null;
  page: string;
  policy: string;
  base: string;
} {
  var doc =
    element && element.ownerDocument
      ? element.ownerDocument
      : typeof document === 'undefined'
        ? null
        : document;
  var page = '';
  if (typeof zipHost.__zipPolicyPageUrl === 'function') {
    page = zipHost.__zipPolicyPageUrl(doc) as string;
  } else if (
    doc &&
    typeof doc.URL === 'string' &&
    doc.URL !== 'about:blank' &&
    doc.URL !== 'about:srcdoc'
  ) {
    page = doc.URL;
  }
  var policy = '';
  if (typeof zipHost.__zipReferrerPolicyOf === 'function') {
    policy = zipHost.__zipReferrerPolicyOf(doc) as string;
  } else if (
    doc &&
    typeof (doc as unknown as { __zipReferrerPolicy?: unknown }).__zipReferrerPolicy === 'string'
  ) {
    policy = (doc as unknown as { __zipReferrerPolicy?: string }).__zipReferrerPolicy!;
  }
  if (page === '' || page === 'about:blank' || page === 'about:srcdoc') {
    try {
      if (
        globalThis.parent &&
        globalThis.parent !== (globalThis as unknown) &&
        globalThis.parent.location &&
        typeof globalThis.parent.location.href === 'string' &&
        globalThis.parent.location.href !== 'about:blank' &&
        globalThis.parent.location.href !== 'about:srcdoc'
      ) {
        page = globalThis.parent.location.href;
      }
    } catch (error) {}
  }
  if (typeof policy !== 'string' || policy === '') {
    policy = 'strict-origin-when-cross-origin';
  }
  var base = doc && typeof doc.baseURI === 'string' && doc.baseURI !== '' ? doc.baseURI : page;
  return { doc: doc, page: page, policy: policy, base: base };
}

export type StyleDocument = Document;

export type StyleElement = Element & {
  __zipParserInserted?: boolean;
  __zipCSPInlineChecked?: string;
  __zipCSPBlockedStyle?: boolean;
  onload?: ((this: unknown, event: Event) => unknown) | null;
  onerror?: ((this: unknown, event: Event) => unknown) | null;
};

export type StyleProcessingInstruction = ProcessingInstruction;

export interface CssFetchResponse {
  ok?: boolean;
  url?: string;
  headers?: { get?: (name: string) => string | null };
  text?: () => Promise<unknown>;
  bytes?: () => Promise<unknown>;
}

export type CssFetcher = (url: string, init: unknown) => Promise<CssFetchResponse>;

export function cssResolve(value: unknown, base: unknown): string | null {
  var text = String(value).trim();
  if (text === '' || text.charAt(0) === '#' || /^(?:data|blob|about|javascript):/i.test(text)) {
    return null;
  }
  try {
    return new globalThis.URL(text, (base as string) || undefined).href;
  } catch (error) {
    return null;
  }
}

export function cssResponsePolicy(
  response: CssFetchResponse | null | undefined,
  fallback: string | null | undefined,
): string {
  try {
    if (response && response.headers && typeof response.headers.get === 'function') {
      var raw = response.headers.get('referrer-policy');
      if (
        typeof raw === 'string' &&
        raw !== '' &&
        typeof zipHost.__zipParseReferrerPolicy === 'function'
      ) {
        var parts = raw.split(',');
        var chosen: unknown = null;
        for (var index = 0; index < parts.length; index++) {
          var parsed = zipHost.__zipParseReferrerPolicy(parts[index]);
          if (parsed !== null && parsed !== undefined) chosen = parsed;
        }
        if (chosen !== null) return chosen as string;
      }
    }
  } catch (error) {}
  return fallback || '';
}

export function cssFetcher(): CssFetcher | null {
  if (typeof zipHost.__zipFetchCss === 'function') {
    return zipHost.__zipFetchCss as unknown as CssFetcher;
  }
  return typeof globalThis.fetch === 'function'
    ? (globalThis.fetch as unknown as CssFetcher)
    : null;
}

function cssOriginOf(value: string): string {
  try {
    var parsed = new globalThis.URL(value);
    return parsed.origin;
  } catch (error) {
    return '';
  }
}

function cssMimeAllowed(
  page: unknown,
  url: unknown,
  contentType: unknown,
  nosniff?: unknown,
): boolean {
  var essence = String(contentType === null || contentType === undefined ? '' : contentType)
    .split(';')[0]!
    .trim()
    .toLowerCase();
  // A `nosniff` stylesheet must be `text/css`, whatever its origin.
  if (
    String(nosniff === null || nosniff === undefined ? '' : nosniff)
      .trim()
      .toLowerCase() === 'nosniff'
  ) {
    return essence === 'text/css';
  }
  var pageOrigin = cssOriginOf(typeof page === 'string' ? page : '');
  var sheetOrigin = cssOriginOf(typeof url === 'string' ? url : '');
  if (pageOrigin === '' || sheetOrigin === '' || pageOrigin === sheetOrigin) return true;
  return essence === 'text/css';
}

export function loadCssResource(url: string, referrer: unknown, policy: unknown): Promise<unknown> {
  var fetcher = cssFetcher();
  if (fetcher === null) return Promise.resolve();
  var init = {
    method: 'GET',
    mode: 'no-cors',
    credentials: 'omit',
    referrer: (referrer as string) || '',
    referrerPolicy: (policy as string) || '',
  };
  try {
    return fetcher(url, init)
      .then(function (response) {
        if (response && typeof response.text === 'function') {
          return response.text().catch(function () {});
        }
        return undefined;
      })
      .catch(function () {});
  } catch (error) {
    return Promise.resolve();
  }
}

function cssHeaderCharset(contentType: unknown): string {
  var match = /;\s*charset\s*=\s*(?:"([^"]*)"|'([^']*)'|([^;\s]*))/i.exec(
    String(contentType === null || contentType === undefined ? '' : contentType),
  );
  if (match === null) return '';
  return match[1] !== undefined ? match[1] : match[2] !== undefined ? match[2] : match[3] || '';
}

function cssElementCharset(element: unknown, hint: unknown): string {
  if (typeof hint === 'string' && hint.trim() !== '') return hint.trim();
  if (
    element !== undefined &&
    element !== null &&
    typeof (element as { getAttribute?: unknown }).getAttribute === 'function'
  ) {
    var value = (element as { getAttribute: (name: string) => string | null }).getAttribute(
      'charset',
    );
    if (value !== null && value !== undefined) return String(value).trim();
  }
  return '';
}

function cssDocumentCharset(document_: unknown): string {
  if (document_ === null || document_ === undefined || typeof document_ !== 'object') {
    return '';
  }
  var charSet = (document_ as { characterSet?: unknown }).characterSet;
  if (typeof charSet === 'string' && charSet !== '') return charSet;
  var legacy = (document_ as { charset?: unknown }).charset;
  if (typeof legacy === 'string' && legacy !== '') return legacy;
  try {
    var meta = (document_ as Document).querySelector('meta[charset]');
    if (meta !== null && meta !== undefined) {
      var value = meta.getAttribute('charset');
      if (value !== null && value !== undefined && value !== '') return value;
    }
  } catch (error) {}
  return '';
}

function decodeCssSheetBytes(
  bytes: Uint8Array,
  contentType: unknown,
  charsetHint: unknown,
  element: unknown,
  documentHint: unknown,
): string {
  var document_ = documentHint;
  if (document_ === undefined || document_ === null) {
    document_ =
      element !== undefined && element !== null
        ? (element as { ownerDocument?: unknown }).ownerDocument
        : typeof document !== 'undefined'
          ? document
          : null;
  }
  var decoder = (
    zipHost as unknown as {
      __zipDecodeCssSheet?: (...args: unknown[]) => unknown;
    }
  ).__zipDecodeCssSheet;
  if (typeof decoder === 'function') {
    try {
      var decoded = decoder(
        bytes,
        cssHeaderCharset(contentType),
        cssElementCharset(element, charsetHint),
        cssDocumentCharset(document_),
      );
      if (typeof decoded === 'string') return decoded;
    } catch (error) {}
  }
  try {
    return new globalThis.TextDecoder('utf-8').decode(bytes as unknown as BufferSource);
  } catch (error) {
    return '';
  }
}

function latin1Bytes(text: string): Uint8Array {
  var bytes = new Uint8Array(text.length);
  for (var index = 0; index < text.length; index++) {
    bytes[index] = text.charCodeAt(index) & 0xff;
  }
  return bytes;
}

export function loadCssSheet(
  url: string,
  referrer: unknown,
  policy: unknown,
  element?: StyleElement | null,
  charsetHint?: unknown,
  documentHint?: Document | null,
): Promise<{ text: string; url: string; policy: string } | null> {
  var fetcher = cssFetcher();
  if (fetcher === null) return Promise.resolve(null);
  interface CssFetchInit {
    method: string;
    mode: string;
    credentials: string;
    referrer: string;
    referrerPolicy: string;
    __zipCSPElement?: unknown;
  }
  var init: CssFetchInit = {
    method: 'GET',
    mode: 'no-cors',
    credentials: 'omit',
    referrer: (referrer as string) || '',
    referrerPolicy: (policy as string) || '',
  };
  if (element !== undefined && element !== null) {
    init.__zipCSPElement = element;
    // A link with a `crossorigin` attribute asks through the CORS protocol.
    try {
      if (
        typeof (element as { getAttribute?: unknown }).getAttribute === 'function' &&
        (element as { getAttribute: (name: string) => string | null }).getAttribute(
          'crossorigin',
        ) !== null
      ) {
        init.mode = 'cors';
      }
    } catch (error) {}
  }
  var started = Date.now();
  try {
    return fetcher(url, init)
      .then(function (response) {
        if (!response || response.ok === false) return null;
        var sheetPolicy = cssResponsePolicy(response, policy as string | null | undefined);
        var finalUrl = typeof response.url === 'string' && response.url !== '' ? response.url : url;
        // A loaded sheet is one resource timing entry, named by the URL that
        // answered. A move that keeps the sheet reports nothing new.
        var reportTiming = windowState(globalThis)['reportResourceTiming'] as
          | ((name: string, initiatorType: string, duration: number) => void)
          | undefined;
        if (typeof reportTiming === 'function') {
          var duration = Date.now() - started;
          if (!(duration >= 0)) duration = 0;
          var initiator = element !== undefined && element !== null ? 'link' : 'css';
          try {
            reportTiming(finalUrl, initiator, duration);
          } catch (error) {}
        }
        var contentType =
          response.headers && typeof response.headers.get === 'function'
            ? response.headers.get('content-type')
            : null;
        var nosniff =
          response.headers && typeof response.headers.get === 'function'
            ? response.headers.get('x-content-type-options')
            : null;
        if (!cssMimeAllowed(referrer, finalUrl, contentType, nosniff)) return null;
        if (typeof response.bytes === 'function') {
          return response.bytes().then(function (raw) {
            var bytes =
              raw instanceof Uint8Array
                ? raw
                : raw instanceof ArrayBuffer
                  ? new Uint8Array(raw)
                  : new Uint8Array(0);
            return {
              text: decodeCssSheetBytes(bytes, contentType, charsetHint, element, documentHint),
              url: finalUrl,
              policy: sheetPolicy,
            };
          });
        }
        return response.text!().then(function (text) {
          return {
            text: text === null || text === undefined ? '' : String(text),
            url: finalUrl,
            policy: sheetPolicy,
          };
        });
      })
      .catch(function () {
        return null;
      });
  } catch (error) {
    return Promise.resolve(null);
  }
}

export function loadCssSheetSync(
  url: string,
  referrer: unknown,
  policy: unknown,
  element: unknown,
  charsetHint?: unknown,
  documentHint?: Document | null,
): { text: string; url: string; policy: string } | null {
  if (typeof zipHost.__zipFetchSync !== 'function') return null;
  var current = url;
  var started = Date.now();
  // A link with a `crossorigin` attribute asks through the CORS protocol.
  var cors = false;
  try {
    if (element && typeof (element as { getAttribute?: unknown }).getAttribute === 'function') {
      cors =
        (element as { getAttribute: (name: string) => string | null }).getAttribute(
          'crossorigin',
        ) !== null;
    }
  } catch (error) {}
  for (var hops = 0; hops < 20; hops++) {
    var answer = zipHost.__zipFetchSync(
      'GET',
      current,
      '',
      null,
      'manual',
      referrer || '',
      policy || '',
      '',
      'omit',
      cors ? 'cors' : 'no-cors',
      false,
      false,
      referrer || '',
      'style',
    );
    if (!answer) return null;
    var answerRow = answer as unknown[];
    var status = answerRow[1] as number;
    if (status >= 300 && status <= 399) {
      var location = '';
      var rows = String(answerRow[3] || '').split('\n');
      for (var row = 0; row < rows.length; row++) {
        var parts = rows[row]!.split('\u0000');
        if (parts.length >= 2 && parts[0]!.toLowerCase() === 'location') {
          location = parts[1]!;
          break;
        }
      }
      if (!location) return null;
      var next = cssResolve(location, current);
      if (next === null) return null;
      if (
        element !== undefined &&
        element !== null &&
        typeof zipHost.__zipCSPAllowStyle === 'function' &&
        zipHost.__zipCSPAllowStyle(element, next, null) === false
      ) {
        return null;
      }
      current = next;
      continue;
    }
    if (status < 200 || status >= 300) return null;
    var syncContentType = '';
    var syncHeaders = String(answerRow[3] || '').split('\n');
    for (var headerRow = 0; headerRow < syncHeaders.length; headerRow++) {
      var syncParts = syncHeaders[headerRow]!.split('\u0000');
      if (syncParts.length >= 2 && syncParts[0]!.toLowerCase() === 'content-type') {
        syncContentType = syncParts.slice(1).join('\u0000');
        break;
      }
    }
    var syncNosniff = '';
    for (var nosniffRow = 0; nosniffRow < syncHeaders.length; nosniffRow++) {
      var nosniffParts = syncHeaders[nosniffRow]!.split('\u0000');
      if (nosniffParts.length >= 2 && nosniffParts[0]!.toLowerCase() === 'x-content-type-options') {
        syncNosniff = nosniffParts.slice(1).join('\u0000');
        break;
      }
    }
    if (!cssMimeAllowed(referrer, current, syncContentType, syncNosniff)) return null;
    var syncTiming = windowState(globalThis)['reportResourceTiming'] as
      | ((name: string, initiatorType: string, duration: number) => void)
      | undefined;
    if (typeof syncTiming === 'function') {
      var syncDuration = Date.now() - started;
      if (!(syncDuration >= 0)) syncDuration = 0;
      var syncInitiator = element !== undefined && element !== null ? 'link' : 'css';
      try {
        syncTiming(current, syncInitiator, syncDuration);
      } catch (error) {}
    }
    return {
      text: decodeCssSheetBytes(
        latin1Bytes(String(answerRow[4] || '')),
        syncContentType,
        charsetHint,
        element,
        documentHint,
      ),
      url: current,
      policy: (policy as string) || '',
    };
  }
  return null;
}

export function triggerCssText(
  text: unknown,
  base: unknown,
  referrer: unknown,
  policy: unknown,
  depth: number,
): Promise<unknown> {
  if (typeof text !== 'string' || text === '') return Promise.resolve();
  var level = depth === undefined ? 0 : depth;
  if (level > 6) return Promise.resolve();
  var tasks: Promise<unknown>[] = [];
  var importPattern =
    /@import\s+(?:url\(\s*(?:'([^']*)'|"([^"]*)"|([^)\s]*))\s*\)|'([^']*)'|"([^"]*)")/gi;
  var match;
  while ((match = importPattern.exec(text)) !== null) {
    var raw = match[1] || match[2] || match[3] || match[4] || match[5] || '';
    var imported = cssResolve(raw, base);
    if (imported === null) continue;
    (function (importUrl) {
      tasks.push(
        loadCssSheet(importUrl, referrer, policy).then(function (sheet) {
          if (sheet === null) return undefined;
          return triggerCssText(sheet.text, sheet.url, sheet.url, sheet.policy, level + 1);
        }),
      );
    })(imported);
  }
  var rest = text.replace(/@import[^;]*(?:;|$)/gi, ' ');
  var fontFaces: string[] = [];
  var fontPattern = /@font-face\s*\{[^}]*\}/gi;
  var fontMatch;
  while ((fontMatch = fontPattern.exec(rest)) !== null) {
    fontFaces.push(fontMatch[0]);
  }
  var fontUrlPattern = /url\(\s*(?:"([^"]*)"|'([^']*)'|([^)]*))\s*\)/gi;
  for (var fontIndex = 0; fontIndex < fontFaces.length; fontIndex++) {
    var fontUrlMatch;
    while ((fontUrlMatch = fontUrlPattern.exec(fontFaces[fontIndex]!)) !== null) {
      var fontRaw =
        fontUrlMatch[1] !== undefined
          ? fontUrlMatch[1]
          : fontUrlMatch[2] !== undefined
            ? fontUrlMatch[2]
            : fontUrlMatch[3];
      var fontResolved = cssResolve(fontRaw, base);
      if (
        fontResolved !== null &&
        typeof zipHost.__zipCSPAllowFetch === 'function' &&
        globalThis.document
      ) {
        zipHost.__zipCSPAllowFetch(globalThis.document, 'font-src', fontResolved, {});
      }
    }
  }
  var urlPattern = /url\(\s*(?:"([^"]*)"|'([^']*)'|([^)]*))\s*\)/gi;
  while ((match = urlPattern.exec(rest)) !== null) {
    var rawUrl = match[1] !== undefined ? match[1] : match[2] !== undefined ? match[2] : match[3];
    var resolved = cssResolve(rawUrl, base);
    if (resolved !== null) {
      tasks.push(loadCssResource(resolved, referrer, policy));
    }
  }
  return Promise.all(tasks).then(function () {});
}

export function dispatchLinkEvent(link: StyleElement, type: string): void {
  try {
    var event = new Event(type);
    if (typeof link.dispatchEvent === 'function') {
      link.dispatchEvent(event);
    }
    var handler = type === 'load' ? link.onload : link.onerror;
    if (typeof handler === 'function') {
      var invokeHandler = windowState(globalThis)['invokeEventHandler'] as
        | ((handler: unknown, node: unknown, event: Event) => void)
        | undefined;
      if (typeof invokeHandler === 'function') {
        invokeHandler(handler, link, event);
      } else {
        handler.call(link, event);
      }
    }
  } catch (error) {}
}

export function dispatchLinkLoad(link: StyleElement): void {
  dispatchLinkEvent(link, 'load');
}

export function dispatchStyleEvent(element: StyleElement, type: string): void {
  try {
    var event = new Event(type);
    if (typeof element.dispatchEvent === 'function') {
      element.dispatchEvent(event);
    }
    var handler = type === 'load' ? element.onload : element.onerror;
    if (typeof handler === 'function') {
      var invokeHandler = windowState(globalThis)['invokeEventHandler'] as
        | ((handler: unknown, node: unknown, event: Event) => void)
        | undefined;
      if (typeof invokeHandler === 'function') {
        invokeHandler(handler, element, event);
      } else {
        handler.call(element, event);
      }
    }
  } catch (error) {}
}

export function decodeXmlEntities(text: unknown): string {
  return String(text).replace(
    /&(?:#x([0-9a-fA-F]+)|#([0-9]+)|(amp|lt|gt|quot|apos));/g,
    function (match: string, hex: string, dec: string, name: string): string {
      if (hex !== undefined) {
        try {
          return String.fromCodePoint(parseInt(hex, 16));
        } catch (error) {
          return match;
        }
      }
      if (dec !== undefined) {
        try {
          return String.fromCodePoint(parseInt(dec, 10));
        } catch (error) {
          return match;
        }
      }
      if (name === 'amp') return '&';
      if (name === 'lt') return '<';
      if (name === 'gt') return '>';
      if (name === 'quot') return '"';
      if (name === 'apos') return "'";
      return match;
    },
  );
}

export var BACKGROUND_CHECKS = typeof WeakMap === 'function' ? new WeakMap() : null;

export function checkBackgroundImageCSP(element: Element | null | undefined): void {
  if (
    element === null ||
    element === undefined ||
    element.nodeType !== 1 ||
    element.isConnected !== true ||
    typeof zipHost.__zipCSPAllowFetch !== 'function'
  ) {
    return;
  }
  var document_ = element.ownerDocument;
  if (document_ === null || document_ === undefined) return;
  var policies = (document_ as unknown as { __zipCSPPolicies?: unknown }).__zipCSPPolicies;
  if (!Array.isArray(policies) || policies.length === 0) return;
  var items = computedItems(element, '');
  var position = find(items, 'background-image');
  if (position === -1) return;
  var value = absolutizeCssUrls(items[position]!.value, element);
  var pattern = /url\(\s*(?:"([^"]*)"|'([^']*)'|([^)]*))\s*\)/gi;
  var urls = [];
  var match;
  while ((match = pattern.exec(value)) !== null) {
    var raw = match[1] !== undefined ? match[1] : match[2] !== undefined ? match[2] : match[3];
    var url = String(raw === undefined ? '' : raw).trim();
    if (url !== '' && url !== 'none') urls.push(url);
  }
  if (urls.length === 0) return;
  var key = urls.join('\n');
  if (BACKGROUND_CHECKS !== null) {
    var seen = BACKGROUND_CHECKS.get(element);
    if (seen === key) return;
    BACKGROUND_CHECKS.set(element, key);
  }
  for (var index = 0; index < urls.length; index++) {
    zipHost.__zipCSPAllowFetch(document_, 'img-src', urls[index], {
      effective: 'img-src',
      element: element,
      noPosition: true,
    });
  }
}

export function triggerStyleAttribute(
  element: Element | null | undefined,
  name: unknown,
  value: unknown,
): void {
  if (element === null || typeof element !== 'object' || element.nodeType !== 1) {
    return;
  }
  var key = String(name).toLowerCase();
  var text = value === null || value === undefined ? '' : String(value);
  if (
    element.localName === 'link' &&
    (key === 'rel' || key === 'type' || key === 'media' || key === 'title' || key === 'href')
  ) {
    if (key === 'media' || key === 'title' || key === 'type') {
      return;
    }
    if (element.isConnected !== true) {
      return;
    }
    if (LINK_STATE.has(element)) {
      LINK_STATE.delete(element);
      LINK_SHEETS.delete(element);
    }
    if (isStylesheetLink(element)) {
      zipHost.__zipProcessLink(element);
    }
    return;
  }
  if (key === 'class' || key === 'id') {
    try {
      checkBackgroundImageCSP(element);
    } catch (error) {}
    return;
  }
  if (key === 'style') {
    if (
      (zipHost as unknown as { __zipCSPBypassStyleAttribute: boolean | undefined })
        .__zipCSPBypassStyleAttribute !== true &&
      typeof zipHost.__zipCSPAllowStyle === 'function' &&
      zipHost.__zipCSPAllowStyle(element, null, text, 'style-attr') === false
    ) {
      (
        element as unknown as { __zipCSPBlockedStyleAttr?: string | null }
      ).__zipCSPBlockedStyleAttr = text;
      return;
    }
    (element as unknown as { __zipCSPBlockedStyleAttr?: string | null }).__zipCSPBlockedStyleAttr =
      null;
    zipHost.__zipTriggerInlineStyle(element, text);
    try {
      checkBackgroundImageCSP(element);
    } catch (error) {}
    try {
      if (typeof zipHost.__zipNotifyFrameVisibilityChange === 'function') {
        zipHost.__zipNotifyFrameVisibilityChange();
      }
    } catch (error) {}
    return;
  }
  var presentation = [
    'background',
    'fill',
    'stroke',
    'filter',
    'clip-path',
    'marker-start',
    'marker-mid',
    'marker-end',
    'mask',
    'mask-image',
  ];
  if (presentation.indexOf(key) === -1) return;
  if (key === 'background' && text.indexOf('url(') === -1) {
    text = 'url(' + text + ')';
  }
  zipHost.__zipTriggerInlineStyle(element, text);
}
