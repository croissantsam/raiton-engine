// dialog-close module of the DOM interface helpers.
import type { Doc } from './core-types';
import { FOCUS_SCROLL_SUPPRESS, plainHas, updateFocusScrollSuppress } from './core-types';
import { trustedEvent } from './form-state';
import { DIALOG_MODAL, DIALOG_RETURN } from './validity-state';
import type { El } from './focus-inert';
import { dialogOpen, focusableInShadow, isInertForFocus, isInertNode } from './focus-inert';
import { activeOf } from './focus-helpers';
import { commandActivationTarget } from './forms-submit';
import {
  DIALOG_CHANGING,
  DIALOG_CLOSING_MODELESS,
  DIALOG_DOCUMENTS,
  DIALOG_PREVIOUS_FOCUS,
  DIALOG_REQUESTING,
  DIALOG_SHOWN,
} from './validity-details';
import {
  POPOVER_OPEN,
  POPOVER_TOP_LAYER,
  TOP_ORDER_OF,
  collectOpenDialogs,
  composedContains,
  dialogClosedBy,
  dialogTopLayerRemove,
  fireDialogBeforeToggle,
  hidePopoverFor,
  isDialog,
  popoverType,
  queueDialogTask,
  queueDialogToggle,
} from './popovers-dialog';
import { windowState } from '../../../shared/window-state';

export function dialogTop(document_: Doc) {
  if (
    document_ === null ||
    document_ === undefined ||
    typeof document_.querySelectorAll !== 'function'
  ) {
    return null;
  }
  var open: El[] = [];
  collectOpenDialogs(document_ as unknown as El, open, 0);
  if (open.length === 0) return null;
  var best = open[0];
  var bestOrder = TOP_ORDER_OF.get(best as unknown as WeakKey) || 0;
  for (var index = 1; index < open.length; index++) {
    var order = TOP_ORDER_OF.get(open[index] as unknown as WeakKey) || 0;
    if (order >= bestOrder) {
      best = open[index];
      bestOrder = order;
    }
  }
  return best;
}

function isPopoverInvoker(node: unknown, popover: El) {
  if (node === null || node === undefined) return false;
  var element = node as El;
  if (element.localName !== 'button' && element.localName !== 'menuitem') return false;
  if (typeof element.getAttribute !== 'function') return false;
  if (element.getAttribute('commandfor') === null) return false;
  return commandActivationTarget(element) === popover;
}

export function ensureDialogDocumentFor(document_: Doc) {
  if (
    document_ === null ||
    document_ === undefined ||
    typeof document_.addEventListener !== 'function' ||
    DIALOG_DOCUMENTS.has(document_)
  ) {
    return;
  }
  DIALOG_DOCUMENTS.add(document_);
  var keyHandler = function (event: Event) {
    var key =
      event === null || event === undefined
        ? null
        : (event as unknown as { key?: string | null }).key;
    if (key !== 'Escape' && key !== '\uE00C') return;
    if (event.isTrusted !== true) return;
    if (event.defaultPrevented === true) return;
    void Promise.resolve().then(function () {
      if (event.defaultPrevented === true) return;
      var top = dialogTop(document_);
      var topPopover = null;
      for (var pi = POPOVER_TOP_LAYER.length - 1; pi >= 0; pi--) {
        var candidatePopover = POPOVER_TOP_LAYER[pi];
        if (
          candidatePopover!.isConnected === true &&
          POPOVER_OPEN.has(candidatePopover!) &&
          popoverType(candidatePopover!) === 'auto'
        ) {
          topPopover = candidatePopover;
          break;
        }
      }
      if (topPopover !== null) {
        var popoverOrder = TOP_ORDER_OF.get(topPopover!) || 0;
        var dialogOrder = top !== null ? TOP_ORDER_OF.get(top as unknown as WeakKey) || 0 : -1;
        if (top === null || popoverOrder > dialogOrder) {
          hidePopoverFor(topPopover!);
          return;
        }
      }
      if (top === null || dialogClosedBy(top as unknown as El) === 'none') return;
      requestDialogClose(top as unknown as El, undefined, false, true);
    });
  };
  var keyView = (document_.defaultView || globalThis) as unknown as {
    addEventListener?: (type: string, listener: (event: Event) => void, capture: boolean) => void;
  };
  if (
    keyView &&
    (keyView as unknown) !== (document_ as unknown) &&
    typeof keyView.addEventListener === 'function'
  ) {
    keyView.addEventListener('keydown', keyHandler, false);
  } else {
    document_.addEventListener('keydown', keyHandler, false);
  }
  var originalTarget = function (event: Event) {
    if (event === null || event === undefined) return null;
    if (typeof event.composedPath === 'function') {
      try {
        var path = event.composedPath();
        if (path !== null && path !== undefined && path.length > 0) return path[0];
      } catch (error) {}
    }
    return event.target;
  };
  var pointerDownTargets = new WeakMap();
  document_.addEventListener(
    'pointerdown',
    function (event: Event) {
      pointerDownTargets.set(document_, originalTarget(event));
    },
    true,
  );
  document_.addEventListener(
    'click',
    function (event: Event) {
      var top = dialogTop(document_);
      var down = pointerDownTargets.get(document_);
      pointerDownTargets.delete(document_);
      var target = originalTarget(event);
      var modalTop =
        top !== null && typeof top!.matches === 'function' && top!.matches(':modal') === true
          ? top
          : null;
      var openPopovers = POPOVER_TOP_LAYER.slice();
      for (var pi = openPopovers.length - 1; pi >= 0; pi--) {
        var popover = openPopovers[pi];
        if (!POPOVER_OPEN.has(popover!) || popoverType(popover!) !== 'auto') continue;
        if (
          target !== null &&
          target !== undefined &&
          composedContains(popover!, target as unknown as El)
        )
          continue;
        if (down !== null && down !== undefined && composedContains(popover!, down)) continue;
        if (isPopoverInvoker(target, popover!)) continue;
        if (isPopoverInvoker(down, popover!)) continue;
        if (modalTop !== null && !composedContains(modalTop as unknown as El, popover!)) continue;
        hidePopoverFor(popover!);
      }
      if (top === null || dialogClosedBy(top as unknown as El) !== 'any') return;
      if (target === top) return;
      if (
        target !== null &&
        target !== undefined &&
        composedContains(top as unknown as El, target as unknown as El)
      )
        return;
      if (down !== null && down !== undefined && composedContains(top as unknown as El, down))
        return;
      requestDialogClose(top as unknown as El, undefined, false, true);
    },
    true,
  );
}

