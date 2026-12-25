// popovers-dialog module of the DOM interface helpers.
import { plainGet, plainHas } from './core-types';
import { asciiLower } from './tables-data';
import { trustedEvent } from './form-state';
import { makeTrustedEvent } from '../../../shared/trusted-event';
import { DIALOG_MODAL, DIALOG_RETURN } from './validity-state';
import type { El } from './focus-inert';
import { dialogOpen } from './focus-inert';
import { activeOf } from './focus-helpers';
import { isHtmlTag } from './select-tables';
import {
  DETAILS_OPEN_STATE,
  DETAILS_TOGGLE_PENDING,
  DETAILS_TOGGLE_SOURCE,
  DIALOG_TOGGLE_PENDING,
  detailsInScope,
  detailsName,
  detailsScope,
} from './validity-details';

export function queueDetailsToggle(
  details: El,
  oldState: string,
  newState: string,
  source: unknown,
) {
  var pending = DETAILS_TOGGLE_PENDING.get(details as unknown as WeakKey as unknown as El);
  if (pending !== undefined) {
    pending.newState = newState;
    if (source !== undefined && source !== null) pending.source = source;
    return;
  }
  pending = {
    oldState: oldState,
    newState: newState,
    source: source === undefined ? null : source,
  };
  DETAILS_TOGGLE_PENDING.set(details as unknown as WeakKey as unknown as El, pending);
  queueDialogTask(function () {
    DETAILS_TOGGLE_PENDING.delete(details as unknown as WeakKey as unknown as El);
    details.dispatchEvent(
      dialogToggleEvent('toggle', pending!.oldState, pending!.newState, false, pending!.source),
    );
  });
}

export function closeOtherDetailsInGroup(details: El) {
  var name = detailsName(details);
  if (name === null) return;
  var scope = detailsScope(details);
  var all = detailsInScope(details);
  for (var index = 0; index < all.length; index++) {
    var other = all[index];
    if (other === details) continue;
    if (detailsScope(other as unknown as El) !== scope) continue;
    if (detailsName(other as unknown as El) !== name) continue;
    if (!plainHas(other as unknown as Element, 'open')) continue;
    other!.removeAttribute('open');
  }
}

export function detailsNameChanged(details: El) {
  if (!plainHas(details as unknown as Element, 'open')) return;
  var name = detailsName(details);
  if (name === null) return;
  var scope = detailsScope(details);
  var all = detailsInScope(details);
  for (var index = 0; index < all.length; index++) {
    var other = all[index];
    if (other === details) continue;
    if (detailsScope(other as unknown as El) !== scope) continue;
    if (detailsName(other as unknown as El) !== name) continue;
    if (!plainHas(other as unknown as Element, 'open')) continue;
    details.removeAttribute('open');
    return;
  }
}

export function detailsOpenAttributeChanged(details: El) {
  var isOpen = plainHas(details as unknown as Element, 'open');
  var newState = isOpen ? 'open' : 'closed';
  var oldState = DETAILS_OPEN_STATE.has(details as unknown as WeakKey as unknown as El)
    ? DETAILS_OPEN_STATE.get(details as unknown as WeakKey as unknown as El)
    : isOpen
      ? 'closed'
      : 'open';
  DETAILS_OPEN_STATE.set(details as unknown as WeakKey as unknown as El, newState);
  if (oldState === newState) return;
  var source = DETAILS_TOGGLE_SOURCE.get(details as unknown as WeakKey as unknown as El);
  DETAILS_TOGGLE_SOURCE.delete(details as unknown as WeakKey as unknown as El);
  queueDetailsToggle(details, oldState as unknown as string, newState, source);
  if (newState === 'open') closeOtherDetailsInGroup(details);
}

export function detailsInserted(node: El) {
  if (node === null || typeof node !== 'object') return;
  var inserted = [];
  if (node.nodeType === 1 && isHtmlTag(node, 'details')) inserted.push(node);
  if (typeof node.querySelectorAll === 'function') {
    var found = node.querySelectorAll('details');
    for (var index = 0; index < found.length; index++) {
      if (
        isHtmlTag(found[index]! as unknown as El, 'details') &&
        inserted.indexOf(found[index]) === -1
      ) {
        inserted.push(found[index]);
      }
    }
  }
  for (var at = 0; at < inserted.length; at++) {
    var details = inserted[at];
    if (!plainHas(details!, 'open')) continue;
    var name = detailsName(details as unknown as El);
    if (name === null) continue;
    var scope = detailsScope(details as unknown as El);
    var all = detailsInScope(details as unknown as El);
    if (all.indexOf(details as unknown as El) === -1) all = inserted as unknown as El[];
    var conflict = false;
    for (var otherAt = 0; otherAt < all.length; otherAt++) {
      var other = all[otherAt];
      if (other === details || !plainHas(other as unknown as Element, 'open')) continue;
      if (detailsScope(other as unknown as El) !== scope) continue;
      if (detailsName(other as unknown as El) !== name) continue;
      var otherInserted = inserted.indexOf(other);
      if (
        otherInserted === -1 ||
        all.indexOf(other as unknown as El) < all.indexOf(details as unknown as El)
      ) {
        conflict = true;
        break;
      }
    }
    if (conflict) details!.removeAttribute('open');
  }
}

