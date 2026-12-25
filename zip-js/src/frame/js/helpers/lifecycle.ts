import { windowState } from '../../../shared/window-state';
import { host as zipHost } from 'zip:host';
import { NAVIGATED_SOURCES, plainGet } from './state';
import type { LifecycleTarget, PendingUnload } from './types';

export function sourceOf(frame: Element): string {
  var navigated = NAVIGATED_SOURCES.get(frame);
  if (typeof navigated === 'string') {
    return navigated;
  }
  if (frame.localName === 'fencedframe') {
    var fenced = (frame as unknown as { __zipFencedSource?: unknown }).__zipFencedSource;
    return typeof fenced === 'string' ? 'src:' + fenced : 'src:';
  }
  if (frame.localName === 'object') {
    var data = plainGet(frame, 'data');
    return data === null || data === '' ? '' : 'src:' + data;
  }
  var srcdoc = plainGet(frame, 'srcdoc');
  if (srcdoc !== null) {
    return 'srcdoc:' + srcdoc;
  }
  var src = plainGet(frame, 'src');
  return src === null ? '' : 'src:' + src;
}

export function textOf(source: string): string | null {
  if (source.slice(0, 7) === 'srcdoc:') {
    return source.slice(7);
  }
  if (source.slice(0, 4) !== 'src:') {
    return '';
  }
  var url = source.slice(4);
  if (url === '' || url === 'about:blank') {
    return '';
  }
  var loaded = zipHost.__zipLoadFrameSource(url);
  // A source the host does not have is not an empty document: the frame
  // keeps no document, and `contentDocument` reports null.
  return typeof loaded === 'string' ? loaded : null;
}

// Reads a CSS length against the viewport, for the lazy-loading check.
export function lengthPx(text: unknown, base?: number): number {
  if (text === null || text === undefined) return 0;
  var match = /^(-?[0-9.]+)(px|vh|vw|vmin|vmax|%)?$/.exec(String(text).trim());
  if (match === null) return 0;
  var number = parseFloat(match[1]!);
  var unit = match[2] || 'px';
  var vw = typeof globalThis.innerWidth === 'number' ? globalThis.innerWidth : 1024;
  var vh = typeof globalThis.innerHeight === 'number' ? globalThis.innerHeight : 768;
  if (unit === 'vh') return (number * vh) / 100;
  if (unit === 'vw') return (number * vw) / 100;
  if (unit === 'vmin') return (number * Math.min(vw, vh)) / 100;
  if (unit === 'vmax') return (number * Math.max(vw, vh)) / 100;
  if (unit === '%') return (number * (base || 0)) / 100;
  return number;
}

// Reports whether a frame is so far from the viewport that a browser delays
// its load. The bindings have no layout, so the position comes from the
// sizes of the siblings around the frame and its ancestors.
export function frameFarFromViewport(frame: Element): boolean {
  try {
    if (typeof globalThis.getComputedStyle !== 'function') return false;
    var vw = typeof globalThis.innerWidth === 'number' ? globalThis.innerWidth : 1024;
    var vh = typeof globalThis.innerHeight === 'number' ? globalThis.innerHeight : 768;
    var x = 0;
    var y = 0;
    var node: Element | null = frame;
    while (node !== null && node !== undefined && node.nodeType === 1) {
      var parent: Element | null = node.parentElement;
      if (parent === null || parent === undefined || parent.nodeType !== 1) break;
      var style = globalThis.getComputedStyle(parent);
      var display = String(style.getPropertyValue('display') || '');
      var direction = String(style.getPropertyValue('flex-direction') || '');
      var row = /flex/.test(display) && !/column/.test(direction);
      var width = lengthPx(style.getPropertyValue('width'), vw);
      var height = lengthPx(style.getPropertyValue('height'), vh);
      for (
        var sibling = node.previousElementSibling;
        sibling !== null && sibling !== undefined;
        sibling = sibling.previousElementSibling
      ) {
        var siblingStyle = globalThis.getComputedStyle(sibling);
        if (row) {
          x += lengthPx(siblingStyle.getPropertyValue('width'), width || vw);
        } else {
          y += lengthPx(siblingStyle.getPropertyValue('height'), height || vh);
        }
      }
      node = parent;
    }
    return x > vw + 1250 || y > vh + 1250;
  } catch (error) {
    return false;
  }
}

