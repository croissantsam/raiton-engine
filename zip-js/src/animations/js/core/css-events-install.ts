import { host as zipHost } from 'zip:host';
import type { CssElement } from './css-events-types';
import {
  CSS_ANIMATIONS,
  CSS_EVENTS_CLOCK,
  CSS_TRANSITIONS,
  DIRTY,
  PREVIOUS,
} from './css-events-state';
import { elementOf } from './css-events-specs';
import { flush } from './css-events-runtime';
import { WA } from './state';
import { initializePrevious } from './css-events-update';

var ELEMENT_STYLE_EPOCH = new WeakMap<CssElement, number>();

function markDirty(value: unknown): void {
  var element = elementOf(value);
  if (element === null) return;
  DIRTY.add(element);
  if (CSS_EVENTS_CLOCK.dirtyTimer !== null) return;
  CSS_EVENTS_CLOCK.dirtyTimer = setTimeout(function () {
    CSS_EVENTS_CLOCK.dirtyTimer = null;
    flush();
  }, 0);
}

function markSubtreeDirty(value: unknown, depth: number): void {
  if (depth > 32) return;
  var element = elementOf(value);
  if (element !== null) {
    if (PREVIOUS.has(element) || CSS_ANIMATIONS.has(element) || CSS_TRANSITIONS.has(element)) {
      markDirty(element);
    }
    var children = (element as unknown as { children?: ArrayLike<unknown> }).children;
    if (children) {
      for (var childIndex = 0; childIndex < children.length; childIndex++) {
        markSubtreeDirty(children[childIndex], depth + 1);
      }
    }
    var shadow = (element as unknown as { shadowRoot?: unknown }).shadowRoot;
    if (shadow) markSubtreeDirty(shadow, depth + 1);
    return;
  }
  var container = value as { querySelectorAll?: (selector: string) => ArrayLike<unknown> } | null;
  if (
    container === null ||
    container === undefined ||
    typeof container.querySelectorAll !== 'function'
  ) {
    return;
  }
  var nodes = container.querySelectorAll('*');
  for (var nodeIndex = 0; nodeIndex < nodes.length; nodeIndex++) {
    markSubtreeDirty(nodes[nodeIndex], depth + 1);
  }
}

interface AttributeBridge {
  apply: (this: unknown, args: unknown[]) => unknown;
  __zipCssEventsHook?: boolean;
}

export function wrapAttributeHook(name: string): void {
  var host = zipHost as unknown as Record<string, unknown>;
  var original = host[name];
  if (typeof original !== 'function') return;
  if ((original as AttributeBridge).__zipCssEventsHook === true) return;
  var wrapped = function (this: unknown, ...args: unknown[]) {
    var result = (original as (...items: unknown[]) => unknown).apply(this, args);
    var attrName = args[1];
    if (typeof attrName === 'string') {
      var lower = attrName.toLowerCase();
      if (lower === 'style' || lower === 'class' || lower === 'id') {
        var target = elementOf(args[0]);
        if (target !== null) {
          if (lower === 'class' || lower === 'id') {
            markSubtreeDirty(target, 0);
          } else if (
            PREVIOUS.has(target) ||
            CSS_ANIMATIONS.has(target) ||
            CSS_TRANSITIONS.has(target) ||
            (typeof args[2] === 'string' && /animation|transition/i.test(args[2]))
          ) {
            markDirty(target);
          }
        }
      }
    }
    return result;
  };
  (wrapped as AttributeBridge).__zipCssEventsHook = true;
  host[name] = wrapped;
}

export function looksAnimated(element: CssElement): boolean {
  if (PREVIOUS.has(element)) return true;
  if (CSS_ANIMATIONS.has(element)) return true;
  if (CSS_TRANSITIONS.has(element)) return true;
  try {
    var style = element.getAttribute ? element.getAttribute('style') : null;
    if (style !== null && /animation|transition/i.test(String(style))) return true;
    var document_ =
      element.ownerDocument || (globalThis as unknown as { document?: Document }).document;
    if (document_ === null || document_ === undefined) return false;
    var hook = (zipHost as unknown as { __zipDocumentHasAnimations?: unknown })
      .__zipDocumentHasAnimations;
    if (typeof hook === 'function') return (hook as (doc: Document) => boolean)(document_) === true;
  } catch (error) {}
  return false;
}

export function installCssEvents(): void {
  wrapAttributeHook('__zipAttributeSet');
  wrapAttributeHook('__zipAttributeSetNS');
  wrapAttributeHook('__zipAttributeRemove');
  wrapAttributeHook('__zipStyleAttributeSet');
  (zipHost as unknown as { __zipBeforeComputedStyle: unknown }).__zipBeforeComputedStyle =
    function (element: unknown) {
      var record = elementOf(element);
      if (record === null) return;
      var skipHost = zipHost as unknown as {
        __zipSkipAllAnimationLookup?: unknown;
        __zipInReadBase?: unknown;
      };
      if (
        skipHost.__zipSkipAllAnimationLookup === true ||
        skipHost.__zipInReadBase === true
      ) {
        return;
      }
      if (CSS_EVENTS_CLOCK.flushing) {
        // A promise callback can run inside an event dispatch during a flush.
        // Keep its baseline before its style changes are detected later.
        if (PREVIOUS.get(record) === undefined) initializePrevious(record);
        return;
      }
      var needsBaseline = PREVIOUS.get(record) === undefined;
      var epochHook = (zipHost as unknown as { __zipStyleEpoch?: () => number }).__zipStyleEpoch;
      var styleEpoch = typeof epochHook === 'function' ? Number(epochHook()) : -1;
      var epochChanged = styleEpoch !== -1 && ELEMENT_STYLE_EPOCH.get(record) !== styleEpoch;
      if (
        DIRTY.size > 0 ||
        needsBaseline ||
        epochChanged ||
        CSS_ANIMATIONS.has(record) ||
        CSS_TRANSITIONS.has(record)
      ) {
        flush(DIRTY.has(record) ? undefined : record);
      }
      if (styleEpoch !== -1) ELEMENT_STYLE_EPOCH.set(record, styleEpoch);
    };
  (zipHost as unknown as { __zipElementHasAnimations: unknown }).__zipElementHasAnimations =
    function (element: object) {
      var value = element as unknown as CssElement;
      var waRecords = WA.get(element);
      if (waRecords !== undefined && waRecords.length > 0) return true;
      if (looksAnimated(value)) return true;
      if (CSS_ANIMATIONS.get(element) !== undefined) return true;
      if (CSS_TRANSITIONS.get(element) !== undefined) return true;
      return false;
    };
}
