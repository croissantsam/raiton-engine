// Side-effect installation of the DOM interface helpers, part 5.
// index.ts imports the parts in order, so each patch runs in source order.
import { host as zipHost } from 'zip:host';
import { plainGet, plainHas } from './core-types';
import { CONTROL_SELECTIONS, DISABLEABLE, FILES, FILE_LISTS, VALUES } from './tables-data';
import {
  INPUT_ONLY,
  STEP_TYPES,
  TEXT_CONTROLS,
  clamp,
  selectionError,
  toUnsignedLong,
  trustedEvent,
  zeroRect,
} from './form-state';
import { unitsOf } from './validation-patterns';
import { DATE_KINDS, stepError, unitsText } from './validity-state';
import { windowState } from '../../../shared/window-state';
import type { El } from './focus-inert';
import { inputType, isCustomFormAssociated, isDisabledControl } from './focus-inert';
import { USER_EDIT, USER_MODIFIED, define } from './interfaces-core';
import { INDETERMINATE, INDETERMINATE_DIRTY, getter, setter } from './focus-helpers';
import {
  controlValue,
  defaultValueOf,
  editingText,
  isInput,
  isTextControl,
  isTextarea,
  queueSelectEvent,
  selectionApplies,
  selectionOf,
  storeSelection,
  storeValue,
} from './form-controls';
import {
  OUTPUT_DEFAULT,
  OUTPUT_VALUE_MODE,
  indeterminateOf,
  outputText,
  selectIndex,
  setSelectIndex,
} from './select-output';
import {
  booleanAttribute,
  lengthAttribute,
  limitedInsertion,
  stringAttribute,
} from './validation-validity';

getter(Element.prototype, 'index', function () {
  if (this === null || typeof this !== 'object' || this.localName !== 'option') {
    return undefined;
  }
  var parent = this.parentNode;
  while (parent !== null && parent !== undefined) {
    if (parent.localName === 'select') {
      var options = parent.querySelectorAll('option');
      for (var at = 0; at < options.length; at++) {
        if ((options[at] as unknown) === (this as unknown)) return at;
      }
      return 0;
    }
    if (parent.localName === 'datalist') return 0;
    parent = parent.parentNode;
  }
  return 0;
});

getter(Element.prototype, 'defaultSelected', function () {
  if (this.localName !== 'option') return undefined;
  return plainHas(this, 'selected');
});

setter(Element.prototype, 'defaultSelected', function (value) {
  if (this.localName !== 'option') return;
  if (value) this.setAttribute('selected', '');
  else this.removeAttribute('selected');
});

getter(Element.prototype, 'defaultChecked', function () {
  if (this.localName === 'menuitemcheckbox' || this.localName === 'menuitemradio') {
    return plainHas(this, 'defaultchecked');
  }
  if (this.localName !== 'input') return undefined;
  return plainHas(this, 'checked');
});

setter(Element.prototype, 'defaultChecked', function (value) {
  if (this.localName === 'menuitemcheckbox' || this.localName === 'menuitemradio') {
    if (value) this.setAttribute('defaultchecked', '');
    else this.removeAttribute('defaultchecked');
    return;
  }
  if (this.localName !== 'input') return;
  if (value) this.setAttribute('checked', '');
  else this.removeAttribute('checked');
});

getter(Element.prototype, 'switch', function () {
  if (this === null || typeof this !== 'object' || this.localName !== 'input') return undefined;
  return plainHas(this, 'switch');
});

setter(Element.prototype, 'switch', function (value) {
  if (this === null || typeof this !== 'object' || this.localName !== 'input') return;
  if (value) this.setAttribute('switch', '');
  else this.removeAttribute('switch');
});

getter(Element.prototype, 'indeterminate', function () {
  if (this === null || typeof this !== 'object' || !isInput(this)) return undefined;
  return indeterminateOf(this);
});

setter(Element.prototype, 'indeterminate', function (value) {
  if (this === null || typeof this !== 'object' || !isInput(this)) return;
  INDETERMINATE_DIRTY.add(this);
  INDETERMINATE.set(this, Boolean(value));
});

