// dialog-open module of the DOM interface helpers.
import { asciiLower } from './tables-data';
import { trustedEvent } from './form-state';
import { DIALOG_MODAL } from './validity-state';
import type { El } from './focus-inert';
import { dialogOpen, isInertNode } from './focus-inert';
import { activeOf } from './focus-helpers';
import { toggleDetails } from './links-activation';
import { commandActivationTarget, commandKeywordOf } from './forms-submit';
import { menuItemSubmenu } from './menu-items';
import {
  DETAILS_TOGGLE_SOURCE,
  DIALOG_CHANGING,
  DIALOG_CLOSING_MODELESS,
  DIALOG_PREVIOUS_FOCUS,
  DIALOG_SHOWN,
} from './validity-details';
import {
  POPOVER_OPEN,
  TOP_ORDER,
  TOP_ORDER_OF,
  updateTopOrder,
  dialogTopLayerAdd,
  dialogTopLayerRemove,
  fireDialogBeforeToggle,
  hidePopoverFor,
  queueDialogTask,
  queueDialogToggle,
  showPopoverFor,
} from './popovers-dialog';
import { closeDialog, dialogFocus, ensureDialogDocument, requestDialogClose } from './dialog-close';
import { windowState } from '../../../shared/window-state';

export function performCommand(button: El) {
  var menuItem = button.localName === 'menuitem';
  if (button.localName !== 'button' && !menuItem) return;
  // A button outside a document does not invoke its command (HTML standard).
  if (button.isConnected !== true) return;
  var name = commandKeywordOf(button);
  var target = commandActivationTarget(button) as unknown as El | null;
  if (menuItem && (name === '' || target === null || target === undefined)) {
    // A menuitem names its target with command/commandfor when it has them;
    // another menuitem in a submenu opens that submenu's menulist.
    if (
      typeof button.getAttribute === 'function' &&
      (button.getAttribute('command') !== null || button.getAttribute('commandfor') !== null)
    ) {
      return;
    }
    var submenu = menuItemSubmenu(button);
    if (submenu === null) return;
    target = submenu;
    name = 'toggle-popover';
  }
  if (name === '') return;
  if (target === null || target === undefined) return;
  var custom = name.indexOf('--') === 0;
  var html = target.namespaceURI === 'http://www.w3.org/1999/xhtml' || target.namespaceURI === '';
  if (!custom) {
    if (!html) return;
    if (
      (name === 'show-modal' || name === 'request-close' || name === 'toggle-open') &&
      target.localName !== 'dialog'
    ) {
      return;
    }
    if ((name === 'open' || name === 'toggle') && target.localName !== 'details') return;
    if (name === 'close' && target.localName !== 'dialog' && target.localName !== 'details') {
      return;
    }
  }
  var CommandCtor = (globalThis as unknown as { CommandEvent?: unknown }).CommandEvent as
    | (new (type: string, init: Record<string, unknown>) => Event)
    | undefined;
  if (typeof CommandCtor === 'function') {
    var commandEvent = new CommandCtor('command', {
      bubbles: false,
      cancelable: true,
      composed: true,
      command: name,
      source: button,
    });
    var trust = windowState(globalThis)['trustEvent'];
    if (typeof trust === 'function') (trust as (event: unknown) => unknown)(commandEvent);
    if (target.dispatchEvent(commandEvent) === false) return;
  }
  // A closing command passes the button's `value` as the result. A button
  // with no `value` attribute leaves the dialog's returnValue unchanged.
  var hasResult = typeof button.hasAttribute === 'function' && button.hasAttribute('value');
  var result =
    hasResult && typeof button.getAttribute === 'function'
      ? String(button.getAttribute('value'))
      : '';
  if (target.localName === 'dialog') {
    if (name === 'show-modal') {
      if (target.isConnected === true) showDialog(target, true, button);
    } else if (name === 'close') {
      if (dialogOpen(target)) closeDialog(target, result, hasResult, button);
    } else if (name === 'request-close') {
      if (dialogOpen(target)) requestDialogClose(target, result, hasResult, false, button);
    } else if (name === 'toggle-open') {
      if (dialogOpen(target)) closeDialog(target, result, hasResult, button);
      else if (target.isConnected === true) showDialog(target, true, button);
    }
  }
  if (target.localName === 'input' && (name === 'step-up' || name === 'step-down')) {
    var stepper = target as unknown as {
      stepUp?: (n: number) => void;
      stepDown?: (n: number) => void;
    };
    try {
      if (name === 'step-up' && typeof stepper.stepUp === 'function') stepper.stepUp(1);
      else if (name === 'step-down' && typeof stepper.stepDown === 'function') stepper.stepDown(1);
    } catch (error) {
      // An input that does not support stepping ignores the command.
    }
  }
  try {
    if (name === 'show-popover') showPopoverFor(target, button);
    else if (name === 'hide-popover') hidePopoverFor(target, button);
    else if (name === 'toggle-popover') {
      if (POPOVER_OPEN.has(target)) hidePopoverFor(target, button);
      else showPopoverFor(target, button);
    }
  } catch (error) {
    // A command on an element that cannot run it changes nothing.
  }
  if (name === 'toggle-fullscreen' || name === 'request-fullscreen' || name === 'exit-fullscreen') {
    var view =
      target.ownerDocument !== null && target.ownerDocument !== undefined
        ? target.ownerDocument.defaultView
        : null;
    if (view !== null && view !== undefined) {
      var fullscreen = (
        view as unknown as {
          document?: { fullscreenElement?: unknown; exitFullscreen?: () => Promise<void> };
        }
      ).document;
      var current =
        fullscreen === null || fullscreen === undefined ? null : fullscreen.fullscreenElement;
      var exit = name === 'exit-fullscreen' || (name === 'toggle-fullscreen' && current === target);
      try {
        if (exit) {
          if (current === target && typeof fullscreen!.exitFullscreen === 'function') {
            var exited = fullscreen!.exitFullscreen();
            if (
              exited !== null &&
              exited !== undefined &&
              typeof (exited as Promise<void>).catch === 'function'
            ) {
              (exited as Promise<void>).catch(function () {});
            }
          }
        } else if (
          (current === null || current === undefined) &&
          typeof target.requestFullscreen === 'function'
        ) {
          var entered = target.requestFullscreen();
          if (
            entered !== null &&
            entered !== undefined &&
            typeof (entered as Promise<void>).catch === 'function'
          ) {
            (entered as Promise<void>).catch(function () {});
          }
        }
      } catch (error) {}
    }
  }
  if (
    name === 'page-up' ||
    name === 'page-down' ||
    name === 'page-left' ||
    name === 'page-right' ||
    name === 'page-block-start' ||
    name === 'page-block-end' ||
    name === 'page-inline-start' ||
    name === 'page-inline-end'
  ) {
    performPageCommand(target, name);
  }
  if (target.localName === 'details') {
    if (name === 'toggle') {
      DETAILS_TOGGLE_SOURCE.set(target, button);
      toggleDetails(target);
    } else if (name === 'open' && !target.hasAttribute('open')) {
      DETAILS_TOGGLE_SOURCE.set(target, button);
      target.setAttribute('open', '');
    } else if (name === 'close' && target.hasAttribute('open')) {
      DETAILS_TOGGLE_SOURCE.set(target, button);
      target.removeAttribute('open');
    }
  }
}

