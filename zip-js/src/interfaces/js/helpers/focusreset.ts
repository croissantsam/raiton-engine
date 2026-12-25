// focusreset event support: the pending reset of a document whose focused
// element left the tree, and the explicit focus fixups that are not resets.
import { ACTIVE_KEY, defaultActive, plainHas } from './core-types';
import type { El } from './focus-inert';
import { isDisabledControl, isInertForFocus, isProgrammaticallyFocusable } from './focus-inert';
import {
  FOCUS_VISIBLE,
  fireFocusEvent,
  focusGeneration,
  updateFocusGeneration,
} from './focus-helpers';
import { ACTIVE } from './interfaces-core';
import { windowState } from '../../../shared/window-state';

interface ResetState {
  docs: Set<unknown>;
  pending: Set<unknown>;
  fixups: Set<unknown>;
  scheduled: boolean;
}

function topWindow(): object {
  var root: object = globalThis;
  try {
    var top = (globalThis as unknown as { top?: unknown }).top;
    if (top !== null && top !== undefined && typeof top === 'object') root = top as object;
  } catch (error) {}
  return root;
}

function resetState(): ResetState {
  var state = windowState(topWindow()) as unknown as Record<string, unknown>;
  if (state['focusResetState'] === undefined || state['focusResetState'] === null) {
    state['focusResetState'] = {
      docs: new Set<unknown>(),
      pending: new Set<unknown>(),
      fixups: new Set<unknown>(),
      scheduled: false,
    } as ResetState;
  }
  return state['focusResetState'] as ResetState;
}

function rawActive(document: unknown): El | null {
  if (document === null || document === undefined) return null;
  var element = ACTIVE.get(document as never);
  if (element === undefined) {
    try {
      element = (document as { [key: symbol]: El | undefined })[ACTIVE_KEY];
    } catch (error) {
      element = undefined;
    }
  }
  return element === undefined ? null : element;
}

export function trackActiveDocument(document: unknown): void {
  if (document === null || document === undefined) return;
  resetState().docs.add(document);
}

function inSubtree(root: unknown, node: unknown): boolean {
  var current = node as (El & { host?: El | null }) | null | undefined;
  var guard = 0;
  while (current !== null && current !== undefined && guard < 10000) {
    guard++;
    if (current === root) return true;
    var parent = current.parentNode as unknown as (El & { host?: El | null }) | null | undefined;
    if (parent === null || parent === undefined) {
      var host = current.host;
      if (host !== null && host !== undefined) {
        current = host;
        continue;
      }
      return false;
    }
    if (parent.nodeType === 11) {
      var shadowHost = parent.host;
      if (shadowHost !== null && shadowHost !== undefined) {
        current = shadowHost;
        continue;
      }
      return false;
    }
    current = parent;
  }
  return false;
}

function trustEvent(event: Event): void {
  var trust = windowState(globalThis)['trustEvent'];
  if (typeof trust !== 'function') return;
  var topState = windowState(topWindow()) as unknown as Record<string, unknown>;
  var record = topState['currentInputCapabilities'];
  try {
    (trust as (...args: unknown[]) => unknown)(event, record);
  } catch (error) {}
}

function fireFocusReset(document: unknown): void {
  var doc = document as {
    defaultView?: { Event?: typeof Event } | null;
    dispatchEvent?: (event: Event) => boolean;
  };
  if (doc === null || doc === undefined || typeof doc.dispatchEvent !== 'function') return;
  var view = doc.defaultView;
  var Ctor =
    view !== null && view !== undefined && typeof view.Event === 'function' ? view.Event : Event;
  var event = new Ctor('focusreset');
  trustEvent(event);
  try {
    doc.dispatchEvent(event);
  } catch (error) {}
}

export function focusTreeRemoved(root: unknown): void {
  if (root === null || root === undefined || typeof root !== 'object') return;
  var state = resetState();
  var hits: unknown[] = [];
  state.docs.forEach(function (document) {
    var active = rawActive(document);
    if (active === null || active === root) {
      if (active !== null && active === root) hits.push(document);
      return;
    }
    var activeNode = active as unknown as { nodeType?: number };
    if (activeNode.nodeType === 9) return;
    if (inSubtree(root, active)) hits.push(document);
  });
  for (var index = 0; index < hits.length; index++) {
    resetDocumentFocus(hits[index]);
  }
}