getter(Element.prototype, 'defaultIndeterminate', function () {
  if (this === null || typeof this !== 'object' || !isInput(this)) return undefined;
  return plainHas(this, 'defaultindeterminate');
});

setter(Element.prototype, 'defaultIndeterminate', function (value) {
  if (this === null || typeof this !== 'object' || !isInput(this)) return;
  if (value) this.setAttribute('defaultindeterminate', '');
  else this.removeAttribute('defaultindeterminate');
});

getter(Element.prototype, 'selectedIndex', function () {
  if (this === null || typeof this !== 'object' || this.localName !== 'select') {
    return undefined;
  }
  return selectIndex(this);
});

setter(Element.prototype, 'selectedIndex', function (value) {
  if (this === null || typeof this !== 'object' || this.localName !== 'select') return;
  setSelectIndex(this, value);
});

getter(Element.prototype, 'defaultValue', function () {
  if (this === null || typeof this !== 'object') return undefined;
  if (this.localName === 'output') {
    if (OUTPUT_VALUE_MODE.has(this) === true) {
      var stored = OUTPUT_DEFAULT.get(this);
      return stored === undefined ? '' : String(stored);
    }
    return outputText(this);
  }
  if (!isTextControl(this)) return undefined;
  return defaultValueOf(this);
});

setter(Element.prototype, 'defaultValue', function (value) {
  if (this === null || typeof this !== 'object') return;
  var text = value === null || value === undefined ? '' : String(value);
  if (this.localName === 'output') {
    if (OUTPUT_VALUE_MODE.has(this) === true) OUTPUT_DEFAULT.set(this, text);
    else this.textContent = text;
  } else if (isTextarea(this)) this.textContent = text;
  else if (isInput(this)) this.setAttribute('value', text);
});

// `dirName` reflects the `dirname` attribute of an input or a textarea.
getter(Element.prototype, 'dirName', function () {
  if (this.localName !== 'input' && this.localName !== 'textarea') return undefined;
  var value = plainGet(this, 'dirname');
  return value === null ? '' : String(value);
});

setter(Element.prototype, 'dirName', function (value) {
  if (this.localName !== 'input' && this.localName !== 'textarea') return;
  this.setAttribute('dirname', String(value));
});

define(Element.prototype, 'getBoundingClientRect', function getBoundingClientRect() {
  if (this === null || typeof this !== 'object' || this.nodeType !== 1) {
    throw new TypeError('Illegal invocation');
  }
  return zeroRect();
});

define(Element.prototype, 'getClientRects', function getClientRects() {
  if (this === null || typeof this !== 'object' || this.nodeType !== 1) {
    throw new TypeError('Illegal invocation');
  }
  interface ClientRectList extends Array<unknown> {
    item?: (index: number) => unknown;
  }
  var list: ClientRectList = [zeroRect()];
  list.item = function item(this: ClientRectList, index: number) {
    var at = Number(index);
    return at >= 0 && at < this.length ? this[at] : null;
  };
  return list;
});

getter(Element.prototype, 'files', function () {
  if (this === null || typeof this !== 'object') return undefined;
  if (!isInput(this)) return undefined;
  if (inputType(this) !== 'file') return null;
  var stored = FILES.get(this);
  if (stored === undefined) {
    stored = zipHost.__zipMakeFileList([]);
    FILES.set(this, stored);
  }
  return stored;
});

setter(Element.prototype, 'files', function (value) {
  if (this === null || typeof this !== 'object') return;
  if (!isInput(this) || inputType(this) !== 'file') return;
  if (value === null || value === undefined) return;
  if (FILE_LISTS.get(value) === undefined) {
    throw new TypeError('The provided value is not of type FileList');
  }
  FILES.set(this, value);
});

getter(Element.prototype, 'textLength', function () {
  if (this === null || typeof this !== 'object') return undefined;
  if (!isTextControl(this)) return undefined;
  return controlValue(this).length;
});

