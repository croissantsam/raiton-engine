// Side-effect installation of the DOM interface helpers, part 6.
// index.ts imports the parts in order, so each patch runs in source order.
import { host as zipHost } from 'zip:host';
import type { Doc } from './core-types';
import { plainGet, plainHas } from './core-types';
import {
  CUSTOM_ERRORS,
  FILES,
  LISTED_FORM,
  SELECTIONS,
  VALUES,
  asciiLower,
  normalizeNewlines,
} from './tables-data';
import { dateText, monthText, timeText, weekText } from './validation-patterns';
import type { FormNode } from './validity-state';
import {
  DATE_KINDS,
  DIALOG_MODAL,
  DIALOG_RETURN,
  ValidityState,
  stepError,
  validityFlag,
} from './validity-state';
import type { El } from './focus-inert';
import { click, elementById, inputType, isDisabledControl } from './focus-inert';
import { ensureFocusgroupDocumentFor } from './focusgroup';
import { BAD_INPUT, USER_EDIT, USER_MODIFIED, define } from './interfaces-core';
import {
  CHECKED,
  INDETERMINATE,
  INDETERMINATE_DIRTY,
  activeOf,
  checkedOf,
  formOwner,
  getter,
  setter,
  uncheckRadioGroup,
} from './focus-helpers';
import { isInput, isTextControl, storeValue } from './form-controls';
import { fixupFocusForChange } from './focusreset';
import { isHtmlTag, selectOptionsInserted, syncSelectedContent } from './select-tables';
import { OPTION_SELECTED, OPTION_SELECTED_DIRTY } from './form-state';
import {
  hasDatalistAncestor,
  isValidationCandidate,
  patternMismatchOf,
  rangeOverflowOf,
  rangeUnderflowOf,
  stepBy,
  tooLongOf,
  typeMismatchOf,
  valueMissingOf,
} from './validation-validity';
import {
  DETAILS_OPEN_STATE,
  checkElementValidity,
  customErrorOf,
  detailsName,
  detailsScope,
  isValidControl,
  resetMovedParserFormOwners,
  resetParserFormOwner,
  stepMismatchOf,
  tooShortOf,
  validityStateOf,
} from './validity-details';
import {
  DIALOG_TOP_LAYER,
  POPOVER_OPEN,
  POPOVER_TOP_LAYER,
  detailsInserted,
  dialogClosedBy,
  dialogReturnValue,
  dialogTopLayerRemove,
  hidePopoverFor,
  isDialog,
  queueDetailsToggle,
  showPopoverFor,
} from './popovers-dialog';
import { closeDialog, ensureDialogDocumentFor, requestDialogClose } from './dialog-close';
import { showDialog } from './dialog-open';

setter(Element.prototype, 'valueAsDate', function (value) {
  if (this === null || typeof this !== 'object' || !isInput(this)) return;
  var kind = inputType(this);
  if ((DATE_KINDS as Record<string, boolean>)[kind] !== true) throw stepError();
  if (value === null || value === undefined) {
    storeValue(this, '');
    return;
  }
  if (typeof value !== 'object' || typeof (value as { getTime?: unknown }).getTime !== 'function') {
    throw new TypeError('The value is not a Date');
  }
  var ms = Number((value as { getTime: () => number }).getTime());
  if (Number.isNaN(ms)) {
    storeValue(this, '');
    return;
  }
  if (kind === 'month') {
    var date = new Date(ms);
    storeValue(this, monthText((date.getUTCFullYear() - 1970) * 12 + date.getUTCMonth()));
    return;
  }
  if (kind === 'time') {
    storeValue(this, timeText(ms));
    return;
  }
  if (kind === 'week') {
    storeValue(this, weekText(ms));
    return;
  }
  storeValue(this, dateText(ms));
});

define(Element.prototype, 'stepUp', function stepUp(count?: number) {
  if (this === null || typeof this !== 'object' || !isInput(this)) {
    throw new TypeError('Illegal invocation');
  }
  stepBy(this, count === undefined ? 1 : Number(count));
});

define(Element.prototype, 'stepDown', function stepDown(count?: number) {
  if (this === null || typeof this !== 'object' || !isInput(this)) {
    throw new TypeError('Illegal invocation');
  }
  stepBy(this, count === undefined ? -1 : -Number(count));
});

Object.defineProperty(ValidityState.prototype, Symbol.toStringTag, {
  value: 'ValidityState',
  configurable: true,
});

validityFlag('valueMissing', valueMissingOf);

