export function isUnserializableState(state: unknown) {
  if (state === null || typeof state !== 'object') return false;
  if (
    typeof (state as { nodeType?: unknown }).nodeType === 'number' &&
    typeof (state as { nodeName?: unknown }).nodeName === 'string'
  )
    return true;
  if (
    typeof (state as { window?: unknown }).window === 'object' &&
    typeof (state as { document?: unknown }).document === 'object'
  )
    return true;
  if (typeof WritableStream === 'function' && state instanceof WritableStream) return true;
  if (typeof SharedArrayBuffer === 'function' && state instanceof SharedArrayBuffer) return true;
  var tag = Object.prototype.toString.call(state);
  return (
    tag === '[object WritableStream]' ||
    tag === '[object ReadableStream]' ||
    tag === '[object SharedArrayBuffer]'
  );
}

export function copyState(state: unknown) {
  if (state === undefined) {
    return undefined;
  }
  if (typeof structuredClone === 'function') {
    try {
      return structuredClone(state);
    } catch (error) {}
  }
  try {
    return JSON.parse(JSON.stringify(state));
  } catch (error) {
    return state;
  }
}

export function address() {
  var document_ = globalThis.document;
  var url = document_ === null || document_ === undefined ? null : document_.URL;
  if (typeof url === 'string' && url !== '') {
    return url;
  }
  var location = globalThis.location;
  if (location && typeof location.href === 'string' && location.href !== '') {
    return location.href;
  }
  return 'about:blank';
}

export function stripHash(url: string) {
  var hash = url.indexOf('#');
  return hash < 0 ? url : url.slice(0, hash);
}

export function fragmentOf(url: string) {
  var hash = url.indexOf('#');
  return hash < 0 ? '' : url.slice(hash);
}

export function fragmentText(url: string) {
  var hash = url.indexOf('#');
  return hash < 0 ? '' : url.slice(hash + 1);
}

export function sameDocumentURL(left: unknown, right: unknown) {
  return stripHash(String(left)) === stripHash(String(right));
}

export function originOf(url: unknown) {
  try {
    return new URL(String(url)).origin;
  } catch (error) {
    return '';
  }
}

export function sameOrigin(left: unknown, right: unknown) {
  return originOf(left) === originOf(right);
}

// Resolves a URL and keeps a trailing empty fragment marker, as the URL
// parser of the engine drops it and navigating to an empty fragment must
// differ from the current URL without a fragment.
export function resolveTarget(value: unknown, base?: string) {
  var text = String(value);
  var url = null;
  try {
    url = new URL(text, base);
  } catch (error) {
    var fallback = null;
    try {
      if (
        globalThis.document &&
        typeof globalThis.document.baseURI === 'string' &&
        globalThis.document.baseURI !== '' &&
        globalThis.document.baseURI !== 'about:blank'
      ) {
        fallback = globalThis.document.baseURI;
      }
    } catch (inner) {}
    if (fallback === null) {
      try {
        if (
          globalThis.parent &&
          (globalThis.parent as unknown) !== globalThis &&
          globalThis.parent.location &&
          typeof globalThis.parent.location.href === 'string'
        ) {
          fallback = globalThis.parent.location.href;
        }
      } catch (inner) {}
    }
    if (fallback === null) return null;
    try {
      url = new URL(text, fallback);
    } catch (inner) {
      return null;
    }
  }
  var href = url.href;
  if (
    href.indexOf('#') < 0 &&
    text.length > 0 &&
    text.charAt(text.length - 1) === '#' &&
    text.indexOf('#') >= 0
  ) {
    href = href + '#';
  }
  return { url: url, href: href };
}

export function uuid() {
  var bytes: number[] = [];
  if (
    typeof crypto !== 'undefined' &&
    crypto !== null &&
    typeof crypto.getRandomValues === 'function'
  ) {
    try {
      var raw = new Uint8Array(16);
      crypto.getRandomValues(raw);
      for (var at = 0; at < 16; at++) bytes.push(raw[at]!);
    } catch (error) {
      bytes = [];
    }
  }
  while (bytes.length < 16) {
    bytes.push(Math.floor(Math.random() * 256));
  }
  bytes[6] = (bytes[6]! & 0x0f) | 0x40;
  bytes[8] = (bytes[8]! & 0x3f) | 0x80;
  var hex = '';
  for (var index = 0; index < 16; index++) {
    var part = bytes[index]!.toString(16);
    if (part.length < 2) part = '0' + part;
    hex += part;
    if (index === 3 || index === 5 || index === 7 || index === 9) hex += '-';
  }
  return hex;
}

export function trustEvent<T>(event: T): T {
  if (typeof windowState(globalThis)['trustEvent'] === 'function') {
    try {
      (windowState(globalThis)['trustEvent'] as (...args: unknown[]) => unknown)(event);
    } catch (error) {}
  }
  return event;
}

export function navigateErrorEvent(error: unknown, filename?: unknown) {
  var message =
    error !== null &&
    error !== undefined &&
    (error as { name?: unknown }).name !== undefined &&
    (error as { message?: unknown }).message !== undefined
      ? String((error as { name?: unknown }).name) +
        ': ' +
        String((error as { message?: unknown }).message)
      : String(error);
  return trustEvent(
    new ErrorEvent('navigateerror', {
      message: message,
      filename: typeof filename === 'string' && filename !== '' ? filename : address(),
      lineno: 1,
      colno: 1,
      error: error,
    }),
  );
}

export function hashTextOf(href: string) {
  var fragment = fragmentOf(href);
  return fragment === '#' ? '' : fragment;
}
import { windowState } from '../../../shared/window-state';