getter(Element.prototype, 'selectionStart', function () {
  if (this === null || typeof this !== 'object') return undefined;
  if (!isTextControl(this)) return undefined;
  if (!selectionApplies(this)) return null;
  return selectionOf(this).start;
});

setter(Element.prototype, 'selectionStart', function (value) {
  if (!isTextControl(this)) return;
  if (!selectionApplies(this)) throw selectionError();
  var selection = selectionOf(this);
  var start = clamp(value as unknown as number, controlValue(this).length);
  storeSelection(
    this,
    start as unknown as number,
    Math.max(selection.end, start as unknown as number),
    selection.direction,
  );
  queueSelectEvent(this, selection);
});

getter(Element.prototype, 'selectionEnd', function () {
  if (this === null || typeof this !== 'object') return undefined;
  if (!isTextControl(this)) return undefined;
  if (!selectionApplies(this)) return null;
  return selectionOf(this).end;
});

setter(Element.prototype, 'selectionEnd', function (value) {
  if (!isTextControl(this)) return;
  if (!selectionApplies(this)) throw selectionError();
  var selection = selectionOf(this);
  var end = clamp(value as unknown as number, controlValue(this).length);
  storeSelection(
    this,
    Math.min(selection.start, end as unknown as number),
    end as unknown as number,
    selection.direction,
  );
  queueSelectEvent(this, selection);
});

getter(Element.prototype, 'selectionDirection', function () {
  if (this === null || typeof this !== 'object') return undefined;
  if (!isTextControl(this)) return undefined;
  if (!selectionApplies(this)) return null;
  return selectionOf(this).direction;
});

setter(Element.prototype, 'selectionDirection', function (value) {
  if (!isTextControl(this)) return;
  if (!selectionApplies(this)) throw selectionError();
  var selection = selectionOf(this);
  storeSelection(this, selection.start, selection.end, value);
  queueSelectEvent(this, selection);
});

define(
  Element.prototype,
  'setSelectionRange',
  function setSelectionRange(start: number, end: number, direction: unknown) {
    if (this === null || typeof this !== 'object' || !isTextControl(this)) {
      throw new TypeError('Illegal invocation');
    }
    if (arguments.length < 2) {
      throw new TypeError('2 arguments required, but only ' + arguments.length + ' present.');
    }
    if (!selectionApplies(this)) throw selectionError();
    var length = controlValue(this).length;
    var startIndex = clamp(start, length);
    var endIndex = clamp(end, length);
    if (endIndex <= startIndex) startIndex = endIndex;
    var previous = selectionOf(this);
    storeSelection(this, startIndex as unknown as number, endIndex as unknown as number, direction);
    queueSelectEvent(this, previous);
  },
);

define(Element.prototype, 'select', function select() {
  if (!isTextControl(this)) return;
  if (!selectionApplies(this)) {
    // An email field has no selection API, but `select()` selects its whole
    // editing text, and `getSelection()` reads it back.
    if (isInput(this) && inputType(this) === 'email') {
      var rawLength = editingText(this).length;
      CONTROL_SELECTIONS.set(this, { start: 0, end: rawLength });
    }
    return;
  }
  var length = controlValue(this).length;
  var previous = selectionOf(this);
  storeSelection(this, 0, length, 'none');
  if (previous.start !== 0 || previous.end !== length) {
    queueSelectEvent(this, previous);
  }
});

// `document.execCommand('insertText')` inserts at the caret of a text
// control and fires a trusted `beforeinput` first. A listener that cancels
// the event leaves the value alone, and the `input` event follows the write.
zipHost.__zipInsertText = function (element: El, text: string) {
  if (!isTextControl(element)) return false;
  var value = controlValue(element);
  var selection = selectionOf(element);
  var start = clamp(selection.start, value.length);
  var end = clamp(selection.end, value.length);
  if (end < start) start = end;
  var data = String(text);
  var before = trustedEvent('beforeinput', { bubbles: true, cancelable: true });
  try {
    Object.defineProperty(before, 'inputType', { value: 'insertText' });
  } catch (error) {}
  try {
    Object.defineProperty(before, 'data', { value: data });
  } catch (error) {}
  if (!element.dispatchEvent(before as Event)) return false;
  var inserted = limitedInsertion(
    element,
    value,
    start as unknown as number,
    end as unknown as number,
    data,
  );
  storeValue(element, value.slice(0, start) + inserted + value.slice(end));
  USER_EDIT.add(element);
  USER_MODIFIED.add(element);
  storeSelection(element, start + inserted.length, start + inserted.length, 'none');
  element.dispatchEvent(
    trustedEvent('input', { bubbles: true, cancelable: false, composed: true }) as Event,
  );
  return true;
} as unknown as (...args: unknown[]) => unknown;

