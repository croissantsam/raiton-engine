// Dynamic pseudo-class conditions of the DOM interface helpers.
import { defaultActive, plainHas } from './core-types';
import type { Doc } from './core-types';
import { LISTED_FORM } from './tables-data';
import { STEP_TYPES } from './form-state';
import { windowState } from '../../../shared/window-state';
import type { El } from './focus-inert';
import { inputType, isDisabledControl, matchesFocus, shadowRootOf } from './focus-inert';
import {
  activeOf,
  checkedOf,
  focusVisibleOf,
  formOwner,
  headingLevelOf,
  languageCondition,
  selectorReadOnly,
} from './focus-helpers';
import { labeledControl, submitButton } from './links-activation';
import { POPOVER_OPEN } from './popovers-dialog';
import { controlValue, isInput } from './form-controls';
import { indeterminateOf } from './select-output';
import { directionalityOf, optionSelected } from './select-tables';
import {
  isMutableControl,
  isValidationCandidate,
  rangeOverflowOf,
  rangeUnderflowOf,
} from './validation-validity';
import { formValidationControls, isValidControl } from './validity-details-validation';

export function selectorValid(element: El) {
  var name = element.localName;
  if (name === 'form' || name === 'fieldset') {
    var controls =
      name === 'form'
        ? formValidationControls(element)
        : typeof element.querySelectorAll === 'function'
          ? element.querySelectorAll('button, input, object, output, select, textarea')
          : [];
    for (var index = 0; index < controls.length; index++) {
      var control = controls[index];
      if ((LISTED_FORM as Record<string, boolean>)[control!.localName] !== true) continue;
      if ((control as unknown as El).willValidate !== true) continue;
      if (isValidControl(control! as unknown as El) !== true) return false;
    }
    return true;
  }
  return isValidControl(element);
}

function validityApplies(element: El) {
  var name = element.localName;
  if (name === 'form' || name === 'fieldset') return true;
  if (name !== 'input' && name !== 'select' && name !== 'textarea') return false;
  return element['willValidate'] === true;
}

export function valueMatchesValid(element: El) {
  if (!validityApplies(element)) return false;
  return selectorValid(element);
}

export function valueMatchesInvalid(element: El) {
  if (!validityApplies(element)) return false;
  return !selectorValid(element);
}

var REQUIRED_INPUT_TYPES: Record<string, boolean> = {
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
  checkbox: true,
  radio: true,
  file: true,
};

function takesRequired(element: El) {
  var name = element.localName;
  if (name === 'select' || name === 'textarea') return true;
  if (name !== 'input') return false;
  return REQUIRED_INPUT_TYPES[inputType(element)] === true;
}

function rangeHasLimits(element: El) {
  if (!isInput(element) || !isValidationCandidate(element)) return false;
  if (!isMutableControl(element)) return false;
  var kind = inputType(element);
  if ((STEP_TYPES as Record<string, boolean>)[kind] !== true) return false;
  if (kind === 'range') return true;
  return plainHas(element, 'min') || plainHas(element, 'max');
}

var PLACEHOLDER_INPUT_TYPES: Record<string, boolean> = {
  text: true,
  search: true,
  url: true,
  tel: true,
  email: true,
  password: true,
  number: true,
};

function placeholderShown(element: El) {
  var name = element.localName;
  if (isDisabledControl(element)) return false;
  if (name === 'input') {
    if (PLACEHOLDER_INPUT_TYPES[inputType(element)] !== true) return false;
    return plainHas(element, 'placeholder') && controlValue(element) === '';
  }
  if (name === 'textarea') {
    return plainHas(element, 'placeholder') && controlValue(element) === '';
  }
  return false;
}

function isDefaultButton(element: El) {
  var form = formOwner(element);
  if (form === null || form === undefined || form.localName !== 'form') return false;
  var document_ = element.ownerDocument;
  if (
    document_ === null ||
    document_ === undefined ||
    typeof document_.querySelectorAll !== 'function'
  ) {
    return false;
  }
  var all = document_.querySelectorAll('button, input');
  for (var index = 0; index < all.length; index++) {
    var candidate = all[index] as unknown as El;
    if (submitButton(candidate) && formOwner(candidate) === form) return candidate === element;
  }
  return false;
}

function isDefaultControl(element: El) {
  var name = element.localName;
  if (name === 'option') return optionSelected(element);
  if (name === 'button') return submitButton(element) && isDefaultButton(element);
  if (name !== 'input') return false;
  var kind = inputType(element);
  if (kind === 'checkbox' || kind === 'radio') return plainHas(element, 'checked');
  if (kind === 'submit' || kind === 'image') return isDefaultButton(element);
  return false;
}

