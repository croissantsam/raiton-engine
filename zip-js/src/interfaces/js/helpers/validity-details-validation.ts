// Form validation state, controls and submission.
import { host as zipHost } from 'zip:host';
import { PARSER_FORMS, plainGet, rawProperty } from './core-types';
import { CUSTOM_ERRORS, LISTED_FORM, SUBMITTING, asciiLower } from './tables-data';
import { STEP_TYPES, isValidFloat, trustedEvent } from './form-state';
import { defaultStep, stepBase, stepScale, unitsOf } from './validation-patterns';
import { VALIDITY_OWNERS, VALIDITY_STATES, ValidityState, stepAligned } from './validity-state';
import type { El } from './focus-inert';
import { inputType } from './focus-inert';
import { BAD_INPUT, USER_MODIFIED } from './interfaces-core';
import { formOwner } from './focus-helpers';
import { submitButton } from './links-activation';
import { formValidates } from './forms-submit';
import { controlValue, isInput, isTextControl } from './form-controls';
import {
  isValidationCandidate,
  patternMismatchOf,
  rangeOverflowOf,
  rangeUnderflowOf,
  tooLongOf,
  typeMismatchOf,
  valueMissingOf,
} from './validation-validity';

export function submitFormFrom(form: El, submitter: El | null, trusted: boolean) {
  if (form === null || form === undefined || form.isConnected !== true) return;
  if (SUBMITTING.has(form)) return;
  SUBMITTING.add(form);
  try {
    if (formValidates(form, submitter) && checkElementValidity(form) !== true) {
      return;
    }
    var normalizedSubmitter =
      submitter !== null && submitter !== undefined && typeof submitter === 'object'
        ? submitter
        : null;
    var SubmitCtor = (globalThis as unknown as { SubmitEvent?: unknown }).SubmitEvent;
    var event: Event;
    if (typeof SubmitCtor === 'function') {
      event = new (SubmitCtor as new (type: string, init: Record<string, unknown>) => Event)(
        'submit',
        {
          bubbles: true,
          cancelable: true,
          composed: true,
          submitter: normalizedSubmitter,
        },
      );
    } else {
      event = trusted
        ? trustedEvent('submit', { bubbles: true, cancelable: true, composed: true })
        : new Event('submit', { bubbles: true, cancelable: true, composed: true });
      Object.defineProperty(event, 'submitter', {
        value: normalizedSubmitter,
        enumerable: true,
        configurable: true,
      });
    }
    var setupEvent = (
      zipHost as unknown as { __zipEventSetup?: unknown }
    ).__zipEventSetup;
    if (typeof setupEvent === 'function') {
      (setupEvent as (event: unknown, source: unknown, trusted: unknown) => void)(
        event,
        normalizedSubmitter,
        trusted,
      );
    }
    if (form.dispatchEvent(event as unknown as Event)) {
      var host = zipHost as unknown as { __zipDefaultSubmit?: boolean };
      if (trusted === true) host.__zipDefaultSubmit = true;
      try {
        zipHost.__zipFormSubmit(
          form,
          submitter === null || submitter === undefined ? null : submitter,
        );
      } finally {
        host.__zipDefaultSubmit = false;
      }
    }
  } finally {
    SUBMITTING.delete(form);
  }
}

export var requestSubmit = function (this: El, submitter: El | null) {
  if (this.localName !== 'form') {
    throw new TypeError('Illegal invocation');
  }
  if (submitter !== null && submitter !== undefined) {
    if (submitButton(submitter) !== true) {
      throw new TypeError(
        "Failed to execute 'requestSubmit': the submitter is not a submit button",
      );
    }
    if (formOwner(submitter) !== this) {
      throw new DOMException('The submitter is not owned by the form', 'NotFoundError');
    }
  }
  submitFormFrom(this, submitter === null || submitter === undefined ? null : submitter, false);
};

export function stepMismatchOf(element: El) {
  if (!isValidationCandidate(element) || !isInput(element)) return false;
  var kind = inputType(element);
  if ((STEP_TYPES as Record<string, boolean>)[kind] !== true) return false;
  var stepText = plainGet(element, 'step');
  if (stepText !== null && asciiLower(String(stepText).trim()) === 'any') return false;
  var valueText;
  var baseText;
  if (kind === 'number' || kind === 'range') {
    valueText = controlValue(element);
    if (valueText === '' || isValidFloat(valueText) === false) return false;
    var minText = plainGet(element, 'min');
    if (minText !== null && isValidFloat(String(minText).trim())) {
      baseText = String(minText).trim();
    } else {
      var baseAttribute = plainGet(element, 'value');
      baseText =
        baseAttribute !== null && isValidFloat(String(baseAttribute).trim())
          ? String(baseAttribute).trim()
          : '0';
    }
  } else {
    var value = unitsOf(kind, controlValue(element));
    if (value === null) return false;
    valueText = String(value);
    baseText = String(stepBase(kind, plainGet(element, 'min')));
  }
  var step: string | number = defaultStep(kind);
  if (stepText !== null && isValidFloat(String(stepText).trim())) {
    var parsed = Number(stepText);
    if (parsed > 0) step = (stepText as string).trim();
  }
  var aligned = stepAligned(valueText, baseText, String(step), stepScale(kind));
  if (aligned !== null) return !aligned;
  var number = Number(valueText);
  var stepSize = Number(step) * stepScale(kind);
  if (stepSize <= 0) return false;
  var remainder = (number - Number(baseText)) % stepSize;
  var tolerance = 1e-9 * Math.max(1, Math.abs(stepSize));
  return (
    Math.abs(remainder) > tolerance &&
    Math.abs(Math.abs(remainder) - Math.abs(stepSize)) > tolerance
  );
}