export var DIALOG_TOP_LAYER: El[] = [];

export var POPOVER_OPEN = new WeakSet();

export var POPOVER_TOP_LAYER: El[] = [];

export var POPOVER_TOGGLE_PENDING = new WeakMap();

export var POPOVER_PREVIOUS_FOCUS = new WeakMap();

export var TOP_ORDER = 0;

// Updates the top-layer order counter, which another module raises when it
// shows a dialog or a popover.
export function updateTopOrder(value: number): void {
  TOP_ORDER = value;
}

export var TOP_ORDER_OF = new WeakMap();

export function popoverType(element: El) {
  if (element === null || element === undefined || typeof element.getAttribute !== 'function') {
    return null;
  }
  var value = element.getAttribute('popover');
  if (value === null || value === undefined) {
    // A menulist is a popover with an implicit auto state.
    return element.localName === 'menulist' ? 'auto' : null;
  }
  return asciiLower(String(value)) === 'manual' ? 'manual' : 'auto';
}

export function flatTreeParent(node: El): El | null {
  if (node === null || node === undefined) return null;
  if (node.assignedSlot !== null && node.assignedSlot !== undefined)
    return node.assignedSlot as unknown as El;
  var parent = node.parentNode;
  if (
    parent !== null &&
    parent !== undefined &&
    parent.nodeType === 11 &&
    parent['host'] !== null &&
    parent['host'] !== undefined
  )
    return parent['host'] as unknown as El;
  return parent;
}

export function composedContains(ancestor: El, node: El) {
  if (ancestor === null || ancestor === undefined || node === null || node === undefined) {
    return false;
  }
  var current: El | null = node;
  var depth = 0;
  while (current !== null && current !== undefined && depth < 256) {
    if (current === ancestor) return true;
    current = flatTreeParent(current);
    depth++;
  }
  return false;
}

export function popoverTopLayerRemove(popover: El) {
  var at = POPOVER_TOP_LAYER.indexOf(popover);
  if (at !== -1) POPOVER_TOP_LAYER.splice(at, 1);
}

export function queuePopoverToggle(
  popover: El,
  oldState: string,
  newState: string,
  source?: unknown,
) {
  var pending = POPOVER_TOGGLE_PENDING.get(popover);
  if (pending !== undefined) {
    pending.newState = newState;
    if (source !== undefined && source !== null) pending.source = source;
    return;
  }
  pending = {
    oldState: oldState,
    newState: newState,
    source: source === undefined ? null : source,
  };
  POPOVER_TOGGLE_PENDING.set(popover, pending);
  queueDialogTask(function () {
    POPOVER_TOGGLE_PENDING.delete(popover);
    popover.dispatchEvent(
      dialogToggleEvent('toggle', pending.oldState, pending.newState, false, pending.source),
    );
  });
}

export function hidePopoverFor(popover: El, source?: unknown) {
  if (!POPOVER_OPEN.has(popover)) return;
  fireDialogBeforeToggle(popover, 'open', 'closed', false, source === undefined ? null : source);
  if (!POPOVER_OPEN.has(popover)) return;
  POPOVER_OPEN.delete(popover);
  popoverTopLayerRemove(popover);
  TOP_ORDER_OF.delete(popover);
  queuePopoverToggle(popover, 'open', 'closed', source);
}

export function showPopoverFor(popover: El, source?: unknown) {
  if (popover === null || popover === undefined || popover.nodeType !== 1) {
    throw new TypeError('Illegal invocation');
  }
  if (
    popover.localName !== 'menulist' &&
    (typeof popover.hasAttribute !== 'function' || !popover.hasAttribute('popover'))
  ) {
    throw new DOMException('The element does not have a popover attribute', 'NotSupportedError');
  }
  if (popover.isConnected !== true) {
    throw new DOMException('The element is not connected', 'InvalidStateError');
  }
  if (POPOVER_OPEN.has(popover)) return;
  if (popoverType(popover) === 'auto') {
    var open: El[] = POPOVER_TOP_LAYER.slice();
    for (var index = open.length - 1; index >= 0; index--) {
      var other = open[index];
      if (other === popover || !POPOVER_OPEN.has(other!)) continue;
      if (composedContains(other!, popover)) continue;
      if (popoverType(other!) === 'auto') hidePopoverFor(other!, source);
    }
  }
  var document_ = popover.ownerDocument;
  if (document_ !== null && document_ !== undefined) {
    var previous = activeOf(document_);
    if (previous !== null && previous !== undefined) {
      POPOVER_PREVIOUS_FOCUS.set(popover, previous);
    }
  }
  if (
    !fireDialogBeforeToggle(popover, 'closed', 'open', true, source === undefined ? null : source)
  )
    return;
  if (POPOVER_OPEN.has(popover)) return;
  POPOVER_OPEN.add(popover);
  TOP_ORDER_OF.set(popover, ++TOP_ORDER);
  POPOVER_TOP_LAYER.push(popover);
  queuePopoverToggle(popover, 'closed', 'open', source);
}