validityFlag('typeMismatch', typeMismatchOf);

validityFlag('patternMismatch', patternMismatchOf);

validityFlag('tooLong', tooLongOf);

validityFlag('badInput', function (element: El) {
  return BAD_INPUT.has(element);
});

validityFlag('tooShort', tooShortOf);

validityFlag('rangeUnderflow', rangeUnderflowOf);

validityFlag('rangeOverflow', rangeOverflowOf);

validityFlag('stepMismatch', stepMismatchOf);

validityFlag('customError', customErrorOf);

validityFlag('valid', isValidControl);

(globalThis as unknown as { ValidityState: unknown }).ValidityState = ValidityState;

getter(Element.prototype, 'validity', function () {
  if (this === null || typeof this !== 'object') return undefined;
  if ((LISTED_FORM as Record<string, boolean>)[this.localName] !== true) return undefined;
  return validityStateOf(this);
});

getter(Element.prototype, 'willValidate', function () {
  if (this === null || typeof this !== 'object') return undefined;
  if ((LISTED_FORM as Record<string, boolean>)[this.localName] !== true) return undefined;
  if (!isValidationCandidate(this)) return false;
  if (isDisabledControl(this)) return false;
  if (isTextControl(this) && plainHas(this, 'readonly')) return false;
  return !hasDatalistAncestor(this);
});

getter(Element.prototype, 'validationMessage', function () {
  if (this === null || typeof this !== 'object') return undefined;
  if ((LISTED_FORM as Record<string, boolean>)[this.localName] !== true) return undefined;
  if (this['willValidate'] !== true) return '';
  var custom = CUSTOM_ERRORS.get(this);
  if (custom !== undefined && custom !== '') return custom;
  if (valueMissingOf(this)) return 'Please fill out this field.';
  if (typeMismatchOf(this) || patternMismatchOf(this)) {
    return 'Please match the requested format.';
  }
  if (rangeUnderflowOf(this) || rangeOverflowOf(this) || stepMismatchOf(this)) {
    return 'Please enter a valid value.';
  }
  return '';
});

define(Element.prototype, 'setCustomValidity', function setCustomValidity(message: unknown) {
  if (arguments.length < 1) {
    throw new TypeError(
      "Failed to execute 'setCustomValidity': 1 argument required, but only 0 present.",
    );
  }
  if (
    this === null ||
    typeof this !== 'object' ||
    (LISTED_FORM as Record<string, boolean>)[this.localName] !== true
  ) {
    throw new TypeError('Illegal invocation');
  }
  CUSTOM_ERRORS.set(this, normalizeNewlines(String(message)));
});

define(Element.prototype, 'checkValidity', function checkValidity() {
  if (this === null || typeof this !== 'object') {
    throw new TypeError('Illegal invocation');
  }
  return checkElementValidity(this);
});

define(Element.prototype, 'reportValidity', function reportValidity() {
  if (this === null || typeof this !== 'object') {
    throw new TypeError('Illegal invocation');
  }
  return checkElementValidity(this);
});

define(Element.prototype, 'click', click);

// Copies the state of form controls to their clones: value and its dirty
// marker, selection, custom error, selected files and checkedness.
zipHost.__zipCopyCloneState = function (source: FormNode | null, copy: FormNode | null) {
  if (source === null || typeof source !== 'object' || copy === null || typeof copy !== 'object')
    return;
  if (source.nodeType === 1 && copy.nodeType === 1) {
    if (typeof source.__zipCSSOMStyleAttr === 'string') {
      copy.__zipCSSOMStyleAttr = source.__zipCSSOMStyleAttr;
    }
    if (VALUES.has(source)) VALUES.set(copy, VALUES.get(source));
    if (USER_MODIFIED.has(source as unknown as El)) USER_MODIFIED.add(copy as unknown as El);
    if (USER_EDIT.has(source as unknown as El)) USER_EDIT.add(copy as unknown as El);
    if (BAD_INPUT.has(source as unknown as El)) BAD_INPUT.add(copy as unknown as El);
    if (SELECTIONS.has(source)) SELECTIONS.set(copy, SELECTIONS.get(source));
    if (CUSTOM_ERRORS.has(source)) CUSTOM_ERRORS.set(copy, CUSTOM_ERRORS.get(source));
    if (FILES.has(source)) FILES.set(copy, FILES.get(source));
    if (CHECKED.has(source as unknown as El))
      CHECKED.set(
        copy as unknown as El,
        CHECKED.get(source as unknown as El) as unknown as boolean,
      );
    if (INDETERMINATE_DIRTY.has(source as unknown as El)) {
      INDETERMINATE_DIRTY.add(copy as unknown as El);
      INDETERMINATE.set(
        copy as unknown as El,
        INDETERMINATE.get(source as unknown as El) as unknown as boolean,
      );
    }
    if (OPTION_SELECTED_DIRTY.has(source as unknown as El)) {
      OPTION_SELECTED_DIRTY.add(copy as unknown as El);
      OPTION_SELECTED.set(
        copy as unknown as El,
        OPTION_SELECTED.get(source as unknown as El) as unknown as boolean,
      );
    }
  }
  var from = source.firstChild;
  var to = copy.firstChild;
  while (from !== null && from !== undefined && to !== null && to !== undefined) {
    zipHost.__zipCopyCloneState(from, to);
    from = from.nextSibling;
    to = to.nextSibling;
  }
} as unknown as (...args: unknown[]) => unknown;

