import { host as zipHost } from 'zip:host';
import type { BaseElementLike, DocumentHostLike } from './types';

export var XHTML_NAMESPACE = 'http://www.w3.org/1999/xhtml';

var CLONED_BASE_URL = new WeakMap<object, string>();

export function setClonedBaseURL(document: object, base: string): void {
  CLONED_BASE_URL.set(document, base);
}

export function documentHref(document: DocumentHostLike): string | null {
  if (typeof document.getElementsByTagName !== 'function') {
    return null;
  }
  var bases = document.getElementsByTagName('base');
  for (var index = 0; index < bases.length; index++) {
    var element = bases[index]!;
    if (element.namespaceURI !== XHTML_NAMESPACE) {
      continue;
    }
    var href = element.getAttribute('href');
    if (href !== null) {
      return href;
    }
  }
  return null;
}

export function resolveHref(href: string, base: string): string | null {
  if (typeof URL !== 'function') {
    return null;
  }
  try {
    return new URL(href, base).href;
  } catch (error) {
    return null;
  }
}

export function documentBaseURL(document: DocumentHostLike): string {
  var fallbackNote = document.__zipFallbackBaseURL;
  var fallback = (typeof fallbackNote === 'string' ? fallbackNote : document.URL) as string;
  var inherited: unknown = document.__zipBaseURL;
  var baseFallback = typeof inherited === 'string' ? inherited : fallback;
  var snapshot: unknown = CLONED_BASE_URL.get(document as object);
  var result = typeof snapshot === 'string' ? snapshot : baseFallback;
  if (typeof document.getElementsByTagName === 'function') {
    var bases = document.getElementsByTagName('base');
    for (var index = 0; index < bases.length; index++) {
      var element = bases[index]!;
      if (element.namespaceURI !== XHTML_NAMESPACE) continue;
      var href = element.getAttribute('href');
      if (href === null || href === undefined) continue;
      var resolved = resolveHref(href, baseFallback);
      if (resolved === null || /^(data|javascript):/i.test(resolved)) {
        result = baseFallback;
        break;
      }
      var blockedKey = String(href);
      if (element.__zipCSPBlockedBase === blockedKey) continue;
      if (
        typeof zipHost.__zipCSPAllowFetch === 'function' &&
        typeof zipHost.__zipCSPHasPolicies === 'function' &&
        (zipHost.__zipCSPHasPolicies(document) as boolean) === true &&
        zipHost.__zipCSPAllowFetch(document, 'base-uri', resolved, {
          element: element,
          blockedURI: resolved,
        }) === false
      ) {
        try {
          element.__zipCSPBlockedBase = blockedKey;
        } catch (error) {}
        continue;
      }
      result = resolved;
      break;
    }
  }
  return result;
}
