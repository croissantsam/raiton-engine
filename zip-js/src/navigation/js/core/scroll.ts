import { windowState } from '../../../shared/window-state';
import { host as zipHost } from 'zip:host';
import { S } from './state';
import { address, fragmentText, hashTextOf, resolveTarget } from './url';
import type { ScrollAnchor } from './types';

// Scroll state of the document. The bindings have no layout, so the offset
// of a fragment target comes from the heights of the siblings before it.

export function overflowAnchorNone() {
  try {
    var document_ = globalThis.document;
    if (
      document_ === null ||
      document_ === undefined ||
      typeof document_.querySelectorAll !== 'function'
    ) {
      return false;
    }
    var styles = document_.querySelectorAll('style');
    for (var index = 0; index < styles.length; index++) {
      var text = String(styles[index]!.textContent || '');
      if (/overflow-anchor\s*:\s*none/i.test(text)) {
        return true;
      }
    }
  } catch (error) {}
  return false;
}

export function heightPx(element: Element) {
  try {
    var style = typeof element.getAttribute === 'function' ? element.getAttribute('style') : null;
    if (typeof style !== 'string') return 0;
    var match = /(?:^|;)\s*height\s*:\s*([0-9.]+)(px|vh|vw|%)?/i.exec(style);
    if (match === null) return 0;
    var number = parseFloat(match[1]!);
    var unit = match[2] || 'px';
    var vh = typeof globalThis.innerHeight === 'number' ? globalThis.innerHeight : 768;
    var vw = typeof globalThis.innerWidth === 'number' ? globalThis.innerWidth : 1024;
    if (unit === 'vh') return (number * vh) / 100;
    if (unit === 'vw') return (number * vw) / 100;
    return number;
  } catch (error) {
    return 0;
  }
}

export function offsetTop(element: Element) {
  var total = 0;
  var node: Element | null = element;
  while (node !== null && node !== undefined && node.nodeType === 1) {
    var name = String(node.localName || '').toLowerCase();
    if (name === 'body' || name === 'html') break;
    for (
      var sibling = node.previousElementSibling;
      sibling !== null && sibling !== undefined;
      sibling = sibling.previousElementSibling
    ) {
      total += heightPx(sibling);
    }
    node = node.parentElement;
  }
  return total;
}

export function currentScrollY() {
  if (
    S.scrollAnchor !== null &&
    S.scrollAnchor.element !== null &&
    S.scrollAnchor.element !== undefined &&
    S.scrollAnchor.element.isConnected !== false &&
    !overflowAnchorNone()
  ) {
    return Math.max(0, offsetTop(S.scrollAnchor.element) + S.scrollAnchor!.delta);
  }
  return Math.max(0, S.scrollY);
}

export function setScrollY(value: unknown, anchor: ScrollAnchor | null) {
  S.scrollY = Number(value) || 0;
  S.scrollAnchor = anchor || null;
}

export function scrollToFragment(fragment: string) {
  var decoded = fragment;
  try {
    decoded = decodeURIComponent(fragment);
  } catch (error) {}
  var element = null;
  if (
    decoded !== '' &&
    globalThis.document &&
    typeof globalThis.document.getElementById === 'function'
  ) {
    try {
      element = globalThis.document.getElementById(decoded);
    } catch (error) {}
  }
  if (element !== null && element !== undefined) {
    setScrollY(offsetTop(element), { element: element, delta: 0 });
  } else {
    setScrollY(0, null);
  }
  S.scrollGeneration += 1;
}

export function setTargetFragment(url: unknown) {
  var fragment = fragmentText(String(url));
  var decoded = fragment;
  try {
    decoded = decodeURIComponent(fragment);
  } catch (error) {}
  S.targetFragment = decoded;
  (zipHost as unknown as { __zipTargetFragment: string }).__zipTargetFragment = decoded;
}

export function applyScrollForURL(url: unknown, restoreY: unknown) {
  if (restoreY !== undefined && restoreY !== null) {
    setScrollY(restoreY, null);
    S.scrollGeneration += 1;
  } else {
    scrollToFragment(fragmentText(String(url)));
  }
  setTargetFragment(url);
}