define(Element.prototype, 'setRangeText', function setRangeText() {
  if (this === null || typeof this !== 'object' || !isTextControl(this)) {
    throw new TypeError('Illegal invocation');
  }
  if (arguments.length < 1) {
    throw new TypeError('1 argument required, but only 0 present.');
  }
  if (!selectionApplies(this)) throw selectionError();
  var replacement = String(arguments[0]);
  var value = controlValue(this);
  var selection = selectionOf(this);
  var selectionStartBefore = selection.start;
  var selectionEndBefore = selection.end;
  var start;
  var end;
  var mode = 'preserve';
  if (arguments.length < 2) {
    start = selectionStartBefore;
    end = selectionEndBefore;
  } else {
    start = toUnsignedLong(arguments[1]);
    end = arguments.length < 3 ? start : toUnsignedLong(arguments[2]);
    if (arguments.length >= 4) mode = String(arguments[3]);
  }
  if (start > end) {
    throw new DOMException('The start is after the end', 'IndexSizeError');
  }
  if (start > value.length) start = value.length;
  if (end > value.length) end = value.length;
  var next = value.slice(0, start) + replacement + value.slice(end);
  VALUES.set(this, next);
  USER_EDIT.add(this);
  USER_MODIFIED.add(this);
  if (mode === 'select') {
    storeSelection(this, start, start + replacement.length, 'none');
  } else if (mode === 'start') {
    storeSelection(this, start, start, 'none');
  } else if (mode === 'end') {
    storeSelection(this, start + replacement.length, start + replacement.length, 'none');
  } else {
    var newStart = selectionStartBefore > start ? start : selectionStartBefore;
    var newEnd;
    if (selectionEndBefore > end) {
      newEnd = selectionEndBefore + replacement.length - (end - start);
    } else if (selectionEndBefore > start) {
      newEnd = start + replacement.length;
    } else {
      newEnd = selectionEndBefore;
    }
    storeSelection(this, newStart, newEnd, selection.direction);
  }
  queueSelectEvent(this, selection);
});

// Input types whose `readonly` attribute applies (HTML standard). For the
// others the attribute has no effect and the control stays mutable.
var READONLY_INPUT_TYPES: Record<string, boolean> = {
  text: true,
  search: true,
  url: true,
  tel: true,
  email: true,
  password: true,
  date: true,
  month: true,
  week: true,
  time: true,
  'datetime-local': true,
  number: true,
};