export function ensureDialogDocument(dialog: El) {
  ensureDialogDocumentFor(dialog.ownerDocument as unknown as Doc);
}

export function dialogAutofocusCandidate(candidate: El, dialog: El) {
  if (candidate === null || candidate === undefined || candidate.nodeType !== 1) return false;
  if (candidate['disabled'] === true) return false;
  if (plainHas(candidate, 'hidden')) return false;
  if (isInertNode(candidate)) return false;
  var parent = candidate.parentNode;
  while (parent !== null && parent !== undefined && parent.nodeType === 1) {
    if (isDialog(parent) && parent !== dialog && !dialogOpen(parent)) return false;
    parent = parent.parentNode;
  }
  return focusableInShadow(candidate, true);
}

export function dialogFocus(dialog: El, modal?: boolean) {
  if (dialog.isConnected !== true) return;
  if (isInertForFocus(dialog)) return;
  var target = null;
  if (plainHas(dialog, 'autofocus')) {
    target = dialog;
  } else if (typeof dialog.querySelectorAll === 'function') {
    var autofocus: ArrayLike<Element> = [];
    try {
      autofocus = dialog.querySelectorAll('[autofocus]');
    } catch (error) {
      autofocus = [];
    }
    for (var af = 0; af < autofocus.length; af++) {
      if (dialogAutofocusCandidate(autofocus[af] as unknown as El, dialog)) {
        target = autofocus[af];
        break;
      }
    }
  }
  if (target === null || target === undefined) {
    var candidates =
      typeof dialog.querySelectorAll === 'function' ? dialog.querySelectorAll('*') : [];
    for (var index = 0; index < candidates.length; index++) {
      var candidate = candidates[index];
      if ((candidate as unknown as El)['disabled'] === true) continue;
      if (isDialog(candidate! as unknown as El) && !dialogOpen(candidate! as unknown as El))
        continue;
      if (!focusableInShadow(candidate! as unknown as El, false)) continue;
      var insideClosedDialog = false;
      var parentNode = candidate!.parentNode;
      while (parentNode !== null && parentNode !== undefined && parentNode.nodeType === 1) {
        if (
          isDialog(parentNode as unknown as El) &&
          parentNode !== dialog &&
          !dialogOpen(parentNode as unknown as El)
        ) {
          insideClosedDialog = true;
          break;
        }
        parentNode = parentNode.parentNode;
      }
      if (insideClosedDialog) continue;
      target = candidate;
      break;
    }
  }
  if (target === null || target === undefined) target = dialog;
  if (typeof (target as unknown as El).focus === 'function') (target as unknown as El).focus!();
}