zipHost.__zipMoveBeforeFormOwners = function (node: El | null | undefined) {
  if (node === null || typeof node !== 'object') return;
  resetMovedParserFormOwners(node);
} as unknown as (...args: unknown[]) => unknown;

var selectInsertBatch: El[] | null = null;

zipHost.__zipFormOwnerReset = function (node: FormNode | null | undefined) {
  resetParserFormOwner(node! as unknown as El);
  if (
    selectInsertBatch === null &&
    node !== null &&
    typeof node === 'object' &&
    node.nodeType === 1
  ) {
    selectOptionsInserted(node as unknown as El);
  }
  if (typeof detailsInserted === 'function') detailsInserted(node! as unknown as El);
  if (typeof zipHost.__zipAutofocusConnected === 'function') {
    zipHost.__zipAutofocusConnected(node as unknown as Element);
  }
  fixupFocusForChange(node);
  if (node === null || typeof node !== 'object') return;
  var inputs = [];
  if (node.nodeType === 1 && node.localName === 'input') inputs.push(node);
  // A leaf element holds no input, so the query can be skipped.
  if (
    (node.nodeType !== 1 || node.firstElementChild !== null) &&
    typeof node.querySelectorAll === 'function'
  ) {
    var found = node.querySelectorAll('input');
    for (var index = 0; index < found.length; index += 1) inputs.push(found[index]);
  }
  for (var at = inputs.length - 1; at >= 0; at -= 1) {
    var input = inputs[at];
    if (inputType(input! as unknown as El) !== 'radio' || !checkedOf(input! as unknown as El))
      continue;
    if (formOwner(input! as unknown as El) !== null) uncheckRadioGroup(input! as unknown as El);
  }
} as unknown as (...args: unknown[]) => unknown;

zipHost.__zipFormInserted = function (nodes: unknown) {
  if (!Array.isArray(nodes)) return;
  var prior = selectInsertBatch;
  selectInsertBatch = nodes as El[];
  try {
    for (var index = 0; index < nodes.length; index += 1) {
      zipHost.__zipFormOwnerReset(nodes[index] as FormNode);
    }
  } finally {
    selectInsertBatch = prior;
  }
  selectOptionsInserted(nodes as El[]);
} as unknown as (...args: unknown[]) => unknown;

zipHost.__zipFormBeforeRemove = function (node: FormNode | null | undefined) {
  if (node === null || typeof node !== 'object' || node.nodeType !== 1) return;
  if (node.localName === 'select') return;
  var parent = node.parentNode;
  while (parent !== null && parent !== undefined && parent.nodeType === 1) {
    if ((parent as unknown as { localName?: string }).localName === 'select') {
      var select = parent as unknown as El;
      var run = function () {
        syncSelectedContent(select, false);
      };
      if (typeof globalThis.queueMicrotask === 'function') globalThis.queueMicrotask(run);
      else Promise.resolve().then(run);
      return;
    }
    parent = parent.parentNode;
  }
} as unknown as (...args: unknown[]) => unknown;