export function pseudoCondition(element: El, pseudo: unknown, argument: unknown) {
  if (pseudo === 'heading') {
    var noHeading = headingLevelOf(element);
    if (noHeading === null) return false;
    var wantedHeading = String(argument).trim();
    if (wantedHeading === '') return true;
    return Number(wantedHeading) === noHeading;
  }
  if (pseudo === 'active') return elementIsActive(element);
  if (pseudo === 'focus') {
    var document_ = element.ownerDocument;
    if (document_ === null || document_ === undefined) return false;
    var active = activeOf(document_ as unknown as Doc);
    if (!matchesFocus(element, active as unknown as El)) return false;
    if (element.localName === 'iframe' || element.localName === 'frame') {
      var child = (
        element as unknown as {
          contentDocument?: {
            activeElement?: El | null;
            body?: El | null;
            documentElement?: El | null;
          };
        }
      ).contentDocument;
      if (child !== null && child !== undefined) {
        var childActive = child.activeElement;
        if (
          childActive !== null &&
          childActive !== undefined &&
          childActive !== child.body &&
          childActive !== child.documentElement
        ) {
          return false;
        }
      }
    }
    return true;
  }
  if (pseudo === 'focus-within') {
    var owner = element.ownerDocument;
    if (owner === null || owner === undefined) return false;
    var focused = activeOf(owner as unknown as Doc) as unknown as El;
    if (focused === null || focused === undefined) return false;
    // With no focused element the document reports its default active
    // element, which does not make `:focus-within` match anything.
    if (focused === defaultActive(owner as unknown as Doc)) return false;
    return flatContains(element, focused);
  }
  if (pseudo === 'hover') {
    var hovered = hoverTargetOf(element.ownerDocument);
    return hovered !== null && hovered !== undefined && flatContains(element, hovered);
  }
  if (pseudo === 'focus-visible') return focusVisibleOf(element);
  if (pseudo === 'popover-open') return POPOVER_OPEN.has(element);
  if (pseudo === 'valid') return valueMatchesValid(element);
  if (pseudo === 'invalid') return valueMatchesInvalid(element);
  if (pseudo === 'user-valid' || pseudo === 'user-invalid') return false;
  if (pseudo === 'read-only') return selectorReadOnly(element);
  if (pseudo === 'read-write') return !selectorReadOnly(element);
  if (pseudo === 'indeterminate') {
    if (isInput(element)) return indeterminateOf(element);
    return element.localName === 'progress' && !plainHas(element, 'value');
  }
  if (pseudo === 'checked') {
    if (isInput(element)) {
      var checkedKind = inputType(element);
      return (checkedKind === 'checkbox' || checkedKind === 'radio') && checkedOf(element);
    }
    return element.localName === 'option' && optionSelected(element);
  }
  if (pseudo === 'default') return isDefaultControl(element);
  if (pseudo === 'required') return takesRequired(element) && plainHas(element, 'required');
  if (pseudo === 'optional') {
    var optionalName = element.localName;
    if (optionalName !== 'input' && optionalName !== 'select' && optionalName !== 'textarea') {
      return false;
    }
    return !(takesRequired(element) && plainHas(element, 'required'));
  }
  if (pseudo === 'in-range') {
    return rangeHasLimits(element) && !rangeUnderflowOf(element) && !rangeOverflowOf(element);
  }
  if (pseudo === 'out-of-range') {
    return rangeHasLimits(element) && (rangeUnderflowOf(element) || rangeOverflowOf(element));
  }
  if (pseudo === 'placeholder-shown') return placeholderShown(element);
  if (pseudo === 'lang') return languageCondition(element, argument);
  if (pseudo === 'dir') {
    var wanted = String(argument).trim().toLowerCase();
    return wanted === directionalityOf(element);
  }
  return false;
}

function hoverTargetOf(document_: Doc | null | undefined) {
  if (document_ === null || document_ === undefined) return null;
  var view = (document_ as unknown as { defaultView?: object | null }).defaultView;
  var root: object = view !== null && view !== undefined ? view : globalThis;
  try {
    var top = (root as unknown as { top?: object }).top;
    if (top !== null && top !== undefined && typeof top === 'object') root = top;
  } catch (error) {}
  var hovered = windowState(root)['hoverTarget'];
  return hovered === null || hovered === undefined ? null : (hovered as El);
}

// Whether `element` is an inclusive ancestor of `node` in the flat tree.
//
// A light child of a shadow host reaches the slot that assigns it, and a
// light child that no slot assigns leaves the flat tree. A shadow root
// reaches its host.
function flatContains(element: El, node: El): boolean {
  var current: El | null = node;
  var guard = 0;
  while (current !== null && current !== undefined && guard < 1024) {
    guard++;
    if (current === element) return true;
    var slot = current.assignedSlot as unknown as El | null | undefined;
    if (slot !== null && slot !== undefined) {
      current = slot;
      continue;
    }
    var parent = current.parentNode as unknown as El | null | undefined;
    if (parent === null || parent === undefined) return false;
    if (parent.nodeType === 11) {
      var host = parent['host'] as unknown as El | null | undefined;
      if (host === null || host === undefined) return false;
      current = host;
      continue;
    }
    if (parent.nodeType === 1 && shadowRootOf(parent) !== null) {
      return false;
    }
    current = parent;
  }
  return false;
}

// An element matches :active while a pointer presses it or its label, or
// while the spacebar holds down the focused element.
function elementIsActive(element: El) {
  var state = windowState(globalThis);
  var pointer = state['activePointerTarget'];
  if (pointer !== null && pointer !== undefined) {
    var current = pointer as El | null;
    while (current !== null && current !== undefined) {
      if (current === element) return true;
      if (current.nodeType !== 1) break;
      if (current.localName === 'label' && labeledControl(current) === element) return true;
      current = current.parentNode as unknown as El | null;
    }
  }
  var key = state['activeKeyTarget'];
  if (key === null || key === undefined || key !== element) return false;
  var document_ = element.ownerDocument;
  if (document_ === null || document_ === undefined) return false;
  return activeOf(document_ as unknown as Doc) === element;
}