// `showPicker()` on an input: the control must be connected and mutable, and
// the call needs transient user activation, which it consumes. Zip has no
// picker UI, so a successful call shows nothing and does not focus the input.
define(Element.prototype, 'showPicker', function showPicker() {
  if (this === null || typeof this !== 'object') {
    throw new TypeError('Illegal invocation');
  }
  if (this.localName === 'input') {
    if (this.isConnected !== true || isDisabledControl(this)) {
      throw new DOMException('The input is not mutable', 'InvalidStateError');
    }
    if (READONLY_INPUT_TYPES[inputType(this)] === true && plainHas(this, 'readonly')) {
      throw new DOMException('The input is not mutable', 'InvalidStateError');
    }
  } else if (this.localName === 'select') {
    if (this.isConnected !== true || isDisabledControl(this)) {
      throw new DOMException('The select is not mutable', 'InvalidStateError');
    }
    if (typeof globalThis.getComputedStyle === 'function') {
      var current: El | null = this;
      while (current !== null && current !== undefined && current.nodeType === 1) {
        var style = globalThis.getComputedStyle(current as unknown as Element);
        if (
          style !== null &&
          style !== undefined &&
          (style.display === 'none' ||
            style.getPropertyValue('content-visibility') === 'hidden' ||
            (style as unknown as { contentVisibility?: string }).contentVisibility === 'hidden')
        ) {
          throw new DOMException('The select is not being rendered', 'NotSupportedError');
        }
        current = current.parentElement as unknown as typeof current;
      }
    }
  } else {
    throw new TypeError('Illegal invocation');
  }
  var state = windowState(globalThis);
  if (state['userActivationActive'] !== true) {
    throw new DOMException('The picker needs a user gesture', 'NotAllowedError');
  }
  state['userActivationActive'] = false;
  var tree = state['activationTree'] as { isActive?: boolean } | undefined;
  if (tree !== null && tree !== undefined && typeof tree === 'object') tree.isActive = false;
});

booleanAttribute('focusGroupStart', 'focusgroupstart', null);
booleanAttribute('required', 'required', { input: true, select: true, textarea: true });

booleanAttribute('readOnly', 'readonly', TEXT_CONTROLS);

booleanAttribute('multiple', 'multiple', { input: true, select: true });

stringAttribute('pattern', 'pattern', INPUT_ONLY, '');

lengthAttribute('minLength', 'minlength', TEXT_CONTROLS);

lengthAttribute('maxLength', 'maxlength', TEXT_CONTROLS);

stringAttribute('min', 'min', INPUT_ONLY, '');

stringAttribute('max', 'max', INPUT_ONLY, '');

stringAttribute('step', 'step', INPUT_ONLY, '');

zipHost.__zipDisabledMouseTarget = function (
  element: { nodeType?: unknown; localName?: string } | null | undefined,
) {
  if (element === null || element === undefined || element.nodeType !== 1) return false;
  if (element.localName === 'fieldset') return false;
  if (
    (DISABLEABLE as Record<string, boolean>)[element.localName!] !== true &&
    !isCustomFormAssociated(element as unknown as El)
  )
    return false;
  return isDisabledControl(element as unknown as El);
} as unknown as (...args: unknown[]) => unknown;

// `valueAsNumber` reads the value in the unit of its type: a number for
// `number` and `range`, milliseconds since the epoch or midnight for the
// date types, and months since 1970 for `month`. An empty or invalid value
// gives NaN.
getter(Element.prototype, 'valueAsNumber', function () {
  if (this === null || typeof this !== 'object' || !isInput(this)) return undefined;
  var kind = inputType(this);
  if ((STEP_TYPES as Record<string, boolean>)[kind] !== true) return NaN;
  var units = unitsOf(kind, controlValue(this));
  return units === null ? NaN : units;
});

setter(Element.prototype, 'valueAsNumber', function (value) {
  if (this === null || typeof this !== 'object' || !isInput(this)) return;
  var number = Number(value);
  if (Number.isNaN(number)) {
    storeValue(this, '');
    return;
  }
  if (Number.isFinite(number) === false) {
    throw new TypeError('The value is not a finite number');
  }
  var kind = inputType(this);
  if ((STEP_TYPES as Record<string, boolean>)[kind] !== true) throw stepError();
  storeValue(this, unitsText(kind, number));
});

// `valueAsDate` reads the value as a Date for the four date types that hold
// one. A `datetime-local` field has none, so its getter answers null and its
// setter throws.
getter(Element.prototype, 'valueAsDate', function () {
  if (this === null || typeof this !== 'object' || !isInput(this)) return undefined;
  var kind = inputType(this);
  if ((DATE_KINDS as Record<string, boolean>)[kind] !== true) return null;
  var units = unitsOf(kind, controlValue(this));
  if (units === null) return null;
  // A `month` counts months since 1970, so its Date is the first day of
  // that month, not the millisecond after the epoch.
  return kind === 'month' ? new Date(Date.UTC(1970, units)) : new Date(units);
});