// Runs one page-scroll command on the target element, as a browser does: a
// page is the client box of the scroll container, and an overflow that is
// visible or clip does not scroll.
function performPageCommand(target: El, name: string) {
  if (target.isConnected !== true) return;
  var view = globalThis as unknown as {
    getComputedStyle?: (element: unknown) => CSSStyleDeclaration;
  };
  var style = typeof view.getComputedStyle === 'function' ? view.getComputedStyle(target) : null;
  var overflowX = style === null ? '' : String(style.overflowX || '');
  var overflowY = style === null ? '' : String(style.overflowY || '');
  var overflow = style === null ? '' : String(style.overflow || '');
  var writing =
    (style === null
      ? ''
      : String(style.writingMode || style.getPropertyValue('writing-mode') || '')) || '';
  var direction = style === null ? '' : String(style.direction || '');
  var verticalWriting =
    writing === 'vertical-rl' ||
    writing === 'vertical-lr' ||
    writing === 'sideways-rl' ||
    writing === 'sideways-lr';
  var horizontal = false;
  var sign = 1;
  if (name === 'page-up') {
    sign = -1;
  } else if (name === 'page-down') {
    sign = 1;
  } else if (name === 'page-left') {
    horizontal = true;
    sign = -1;
  } else if (name === 'page-right') {
    horizontal = true;
    sign = 1;
  } else if (name === 'page-block-start' || name === 'page-block-end') {
    var start = name === 'page-block-start';
    if (!verticalWriting) {
      sign = start ? -1 : 1;
    } else {
      horizontal = true;
      var reversedBlock = writing === 'vertical-rl' || writing === 'sideways-rl';
      sign = start === reversedBlock ? 1 : -1;
    }
  } else {
    var inlineStart = name === 'page-inline-start';
    var rtl = direction === 'rtl';
    if (!verticalWriting) {
      horizontal = true;
      sign = inlineStart === rtl ? 1 : -1;
    } else {
      sign = inlineStart ? -1 : 1;
    }
  }
  var scrollable = function (value: string) {
    return /auto|scroll|hidden/.test(value);
  };
  var axisOverflow = horizontal ? overflowX : overflowY;
  var canScroll =
    scrollable(axisOverflow) ||
    ((!axisOverflow || axisOverflow === 'visible') && scrollable(overflow));
  if (!canScroll) return;
  var container = target as unknown as {
    scrollTop: number;
    scrollLeft: number;
    clientHeight: number;
    clientWidth: number;
  };
  if (horizontal) {
    var pageWidth = Number(container.clientWidth) || 0;
    if (pageWidth > 0)
      container.scrollLeft = (Number(container.scrollLeft) || 0) + sign * pageWidth;
  } else {
    var pageHeight = Number(container.clientHeight) || 0;
    if (pageHeight > 0)
      container.scrollTop = (Number(container.scrollTop) || 0) + sign * pageHeight;
  }
}