export function dialogTopLayerAdd(dialog: El) {
  var at = DIALOG_TOP_LAYER.indexOf(dialog);
  if (at !== -1) DIALOG_TOP_LAYER.splice(at, 1);
  DIALOG_TOP_LAYER.push(dialog);
}

export function dialogTopLayerRemove(dialog: El) {
  var at = DIALOG_TOP_LAYER.indexOf(dialog);
  if (at !== -1) DIALOG_TOP_LAYER.splice(at, 1);
}

export function isDialog(element: El) {
  return (
    element !== null &&
    typeof element === 'object' &&
    element.nodeType === 1 &&
    element.localName === 'dialog'
  );
}

export function dialogReturnValue(dialog: El) {
  var value = DIALOG_RETURN.get(dialog);
  return value === undefined ? '' : value;
}

export function dialogClosedBy(dialog: El) {
  var attribute = plainGet(dialog, 'closedby');
  if (attribute !== null) {
    var lowered = asciiLower(String(attribute));
    if (lowered === 'any' || lowered === 'closerequest' || lowered === 'none') {
      return lowered;
    }
  }
  if (dialogOpen(dialog) && DIALOG_MODAL.has(dialog)) return 'closerequest';
  return 'none';
}

export function dialogToggleEvent(
  type: string,
  oldState: string,
  newState: string,
  cancelable: boolean,
  source: unknown,
): Event {
  var init = {
    bubbles: false,
    cancelable: cancelable === true,
    composed: source !== undefined && source !== null,
    oldState: oldState,
    newState: newState,
    source: (source === undefined ? null : source) as Element | null,
  };
  var trusted = makeTrustedEvent('toggle', type, init);
  if (trusted !== undefined && trusted !== null) return trusted as Event;
  if (typeof globalThis.ToggleEvent === 'function') {
    return new globalThis.ToggleEvent(type, init);
  }
  var event = trustedEvent(type, init);
  try {
    Object.defineProperty(event, 'oldState', {
      value: oldState,
      enumerable: true,
      configurable: true,
    });
    Object.defineProperty(event, 'newState', {
      value: newState,
      enumerable: true,
      configurable: true,
    });
    Object.defineProperty(event, 'source', {
      value: init.source,
      enumerable: true,
      configurable: true,
    });
  } catch (error) {}
  return event;
}

export function queueDialogTask(callback: (...args: unknown[]) => unknown) {
  if (typeof Promise === 'function') {
    void Promise.resolve().then(callback);
    return;
  }
  globalThis.setTimeout(callback, 0);
}

export function queueDialogToggle(
  dialog: El,
  oldState: string,
  newState: string,
  source?: unknown,
) {
  var pending = DIALOG_TOGGLE_PENDING.get(dialog);
  if (pending !== undefined) {
    pending.newState = newState;
    pending.source = source === undefined ? null : source;
    return;
  }
  pending = {
    oldState: oldState,
    newState: newState,
    source: source === undefined ? null : source,
  };
  DIALOG_TOGGLE_PENDING.set(dialog, pending);
  queueDialogTask(function () {
    DIALOG_TOGGLE_PENDING.delete(dialog);
    dialog.dispatchEvent(
      dialogToggleEvent('toggle', pending.oldState, pending.newState, false, pending.source),
    );
  });
}

export function fireDialogBeforeToggle(
  dialog: El,
  oldState: string,
  newState: string,
  cancelable: boolean,
  source: unknown,
) {
  var event = dialogToggleEvent('beforetoggle', oldState, newState, cancelable, source);
  var allowed = dialog.dispatchEvent(event as unknown as Event);
  return cancelable === true ? allowed : true;
}

export function collectOpenDialogs(root: El, out: unknown[], depth: number) {
  if (
    root === null ||
    root === undefined ||
    depth > 32 ||
    typeof root.querySelectorAll !== 'function'
  )
    return;
  var all = root.querySelectorAll('*');
  for (var index = 0; index < all.length; index++) {
    var element = all[index];
    if (element === null || element === undefined || element.nodeType !== 1) continue;
    if (isDialog(element as unknown as El) && dialogOpen(element as unknown as El))
      out.push(element);
    if (element.shadowRoot !== null && element.shadowRoot !== undefined) {
      collectOpenDialogs(element.shadowRoot as unknown as El, out, depth + 1);
    }
  }
}