// Queues the `scroll` event of the window after a scroll the page asked for,
// and `scrollend` after a smooth scroll. One task keeps a burst of writes to
// one event, as a browser does.
var scrollEventPending = false;
function queueScrollEvent(smooth: boolean) {
  if (scrollEventPending) return;
  scrollEventPending = true;
  setTimeout(function () {
    scrollEventPending = false;
    try {
      globalThis.dispatchEvent(new Event('scroll'));
    } catch (error) {}
    if (smooth) {
      try {
        globalThis.dispatchEvent(new Event('scrollend'));
      } catch (error) {}
    }
  }, 0);
}

export function installScrollSurface() {
  function define(name: string, value: unknown) {
    try {
      Object.defineProperty(globalThis, name, {
        value: value,
        writable: true,
        configurable: true,
      });
    } catch (error) {}
  }
  function defineGetter(name: string, getter: () => unknown) {
    try {
      Object.defineProperty(globalThis, name, {
        get: getter,
        configurable: true,
      });
    } catch (error) {}
  }
  // `[Replaceable]` getters: a write replaces the accessor with an own data
  // property. A non-configurable property makes the write throw TypeError.
  function defineReplaceable(name: string, getter: () => unknown) {
    try {
      Object.defineProperty(globalThis, name, {
        get: getter,
        set: function (value: unknown) {
          Object.defineProperty(globalThis, name, {
            value: value,
            writable: true,
            enumerable: true,
            configurable: true,
          });
        },
        enumerable: true,
        configurable: true,
      });
    } catch (error) {}
  }
  defineReplaceable('scrollX', function () {
    return S.scrollX;
  });
  defineReplaceable('scrollY', function () {
    return currentScrollY();
  });
  defineReplaceable('pageXOffset', function () {
    return S.scrollX;
  });
  defineReplaceable('pageYOffset', function () {
    return currentScrollY();
  });
  define(
    'scrollTo',
    function scrollTo(
      x: { left?: number; top?: number } | string | number | null | undefined,
      y: unknown,
    ) {
      var smooth = false;
      if (x !== null && typeof x === 'object') {
        if (typeof x.left === 'number') S.scrollX = x.left;
        if (typeof x.top === 'number') S.scrollY = x.top;
        smooth = (x as { behavior?: unknown }).behavior === 'smooth';
      } else {
        S.scrollX = Number(x) || 0;
        S.scrollY = Number(y) || 0;
      }
      S.scrollAnchor = null;
      S.scrollGeneration += 1;
      queueScrollEvent(smooth);
    },
  );
  define(
    'scrollBy',
    function scrollBy(
      x: { left?: number; top?: number } | string | number | null | undefined,
      y: unknown,
    ) {
      var dx = 0;
      var dy = 0;
      if (x !== null && typeof x === 'object') {
        dx = Number(x.left) || 0;
        dy = Number(x.top) || 0;
      } else {
        dx = Number(x) || 0;
        dy = Number(y) || 0;
      }
      S.scrollX += dx;
      if (S.scrollAnchor !== null && !overflowAnchorNone()) {
        S.scrollAnchor!.delta += dy;
      } else {
        S.scrollY += dy;
      }
      S.scrollGeneration += 1;
      queueScrollEvent(false);
    },
  );
  define('scroll', function scroll(x: unknown, y: unknown) {
    (globalThis.scrollTo as unknown as (x: unknown, y: unknown) => void)(x, y);
  });
}

export function commitLocation(url: unknown) {
  var resolved = resolveTarget(url, address());
  var href = resolved === null ? String(url) : resolved.href;
  var location = globalThis.location;
  if (location !== null && typeof location === 'object') {
    if (
      typeof (location as unknown as { __zipSetCommittedURL?: unknown }).__zipSetCommittedURL ===
      'function'
    ) {
      (location as unknown as { __zipSetCommittedURL: (url: string) => void }).__zipSetCommittedURL(
        href,
      );
    } else {
      location.href = href;
      location.hash = hashTextOf(href);
    }
  }
  windowState(globalThis)['realmDocumentUrl'] = href;
}
