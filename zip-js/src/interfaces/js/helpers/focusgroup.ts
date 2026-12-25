// Directional focus navigation for the focusgroup attribute.
import type { Doc } from './core-types';
import type { El } from './focus-inert';
import { focusElementCore, inputType } from './focus-inert';
import { activeOf } from './focus-helpers';
import { isSequentiallyFocusable, rememberFocusgroupItem } from './focus-order';
import { hasNativeDirectionalInput } from './focusgroup-model';
import { collectItems, owningGroup } from './focusgroup-items';
import { directionOf, moveRadio, physicalKey } from './focusgroup-direction';
import { moveGrid } from './focusgroup-grid';

var DOCUMENTS = new WeakSet<object>();

function moveFocus(document_: Doc, event: Event): boolean {
  if (event.defaultPrevented === true) return false;
  var key = (event as unknown as { key?: unknown }).key;
  if (typeof key !== 'string') return false;
  var active = activeOf(document_) as unknown as El | null | undefined;
  if (active === null || active === undefined || active.nodeType !== 1) return false;
  var group = owningGroup(active);
  if (group === null) return false;
  if (hasNativeDirectionalInput(active)) {
    if (active.localName === 'input' && inputType(active) === 'radio') {
      var radioKey = physicalKey(key);
      if (radioKey !== null && moveRadio(active, radioKey)) {
        event.preventDefault();
        return true;
      }
    }
    return false;
  }
  if (group.tokens.grid !== undefined) {
    var gridTarget = moveGrid(group, active, key);
    if (gridTarget === null) return false;
    event.preventDefault();
    focusElementCore(gridTarget);
    if (group.tokens.memory) rememberFocusgroupItem(group.root, active, gridTarget);
    return true;
  }
  var items: El[] = [];
  collectItems(group.root, items);
  if (items.length < 2) return false;
  var index = items.indexOf(active);
  if (index === -1) return false;
  var target: El | null = null;
  if (key === 'Home' || key === '\uE011') {
    for (var hi = 0; hi < items.length; hi++) {
      if (isSequentiallyFocusable(items[hi]!)) {
        target = items[hi]!;
        break;
      }
    }
  } else if (key === 'End' || key === '\uE010') {
    for (var ei = items.length - 1; ei >= 0; ei--) {
      if (isSequentiallyFocusable(items[ei]!)) {
        target = items[ei]!;
        break;
      }
    }
  } else {
    var physical = physicalKey(key);
    if (physical === null) return false;
    var direction = directionOf(active, physical);
    if (direction === null) return false;
    if (direction.inlineAxis ? !group.tokens.inline : !group.tokens.block) {
      return false;
    }
    var step = direction.forward ? 1 : -1;
    var at = index;
    for (var count = 0; count < items.length; count++) {
      at += step;
      if (at < 0 || at >= items.length) {
        if (!group.tokens.wrap) break;
        at = (at + items.length) % items.length;
      }
      if (at === index) break;
      var candidate = items[at]!;
      if (candidate === active) continue;
      if (!isSequentiallyFocusable(candidate)) continue;
      target = candidate;
      break;
    }
  }
  if (target === null || target === active) return false;
  event.preventDefault();
  focusElementCore(target);
  if (group.tokens.memory) rememberFocusgroupItem(group.root, active, target);
  return true;
}

export function ensureFocusgroupDocumentFor(document_: Doc): void {
  if (
    document_ === null ||
    document_ === undefined ||
    typeof document_.addEventListener !== 'function' ||
    DOCUMENTS.has(document_ as unknown as object)
  ) {
    return;
  }
  DOCUMENTS.add(document_ as unknown as object);
  var handler = function (event: Event) {
    try {
      moveFocus(document_, event);
    } catch (error) {
      // A malformed tree or style must not break the page's key handler.
    }
  };
  var view = (document_.defaultView || globalThis) as unknown as {
    addEventListener?: (type: string, listener: (event: Event) => void, capture: boolean) => void;
  };
  if (
    view &&
    (view as unknown) !== (document_ as unknown) &&
    typeof view.addEventListener === 'function'
  ) {
    view.addEventListener('keydown', handler, false);
  } else {
    document_.addEventListener('keydown', handler, false);
  }
}