zipHost.__zipFormTreeChanged = function (node: FormNode | null | undefined) {
  if (node === null || typeof node !== 'object') return;
  if (typeof zipHost.__zipAutofocusDisconnected === 'function') {
    zipHost.__zipAutofocusDisconnected(node as unknown as Element);
  }
  if (node.nodeType === 1 && node.isConnected !== true) {
    if (
      (zipHost as unknown as Record<string, unknown>)['__zipSuppressFocusReset'] !== true &&
      node.ownerDocument !== null &&
      node.ownerDocument !== undefined
    ) {
      activeOf(node.ownerDocument);
    }
    // A move briefly disconnects its node but keeps the top layer state of an
    // open dialog or popover.
    if (
      (zipHost as unknown as { __zipSuppressConnection?: boolean }).__zipSuppressConnection !== true
    ) {
      if (node.localName === 'dialog' && DIALOG_MODAL.has(node)) {
        DIALOG_MODAL.delete(node);
        dialogTopLayerRemove(node as unknown as El);
      }
      if (POPOVER_OPEN.has(node)) hidePopoverFor(node as unknown as El);
      if (typeof node.querySelectorAll === 'function') {
        var openInside = node.querySelectorAll('[popover]');
        for (var oi = 0; oi < openInside.length; oi++) {
          if (POPOVER_OPEN.has(openInside[oi]!)) hidePopoverFor(openInside[oi]! as unknown as El);
        }
      }
    }
  }
  resetParserFormOwner(node as unknown as El);
  if (typeof zipHost.__zipPastNamesForget === 'function') {
    zipHost.__zipPastNamesForget(node);
  }
  var inputs = [];
  if (node.nodeType === 1 && node.localName === 'input') inputs.push(node);
  if (
    (node.nodeType !== 1 || node.firstElementChild !== null) &&
    typeof node.querySelectorAll === 'function'
  ) {
    var found = node.querySelectorAll('input');
    for (var index = 0; index < found.length; index += 1) inputs.push(found[index]);
  }
  var root = node.getRootNode === undefined ? node.ownerDocument : node.getRootNode();
  var pending = [];
  for (var at = 0; at < inputs.length; at += 1) {
    var input = inputs[at];
    if (inputType(input! as unknown as El) !== 'radio' || !checkedOf(input! as unknown as El))
      continue;
    var formId = plainGet(input!, 'form');
    if (
      formId !== null &&
      formId !== '' &&
      elementById(root as unknown as El, formId as unknown as string) === null
    ) {
      uncheckRadioGroup(input! as unknown as El);
    } else {
      pending.push(input);
    }
  }
  for (var back = pending.length - 1; back >= 0; back -= 1) {
    if (checkedOf(pending[back]! as unknown as El))
      uncheckRadioGroup(pending[back]! as unknown as El);
  }
} as unknown as (...args: unknown[]) => unknown;

zipHost.__zipDetailsInserted = detailsInserted as unknown as (...args: unknown[]) => unknown;

zipHost.__zipDetailsParse = function (
  document_: { querySelectorAll?: (selector: string) => ArrayLike<Element> } | null | undefined,
) {
  if (
    document_ === null ||
    document_ === undefined ||
    typeof document_.querySelectorAll !== 'function'
  ) {
    return;
  }
  var all = document_.querySelectorAll('details');
  for (var index = 0; index < all.length; index++) {
    var details = all[index];
    if (!isHtmlTag(details! as unknown as El, 'details')) continue;
    if (!plainHas(details!, 'open')) continue;
    if (DETAILS_OPEN_STATE.has(details! as unknown as El)) continue;
    DETAILS_OPEN_STATE.set(details! as unknown as El, 'open');
    queueDetailsToggle(details as unknown as El, 'closed', 'open', null);
  }
  var seen: Array<{ scope: unknown; name: string }> = [];
  for (var at = 0; at < all.length; at++) {
    var element = all[at];
    if (!isHtmlTag(element! as unknown as El, 'details') || !plainHas(element!, 'open')) continue;
    var name = detailsName(element as unknown as El);
    if (name === null) continue;
    var scope = detailsScope(element as unknown as El);
    var duplicate = false;
    for (var s = 0; s < seen.length; s++) {
      if (seen[s]!.scope === scope && seen[s]!.name === name) {
        duplicate = true;
        break;
      }
    }
    if (duplicate) element!.removeAttribute('open');
    else seen.push({ scope: scope, name: name });
  }
} as unknown as (...args: unknown[]) => unknown;

(zipHost as unknown as { __zipDialogTopLayer: unknown }).__zipDialogTopLayer = DIALOG_TOP_LAYER;

(zipHost as unknown as { __zipPopoverTopLayer: unknown }).__zipPopoverTopLayer = POPOVER_TOP_LAYER;

getter(Element.prototype, 'returnValue', function () {
  if (!isDialog(this)) return undefined;
  return dialogReturnValue(this);
});

setter(Element.prototype, 'returnValue', function (value) {
  if (!isDialog(this)) return;
  DIALOG_RETURN.set(this, String(value));
});