export function closeDialog(dialog: El, result: unknown, hasResult: boolean, source?: unknown) {
  if (!dialogOpen(dialog)) return;
  fireDialogBeforeToggle(dialog, 'open', 'closed', false, source);
  if (!dialogOpen(dialog)) return;
  if (hasResult) DIALOG_RETURN.set(dialog, String(result));
  var wasModal = DIALOG_MODAL.has(dialog);
  DIALOG_MODAL.delete(dialog);
  DIALOG_SHOWN.delete(dialog);
  dialogTopLayerRemove(dialog);
  DIALOG_CHANGING.add(dialog);
  try {
    dialog.removeAttribute('open');
  } finally {
    DIALOG_CHANGING.delete(dialog);
  }
  queueDialogToggle(dialog, 'open', 'closed', source);
  queueDialogTask(function () {
    dialog.dispatchEvent(
      trustedEvent('close', { bubbles: false, cancelable: false }) as unknown as Event,
    );
  });
  var previous = DIALOG_PREVIOUS_FOCUS.get(dialog);
  DIALOG_PREVIOUS_FOCUS.delete(dialog);
  var owner = dialog.ownerDocument;
  var body = owner !== null && owner !== undefined ? owner.body : null;
  var root = owner !== null && owner !== undefined ? owner.documentElement : null;
  var activeNow = owner !== null && owner !== undefined ? activeOf(owner) : null;
  var activeInside = activeNow === dialog || composedContains(dialog, activeNow as unknown as El);
  interface FrameFocus {
    element: El;
    view: object | null;
  }
  var framePrevious: FrameFocus | null = null;
  if (wasModal && owner !== null && owner !== undefined) {
    var ownerView = owner.defaultView;
    if (
      ownerView !== null &&
      ownerView !== undefined &&
      ownerView.frameElement !== null &&
      ownerView.frameElement !== undefined &&
      windowState(ownerView)['framePreviousFocus'] !== null &&
      windowState(ownerView)['framePreviousFocus'] !== undefined
    ) {
      var savedFrame = windowState(ownerView)['framePreviousFocus'] as FrameFocus;
      if (
        savedFrame.element !== null &&
        savedFrame.element !== undefined &&
        savedFrame.element.isConnected === true
      ) {
        framePrevious = savedFrame;
      }
      try {
        windowState(ownerView)['framePreviousFocus'] = undefined;
      } catch (error) {}
    }
  }
  if (
    framePrevious !== null &&
    (previous === null || previous === undefined || previous === body || previous === root)
  ) {
    var dialogSetFocus = windowState(globalThis)['setFocus'];
    if (typeof dialogSetFocus === 'function') {
      (dialogSetFocus as (...args: unknown[]) => unknown)(dialog, false);
    }
    var previousSetFocus =
      framePrevious.view === null || framePrevious.view === undefined
        ? undefined
        : windowState(framePrevious.view)['setFocus'];
    if (typeof previousSetFocus === 'function') {
      (previousSetFocus as (this: unknown, ...args: unknown[]) => unknown).call(
        framePrevious.view,
        framePrevious.element,
        true,
      );
    } else if (typeof framePrevious.element['focus'] === 'function') {
      framePrevious.element['focus']();
    }
    return;
  }
  if (
    previous !== null &&
    previous !== undefined &&
    previous !== body &&
    previous !== root &&
    previous.isConnected === true &&
    typeof previous.focus === 'function' &&
    (wasModal || activeInside)
  ) {
    if (!wasModal) DIALOG_CLOSING_MODELESS.add(dialog);
    updateFocusScrollSuppress(FOCUS_SCROLL_SUPPRESS + 1);
    try {
      previous.focus();
    } finally {
      updateFocusScrollSuppress(FOCUS_SCROLL_SUPPRESS - 1);
      DIALOG_CLOSING_MODELESS.delete(dialog);
    }
  } else if (wasModal) {
    var fixup = function () {
      if (owner === null || owner === undefined) return;
      var active = activeOf(owner);
      if (
        active !== null &&
        active !== undefined &&
        active !== body &&
        dialog.contains(active) &&
        body &&
        typeof body.focus === 'function'
      ) {
        body.focus();
      }
    };
    if (typeof globalThis.requestAnimationFrame === 'function') {
      globalThis.requestAnimationFrame(fixup);
    } else {
      setTimeout(fixup, 0);
    }
  }
}

export function requestDialogClose(
  dialog: El,
  result: unknown,
  hasResult: boolean,
  fromUser: boolean,
  source?: unknown,
) {
  if (!dialogOpen(dialog)) return;
  if (dialog.isConnected !== true) return;
  var document_ = dialog.ownerDocument;
  if (
    document_ === null ||
    document_ === undefined ||
    document_.defaultView === null ||
    document_.defaultView === undefined
  ) {
    return;
  }
  if (fromUser && dialogClosedBy(dialog) === 'none') return;
  if (DIALOG_REQUESTING.has(dialog)) return;
  DIALOG_REQUESTING.add(dialog);
  var allowed = true;
  try {
    allowed = dialog.dispatchEvent(
      trustedEvent('cancel', {
        bubbles: false,
        cancelable: true,
      }),
    );
  } finally {
    DIALOG_REQUESTING.delete(dialog);
  }
  if (!allowed) return;
  closeDialog(dialog, result, hasResult, source);
}