function resetDocumentFocus(document: unknown): void {
  if (document === null || document === undefined) return;
  ACTIVE.delete(document as never);
  try {
    (document as { [key: symbol]: El | undefined })[ACTIVE_KEY] = undefined;
  } catch (error) {}
  updateFocusGeneration(focusGeneration + 1);
  var state = resetState();
  state.pending.add(document);
  if (state.scheduled) return;
  state.scheduled = true;
  void Promise.resolve().then(function () {
    state.scheduled = false;
    var docs: unknown[] = [];
    state.pending.forEach(function (doc) {
      docs.push(doc);
    });
    state.pending.clear();
    for (var index = 0; index < docs.length; index++) {
      fireFocusReset(docs[index]);
    }
  });
}

// An explicit focus update cancels every pending focusreset of the top-level
// browsing context.
export function cancelFocusReset(): void {
  var state = resetState();
  state.pending.clear();
  state.fixups.clear();
}

function hasDisplayNone(element: El): boolean {
  var current: El | null = element;
  var guard = 0;
  while (current !== null && current !== undefined && current.nodeType === 1 && guard < 512) {
    guard++;
    var inline = (current as unknown as { style?: { display?: string } }).style;
    if (inline !== null && inline !== undefined && inline.display === 'none') return true;
    try {
      if (typeof globalThis.getComputedStyle === 'function') {
        var style = globalThis.getComputedStyle(current as unknown as Element);
        if (style !== null && style !== undefined) {
          var display = '';
          if (typeof style.getPropertyValue === 'function') {
            display = String(style.getPropertyValue('display') || '').trim();
          }
          if (display === '' && typeof style.display === 'string') display = style.display.trim();
          if (display === 'none') return true;
          var visibility = '';
          if (typeof style.getPropertyValue === 'function') {
            visibility = String(style.getPropertyValue('visibility') || '').trim();
          }
          if (visibility === '' && typeof style.visibility === 'string') {
            visibility = style.visibility.trim();
          }
          if (visibility === 'hidden' || visibility === 'collapse') return true;
        }
      }
      if (inline !== null && inline !== undefined) {
        var inlineVisibility = (inline as unknown as { visibility?: string }).visibility;
        if (inlineVisibility === 'hidden' || inlineVisibility === 'collapse') return true;
      }
    } catch (error) {}
    current = current.parentElement as unknown as El | null;
  }
  return false;
}

function hasHiddenAncestor(element: El): boolean {
  var current: El | null = element;
  while (current !== null && current !== undefined && current.nodeType === 1) {
    if (plainHas(current, 'hidden')) return true;
    current = current.parentElement as unknown as El | null;
  }
  return false;
}

// The focus fixup rule for a non-removal change (disabled, hidden, inert,
// display:none, visibility:hidden, loss of focusability). The fixup runs at
// the end of the rendering update, after ResizeObserver callbacks, and fires
// only blur, not focusreset.
export function fixupFocusForChange(node: unknown): void {
  var target = node as El | null | undefined;
  if (target === null || target === undefined || target.nodeType !== 1) return;
  var document = target.ownerDocument;
  if (document === null || document === undefined) return;
  if (rawActive(document) === null) return;
  resetState().fixups.add(document);
}

function fixupNeeded(active: El): boolean {
  if (isDisabledControl(active)) return true;
  if (isInertForFocus(active as unknown as Element)) return true;
  if (hasHiddenAncestor(active)) return true;
  if (hasDisplayNone(active)) return true;
  if (!isProgrammaticallyFocusable(active)) return true;
  return false;
}

export function runFocusFixups(): void {
  var state = resetState();
  if (state.fixups.size === 0) return;
  var docs: unknown[] = [];
  state.fixups.forEach(function (doc) {
    docs.push(doc);
  });
  state.fixups.clear();
  for (var index = 0; index < docs.length; index++) {
    var document = docs[index];
    var active = rawActive(document);
    if (active === null) continue;
    if ((active as unknown as { nodeType?: number }).nodeType === 9) continue;
    if (active === defaultActive(document as never)) continue;
    if (active.isConnected !== true) continue;
    if (!fixupNeeded(active)) continue;
    state.pending.delete(document);
    FOCUS_VISIBLE.delete(active);
    ACTIVE.delete(document as never);
    try {
      (document as { [key: symbol]: El | undefined })[ACTIVE_KEY] = undefined;
    } catch (error) {}
    updateFocusGeneration(focusGeneration + 1);
    fireFocusEvent(active, 'blur', false, null);
    fireFocusEvent(active, 'focusout', true, null);
  }
}