getter(Element.prototype, 'closedBy', function () {
  if (!isDialog(this)) return undefined;
  return dialogClosedBy(this);
});

setter(Element.prototype, 'closedBy', function (value) {
  if (!isDialog(this)) return;
  var text = value === null || value === undefined ? '' : String(value);
  if (asciiLower(text) === 'auto') this.removeAttribute('closedby');
  else this.setAttribute('closedby', text);
});

define(Element.prototype, 'show', function show() {
  if (!isDialog(this)) throw new TypeError('Illegal invocation');
  showDialog(this, false);
});

define(Element.prototype, 'showModal', function showModal(options: unknown) {
  if (!isDialog(this)) throw new TypeError('Illegal invocation');
  var source =
    options !== null && typeof options === 'object'
      ? (options as { source?: unknown }).source
      : undefined;
  showDialog(this, true, source === undefined ? null : source);
});

define(Element.prototype, 'close', function close(result: unknown) {
  if (!isDialog(this)) throw new TypeError('Illegal invocation');
  closeDialog(this, result, arguments.length > 0 && result !== undefined);
});

define(Element.prototype, 'requestClose', function requestClose(result: unknown) {
  if (!isDialog(this)) throw new TypeError('Illegal invocation');
  requestDialogClose(this, result, arguments.length > 0 && result !== undefined, false);
});

getter(Element.prototype, 'popover', function () {
  if (this === null || typeof this !== 'object' || this.nodeType !== 1) return undefined;
  var value = plainGet(this, 'popover');
  if (value === null) return null;
  var lowered = asciiLower(String(value));
  return lowered === '' || lowered === 'auto' ? 'auto' : 'manual';
});

setter(Element.prototype, 'popover', function (value) {
  if (this === null || typeof this !== 'object' || this.nodeType !== 1) return;
  if (value === null || value === undefined) {
    this.removeAttribute('popover');
    return;
  }
  var lowered = asciiLower(String(value));
  if (lowered === 'auto') this.setAttribute('popover', 'auto');
  else if (lowered === 'manual') this.setAttribute('popover', 'manual');
  else this.setAttribute('popover', String(value));
});

define(Element.prototype, 'showPopover', function showPopover(options: unknown) {
  if (this === null || typeof this !== 'object' || this.nodeType !== 1) {
    throw new TypeError('Illegal invocation');
  }
  var source: unknown;
  if (options !== null && options !== undefined && typeof options === 'object') {
    source = (options as { source?: unknown }).source;
    if (source !== undefined && source !== null) {
      if (typeof source !== 'object' || (source as { nodeType?: unknown }).nodeType !== 1) {
        throw new TypeError('The source must be an Element');
      }
    }
  }
  showPopoverFor(this, source);
});

define(Element.prototype, 'hidePopover', function hidePopover() {
  if (this === null || typeof this !== 'object' || this.nodeType !== 1) {
    throw new TypeError('Illegal invocation');
  }
  hidePopoverFor(this);
});

define(Element.prototype, 'togglePopover', function togglePopover(force: unknown) {
  if (this === null || typeof this !== 'object' || this.nodeType !== 1) {
    throw new TypeError('Illegal invocation');
  }
  if (force === true) showPopoverFor(this);
  else if (force === false) hidePopoverFor(this);
  else if (POPOVER_OPEN.has(this)) hidePopoverFor(this);
  else showPopoverFor(this);
});

zipHost.__zipDialogSubmit = function (
  dialog: El | null | undefined,
  submitter: (Element & { value?: unknown }) | null | undefined,
) {
  if (!isDialog(dialog!)) return;
  var value = '';
  var hasValue = submitter === null || submitter === undefined;
  if (submitter !== null && submitter !== undefined && submitter.nodeType === 1) {
    if (submitter.localName === 'input' && inputType(submitter as unknown as El) === 'image') {
      hasValue = true;
      value = '0,0';
    } else if (typeof submitter.hasAttribute === 'function' && submitter.hasAttribute('value')) {
      hasValue = true;
      value =
        submitter.value === undefined
          ? (plainGet(submitter, 'value') as string)
          : (submitter.value as string);
    }
  }
  closeDialog(dialog!, value, hasValue);
} as unknown as (...args: unknown[]) => unknown;

zipHost.__zipDialogDocumentReady = function (document_: unknown) {
  ensureDialogDocumentFor(document_ as unknown as Doc);
  ensureFocusgroupDocumentFor(document_ as unknown as Doc);
};