export function tooShortOf(element: El) {
  if (!isTextControl(element) || !USER_MODIFIED.has(element)) return false;
  if (isInput(element)) {
    var kind = inputType(element);
    if (
      kind !== 'text' &&
      kind !== 'search' &&
      kind !== 'url' &&
      kind !== 'tel' &&
      kind !== 'email' &&
      kind !== 'password'
    ) {
      return false;
    }
  }
  var raw = plainGet(element, 'minlength');
  if (raw === null) return false;
  var match = /^[ \t\n\f\r]*(\d+)/.exec(String(raw));
  if (match === null) return false;
  var value = controlValue(element);
  if (value === '') return false;
  return Array.from(value).length < Number(match[1]);
}

export function customErrorOf(element: El) {
  var message = CUSTOM_ERRORS.get(element);
  return message !== undefined && message !== '';
}

export function isValidControl(element: El) {
  return !(
    BAD_INPUT.has(element) ||
    valueMissingOf(element) ||
    typeMismatchOf(element) ||
    patternMismatchOf(element) ||
    tooLongOf(element) ||
    tooShortOf(element) ||
    rangeUnderflowOf(element) ||
    rangeOverflowOf(element) ||
    stepMismatchOf(element) ||
    customErrorOf(element)
  );
}

export function validityStateOf(element: El) {
  var state = VALIDITY_STATES.get(element);
  if (state === undefined) {
    state = Object.create(ValidityState.prototype);
    VALIDITY_STATES.set(element, state);
    VALIDITY_OWNERS.set(state, element);
  }
  return state;
}

export function fireInvalid(element: El) {
  element.dispatchEvent(new Event('invalid', { bubbles: false, cancelable: true }));
}

export function formValidationControls(form: El) {
  var controls: El[] = [];
  var document = form.ownerDocument;
  var root = document === null || document === undefined ? form : document;
  var found = [];
  if (typeof form.querySelectorAll === 'function') {
    var inside = form.querySelectorAll('button, fieldset, input, object, output, select, textarea');
    for (var index = 0; index < inside.length; index++) found.push(inside[index]);
  }
  if (typeof root.querySelectorAll === 'function' && root !== form) {
    var all = root.querySelectorAll('button, input, object, output, select, textarea');
    for (var extra = 0; extra < all.length; extra++) {
      if (found.indexOf(all[extra]) < 0) found.push(all[extra]);
    }
  }
  for (var item = 0; item < found.length; item++) {
    var element = found[item];
    if ((LISTED_FORM as Record<string, boolean>)[element!.localName!] !== true) continue;
    if (formOwner(element! as unknown as El) !== form) continue;
    if (controls.indexOf(element as unknown as El) < 0) controls.push(element as unknown as El);
  }
  return controls;
}

export function checkElementValidity(element: El) {
  if (element.localName === 'form') {
    var controls = formValidationControls(element);
    var valid = true;
    for (var index = 0; index < controls.length; index++) {
      var control = controls[index];
      if (control!.willValidate !== true) continue;
      if (control!.validity!.valid === false) {
        fireInvalid(control!);
        valid = false;
      }
    }
    return valid;
  }
  if ((LISTED_FORM as Record<string, boolean>)[element.localName] !== true) return true;
  if (element['willValidate'] !== true) return true;
  if (element['validity']!.valid === true) return true;
  fireInvalid(element);
  return false;
}

// A subtree move can change the form owner of the radios inside it. The
// checked ones clear the other checked radios of their new group.
export function resetParserFormOwner(node: El) {
  if (node === null || typeof node !== 'object') return;
  var name = rawProperty(node, 'localName');
  if (
    name === 'button' ||
    name === 'fieldset' ||
    name === 'img' ||
    name === 'input' ||
    name === 'object' ||
    name === 'output' ||
    name === 'select' ||
    name === 'textarea'
  ) {
    PARSER_FORMS.delete(node);
  }
  if (name === 'form') {
    PARSER_FORMS.forEach(function (owner, control) {
      if (owner === node) PARSER_FORMS.delete(control);
    });
  }
}

// A move keeps a parser association only when the control and its form stay
// on the same side of the moved subtree. An entry that crosses the boundary
// of the move is dropped.
export function resetMovedParserFormOwners(node: El) {
  if (node === null || typeof node !== 'object' || typeof node.contains !== 'function') return;
  var moved = node;
  PARSER_FORMS.forEach(function (owner, control) {
    var controlInside = moved.contains(control as unknown as Node);
    var ownerInside = moved.contains(owner as unknown as Node);
    if (controlInside !== ownerInside) PARSER_FORMS.delete(control);
  });
}
