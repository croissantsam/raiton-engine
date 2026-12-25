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
import { initializePrevious } from './css-events-update';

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
        if (
          target !== null &&
          (lower === 'style' ||
            PREVIOUS.has(target) ||
            CSS_ANIMATIONS.has(target) ||
            CSS_TRANSITIONS.has(target))
        ) {
          markDirty(target);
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
      if (CSS_EVENTS_CLOCK.flushing) {
        // A promise callback can run inside an event dispatch during a flush.
        // Keep its baseline before its style changes are detected later.
        if (PREVIOUS.get(record) === undefined) initializePrevious(record);
        return;
      }
      if (
        DIRTY.size > 0 ||
        PREVIOUS.get(record) === undefined ||
        CSS_ANIMATIONS.has(record) ||
        CSS_TRANSITIONS.has(record)
      ) {
        flush(record);
      }
    };
  (zipHost as unknown as { __zipElementHasAnimations: unknown }).__zipElementHasAnimations =
    function (element: object) {
      var value = element as unknown as CssElement;
      if (looksAnimated(value)) return true;
      if (CSS_ANIMATIONS.get(element) !== undefined) return true;
      if (CSS_TRANSITIONS.get(element) !== undefined) return true;
      return false;
    };
}