export function lazyDeferred(frame: Element): boolean {
  var loading = plainGet(frame, 'loading');
  return (
    loading !== null && String(loading).toLowerCase() === 'lazy' && frameFarFromViewport(frame)
  );
}

// Reports whether the source of a frame has another origin than the page.
export function frameIsCrossOrigin(frame: Element): boolean {
  if (frame.localName === 'fencedframe') return true;
  try {
    var sandbox = plainGet(frame, 'sandbox');
    if (sandbox !== null) {
      var tokens = String(sandbox)
        .toLowerCase()
        .split(/[\t\n\f\r ]+/);
      if (tokens.indexOf('allow-same-origin') === -1) return true;
    }
    if (plainGet(frame, 'srcdoc') !== null) return false;
    var src = frame.localName === 'object' ? plainGet(frame, 'data') : plainGet(frame, 'src');
    if (src === null || src === '' || src === 'about:blank' || /^\s*javascript:/i.test(src)) {
      return false;
    }
    // A blob URL of this realm has the origin of the realm that made it.
    if (
      /^\s*blob:/i.test(src) &&
      typeof zipHost.__zipObjectUrl === 'function' &&
      zipHost.__zipObjectUrl(String(src).trim()) !== undefined
    ) {
      return false;
    }
    var here = globalThis.location && globalThis.location.href;
    if (typeof here !== 'string' || here === '') return false;
    var resolved = new globalThis.URL(src, here);
    var base = new globalThis.URL(here);
    return resolved.origin !== base.origin;
  } catch (error) {
    return false;
  }
}

export function dispatchLifecycle(target: unknown, name: string, view: unknown) {
  if (
    target === null ||
    target === undefined ||
    typeof (target as LifecycleTarget).dispatchEvent !== 'function'
  ) {
    return;
  }
  try {
    var EventCtor =
      view && (view as { Event?: typeof Event }).Event
        ? (view as { Event: typeof Event }).Event
        : globalThis.Event;
    (target as { dispatchEvent(event: Event): boolean }).dispatchEvent(new EventCtor(name));
  } catch (error) {}
}

export function fireBeforeUnload(
  window_: LifecycleTarget | null | undefined,
  document_: LifecycleTarget | null | undefined,
) {
  if (window_ === null || window_ === undefined) return;
  dispatchLifecycle(window_, 'beforeunload', window_);
}

export function fireUnload(
  window_: LifecycleTarget | null | undefined,
  document_: LifecycleTarget | null | undefined,
  persisted?: boolean,
) {
  if (window_ === null || window_ === undefined) return;
  if (persisted === true) {
    try {
      var hideEvent = new (window_ as { Event: typeof Event }).Event('pagehide');
      Object.defineProperty(hideEvent, 'persisted', { value: true, configurable: true });
      (window_ as { dispatchEvent(event: Event): boolean }).dispatchEvent(hideEvent);
    } catch (error) {}
    return;
  }
  dispatchLifecycle(window_, 'pagehide', window_);
  if (document_ !== null && document_ !== undefined) {
    dispatchLifecycle(document_, 'visibilitychange', window_);
  }
  dispatchLifecycle(window_, 'unload', window_);
}

// `pagehide` and `unload` run in the task of the navigation, so a handler
// that the page sets right after the navigation call still sees them.
export function firePendingUnload(frame: Element, persisted?: boolean) {
  var pending: PendingUnload | null | undefined = null;
  try {
    pending = (frame as unknown as { __zipPendingUnload?: PendingUnload | null })
      .__zipPendingUnload;
    delete (frame as unknown as { __zipPendingUnload?: PendingUnload | null }).__zipPendingUnload;
  } catch (error) {}
  if (pending === null || pending === undefined) return;
  var oldWindow = pending.window;
  if (
    oldWindow === null ||
    oldWindow === undefined ||
    windowState(oldWindow)['frameActive'] === false
  ) {
    return;
  }
  zipHost.__zipSetUnloading(true);
  try {
    fireUnload(oldWindow, pending.document, persisted);
  } finally {
    zipHost.__zipSetUnloading(false);
  }
}