export function showDialog(dialog: El, modal: boolean, source?: unknown) {
  if (modal && DIALOG_CLOSING_MODELESS.has(dialog)) {
    throw new DOMException('The dialog is closing', 'InvalidStateError');
  }
  if (dialogOpen(dialog)) {
    if (modal && !DIALOG_MODAL.has(dialog)) {
      throw new DOMException('The dialog is already open', 'InvalidStateError');
    }
    if (!modal && DIALOG_MODAL.has(dialog)) {
      throw new DOMException('The dialog is already open as a modal', 'InvalidStateError');
    }
    return;
  }
  if (dialog.isConnected !== true && modal) {
    throw new DOMException('The dialog is not connected', 'InvalidStateError');
  }
  var document_ = dialog.ownerDocument;
  if (
    modal &&
    (document_ === null ||
      document_ === undefined ||
      document_.defaultView === null ||
      document_.defaultView === undefined)
  ) {
    throw new DOMException('The document is not active', 'InvalidStateError');
  }
  ensureDialogDocument(dialog);
  var previous = document_ !== null && document_ !== undefined ? activeOf(document_) : null;
  if (!fireDialogBeforeToggle(dialog, 'closed', 'open', true, source)) return;
  if (dialogOpen(dialog)) {
    if (modal) DIALOG_MODAL.add(dialog);
    return;
  }
  if (modal && POPOVER_OPEN.has(dialog)) return;
  if (modal && dialog.isConnected !== true) return;
  var nextOrder = TOP_ORDER + 1;
  updateTopOrder(nextOrder);
  TOP_ORDER_OF.set(dialog, nextOrder);
  if (modal) DIALOG_MODAL.add(dialog);
  else DIALOG_MODAL.delete(dialog);
  DIALOG_SHOWN.add(dialog);
  windowState(globalThis)['dialogShownAny'] = true;
  if (modal) dialogTopLayerAdd(dialog);
  if (previous !== null && previous !== undefined) {
    DIALOG_PREVIOUS_FOCUS.set(dialog, previous);
  }
  DIALOG_CHANGING.add(dialog);
  try {
    dialog.setAttribute('open', '');
  } finally {
    DIALOG_CHANGING.delete(dialog);
  }
  if (modal && isInertNode(dialog)) {
    if (document_ !== null && document_ !== undefined && document_.body) {
      var setFocus = windowState(globalThis)['setFocus'];
      if (typeof setFocus === 'function') {
        (setFocus as (...args: unknown[]) => unknown)(document_.body, true);
      }
    }
  } else {
    dialogFocus(dialog, modal);
  }
  queueDialogToggle(dialog, 'closed', 'open', source);
}

export function dialogAttributeChanged(dialog: El, attribute: string) {
  if (attribute !== 'open' || DIALOG_CHANGING.has(dialog)) return;
  if (dialogOpen(dialog)) {
    ensureDialogDocument(dialog);
    dialogFocus(dialog);
    return;
  }
  DIALOG_MODAL.delete(dialog);
  DIALOG_PREVIOUS_FOCUS.delete(dialog);
  dialogTopLayerRemove(dialog);
  queueDialogToggle(dialog, 'open', 'closed');
  if (DIALOG_SHOWN.has(dialog)) {
    DIALOG_SHOWN.delete(dialog);
    queueDialogTask(function () {
      dialog.dispatchEvent(
        trustedEvent('close', { bubbles: false, cancelable: false }) as unknown as Event,
      );
    });
  }
}
