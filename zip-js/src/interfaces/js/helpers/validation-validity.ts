// validation-validity module of the DOM interface helpers.
import { plainGet, plainHas } from './core-types';
import { FILES, VALUES, asciiLower } from './tables-data';
import {
  EMAIL_PATTERN,
  OPTION_SELECTED,
  OPTION_SELECTED_DIRTY,
  PATTERN_TYPES,
  SELECT_DEFAULTS,
  SELECT_NONE_STATE,
  STEP_TYPES,
  compilePattern,
  isValidFloat,
} from './form-state';
import {
  defaultStep,
  patternMismatchValue,
  stepBase,
  stepScale,
  unitsOf,
} from './validation-patterns';
import { stepError, unitsText } from './validity-state';
import { USER_MODIFIED } from './interfaces-core';
import type { El } from './focus-inert';
import { inputType, isDisabledControl } from './focus-inert';
import {
  CHECKED,
  INDETERMINATE,
  INDETERMINATE_DIRTY,
  buttonTypeOf,
  checkedOf,
  formOwner,
  getter,
  radioGroup,
  setter,
} from './focus-helpers';
import { controlValue, isInput, isTextControl, optionValue, storeValue } from './form-controls';
import {
  optionElements,
  recordSelectDefaults,
  selectDisplaySize,
  selectedOptionsFor,
  syncSelectedContent,
} from './select-tables';
import { resetOutput } from './select-output';

// The reset algorithm puts the text controls of a form back to their default
// values. The input checkedness and the file list go with them.
export function resetControls(form: El) {
  var document = form.ownerDocument;
  var controls: El[] = [];
  function visit(node: El | null | undefined) {
    if (node === null || node === undefined) return;
    if (
      node.nodeType === 1 &&
      node.localName !== null &&
      node.localName !== undefined &&
      (node.localName === 'input' ||
        node.localName === 'textarea' ||
        node.localName === 'select' ||
        node.localName === 'output') &&
      formOwner(node) === form
    ) {
      controls.push(node);
    }
    var record = (
      node as unknown as {
        __zipHostShadowRecord?: { root?: { childNodes?: ArrayLike<El> } };
      }
    ).__zipHostShadowRecord;
    if (record !== undefined && record.root !== undefined && record.root.childNodes !== undefined) {
      var shadowChildren = record.root.childNodes;
      for (var s = 0; s < shadowChildren.length; s += 1) visit(shadowChildren[s] as El);
    }
    var children = node.childNodes;
    if (children !== undefined && children !== null) {
      for (var index = 0; index < children.length; index += 1) visit(children[index] as El);
    }
  }
  if (form.isConnected === true && document !== null && document !== undefined) {
    visit(document as unknown as El);
  } else {
    visit(form);
  }
  for (var at = 0; at < controls.length; at++) {
    var control = controls[at]!;
    if (formOwner(control! as unknown as El) !== form) continue;
    if (control!.localName === 'select') {
      recordSelectDefaults(control! as unknown as El);
      var options = control!.querySelectorAll('option');
      var any = false;
      for (var option = 0; option < options.length; option++) {
        var selected = SELECT_DEFAULTS.get(options[option]!) === true;
        if (selected) {
          options[option]!.setAttribute('selected', '');
          any = true;
        } else {
          options[option]!.removeAttribute('selected');
        }
      }
      // A drop-down list with nothing selected selects its first option.
      if (any === false && (control as unknown as El).multiple !== true && options.length > 0) {
        options[0]!.setAttribute('selected', '');
      }
      for (var clear = 0; clear < options.length; clear++) {
        OPTION_SELECTED_DIRTY.delete(options[clear]!);
        OPTION_SELECTED.delete(options[clear]!);
      }
      SELECT_NONE_STATE.delete(control!);
      syncSelectedContent(control! as unknown as El);
      continue;
    }
    if (control!.localName === 'output') {
      resetOutput(control as unknown as El);
      continue;
    }
    VALUES.delete(control!);
    if (control!.localName === 'input') {
      CHECKED.delete(control! as unknown as El);
      FILES.delete(control!);
      INDETERMINATE_DIRTY.delete(control! as unknown as El);
      INDETERMINATE.delete(control! as unknown as El);
    }
  }
}

export function maxLengthOf(element: El) {
  var raw = plainGet(element, 'maxlength');
  if (raw === null) return -1;
  var match = /^[ \t\n\f\r]*(\d+)/.exec(String(raw));
  return match === null ? -1 : Number(match[1]);
}

export function tooLongOf(element: El) {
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
  var max = maxLengthOf(element);
  if (max < 0) return false;
  return Array.from(controlValue(element)).length > max;
}

export function limitedInsertion(
  element: El,
  value: string,
  start: number,
  end: number,
  data: string,
) {
  var max = maxLengthOf(element);
  if (max < 0) return data;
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
      return data;
    }
  }
  var allowed = max - (value.length - (end - start));
  if (allowed <= 0) return '';
  var out = '';
  var units = 0;
  for (var character of data) {
    if (units + character.length > allowed) break;
    out += character;
    units += character.length;
  }
  return out;
}

// The reflected attributes of a form control. Each accessor lives on
// `Element.prototype` and checks the tags that own the property, because a
// parsed element keeps that prototype.
export function booleanAttribute(
  name: string,
  attribute: string,
  tags: Record<string, boolean> | null,
) {
  getter(Element.prototype, name, function () {
    if (this === null || typeof this !== 'object') return undefined;
    if (tags !== null && tags![this.localName] !== true) return undefined;
    return this.hasAttribute(attribute);
  });
  setter(Element.prototype, name, function (value) {
    if (this === null || typeof this !== 'object') return;
    if (tags !== null && tags![this.localName] !== true) return;
    if (value) this.setAttribute(attribute, '');
    else this.removeAttribute(attribute);
  });
}

export function stringAttribute(
  name: string,
  attribute: string,
  tags: Record<string, boolean> | null,
  fallback: unknown,
) {
  getter(Element.prototype, name, function () {
    if (this === null || typeof this !== 'object') return undefined;
    if (tags !== null && tags![this.localName] !== true) return undefined;
    var value = this.getAttribute(attribute);
    return value === null ? fallback : String(value);
  });
  setter(Element.prototype, name, function (value) {
    if (this === null || typeof this !== 'object') return;
    if (tags !== null && tags![this.localName] !== true) return;
    this.setAttribute(attribute, String(value));
  });
}

export function lengthAttribute(
  name: string,
  attribute: string,
  tags: Record<string, boolean> | null,
) {
  getter(Element.prototype, name, function () {
    if (this === null || typeof this !== 'object') return undefined;
    if (tags![this.localName] !== true) return undefined;
    var value = this.getAttribute(attribute);
    if (value === null) return -1;
    var match = /^[ \t\n\f\r]*(\d+)/.exec(String(value));
    return match === null ? -1 : Number(match[1]);
  });
  setter(Element.prototype, name, function (value) {
    if (this === null || typeof this !== 'object') return;
    if (tags![this.localName] !== true) return;
    this.setAttribute(attribute, String(value));
  });
}

export function hasDatalistAncestor(element: El) {
  var node = element.parentNode;
  while (node !== null && node !== undefined) {
    if (node.localName === 'datalist') return true;
    node = node.parentNode;
  }
  return false;
}

export function isValidationCandidate(element: El) {
  var name = element.localName;
  if (name === 'input') {
    var kind = inputType(element);
    return kind !== 'hidden' && kind !== 'button' && kind !== 'reset';
  }
  if (name === 'button') return buttonTypeOf(element) === 'submit';
  return name === 'select' || name === 'textarea';
}

// A control is mutable when it is not disabled and not readonly. Every
// validity flag but customError is false for a control that is not mutable.
export function isMutableControl(element: El) {
  if (!isValidationCandidate(element)) return false;
  if (isDisabledControl(element)) return false;
  if (isTextControl(element) && plainHas(element, 'readonly')) return false;
  return true;
}

export function valueMissingOf(element: El) {
  if (!isValidationCandidate(element)) return false;
  var name = element.localName;
  if (name === 'input' && inputType(element) === 'checkbox') {
    return plainHas(element, 'required') && checkedOf(element) !== true;
  }
  if (name === 'input' && inputType(element) === 'file') {
    if (!plainHas(element, 'required')) return false;
    var chosen = FILES.get(element);
    return chosen === undefined || chosen.length === 0;
  }
  if (name === 'select') {
    if (!plainHas(element, 'required')) return false;
    var chosenOptions = selectedOptionsFor(element);
    if (chosenOptions.length === 0) return true;
    var allOptions = optionElements(element);
    if (allOptions.length === 0) return true;
    var placeholder: El | null = null;
    if (
      plainHas(element, 'multiple') !== true &&
      selectDisplaySize(element) === 1
    ) {
      var firstCandidate = allOptions[0]! as unknown as El;
      if (optionValue(firstCandidate) === '') {
        var owner = firstCandidate.parentNode as unknown as El | null;
        var inOptgroup = false;
        while (owner !== null && owner !== undefined && owner !== (element as unknown as El)) {
          if (owner.localName === 'optgroup') {
            inOptgroup = true;
            break;
          }
          owner = owner.parentNode as unknown as El | null;
        }
        if (!inOptgroup) placeholder = firstCandidate;
      }
    }
    return placeholder !== null && chosenOptions[0] === placeholder;
  }
  if (name === 'input' && inputType(element) === 'radio') {
    var radioName = plainGet(element, 'name');
    if (radioName === null || String(radioName) === '') return false;
    var group = radioGroup(element);
    var required = plainHas(element, 'required');
    for (var slot = 0; slot < group.length; slot++) {
      if (group[slot]!.hasAttribute('required')) required = true;
    }
    if (!required) return false;
    if (checkedOf(element)) return false;
    for (var member = 0; member < group.length; member++) {
      if (checkedOf(group[member] as unknown as El)) return false;
    }
    return true;
  }
  if (!isMutableControl(element)) return false;
  if (!plainHas(element, 'required')) return false;
  if (name === 'textarea') return controlValue(element) === '';
  if (name !== 'input') return false;
  return controlValue(element) === '';
}

export function typeMismatchOf(element: El) {
  if (!isValidationCandidate(element) || !isInput(element)) return false;
  var kind = inputType(element);
  if (kind !== 'email' && kind !== 'url') return false;
  var value = controlValue(element);
  if (value === '') return false;
  if (kind === 'email') {
    var text = value.trim();
    var parts = plainHas(element, 'multiple') ? text.split(',') : [text];
    for (var index = 0; index < parts.length; index++) {
      if (EMAIL_PATTERN.test(parts[index].trim()) === false) return true;
    }
    return false;
  }
  try {
    new URL(value.trim());
    return false;
  } catch (error) {
    return true;
  }
}

export function patternMismatchOf(element: El) {
  if (!isValidationCandidate(element) || !isInput(element)) return false;
  var kind = inputType(element);
  var pattern = plainGet(element, 'pattern');
  if (pattern === null) return false;
  var value = controlValue(element);
  if (value === '') return false;
  if (kind === 'email' && plainHas(element, 'multiple')) {
    var regexMultiple = compilePattern(pattern);
    if (regexMultiple === null) return false;
    var parts = value.split(',');
    for (var token = 0; token < parts.length; token++) {
      if (patternMismatchValue(pattern, regexMultiple, parts[token].trim())) return true;
    }
    return false;
  }
  if ((PATTERN_TYPES as Record<string, boolean>)[kind] !== true) return false;
  var regex = compilePattern(pattern);
  if (regex === null) return false;
  return patternMismatchValue(pattern, regex, value);
}

// The step of a field in the unit of its type, or null for `any`. An empty,
// negative or unparsable step attribute falls back to the default of the
// type, as the standard says.
export function stepSizeOf(element: El, kind: string) {
  var text = plainGet(element, 'step');
  if (text !== null) {
    var trimmed = String(text).trim();
    if (asciiLower(trimmed) === 'any') return null;
    if (isValidFloat(trimmed) && Number(trimmed) > 0) return Number(trimmed);
  }
  return defaultStep(kind);
}

// `stepUp` and `stepDown` share one algorithm: an empty value starts at the
// step base, a value below the minimum stays as it is, a value that is not
// aligned first moves to the nearest aligned value in the direction of the
// step, and the result clamps to the maximum or the minimum.
export function stepBy(element: El, count: number) {
  var kind = inputType(element);
  if ((STEP_TYPES as Record<string, boolean>)[kind] !== true) throw stepError();
  var step = stepSizeOf(element, kind);
  if (step === null) throw stepError();
  var minText = plainGet(element, 'min');
  var maxText = plainGet(element, 'max');
  var min = minText === null ? null : unitsOf(kind, String(minText));
  var max = maxText === null ? null : unitsOf(kind, String(maxText));
  if (min !== null && max !== null && min > max) return;
  var size = step * stepScale(kind);
  var base = stepBase(kind, minText);
  // An empty value steps from zero, not from the step base: a `stepDown`
  // with no minimum gives -1, and a minimum below zero clamps it.
  var current = unitsOf(kind, controlValue(element));
  if (current === null) current = 0;
  else if (min !== null && current < min) return;
  var target;
  var offset = current - base;
  var remainder = offset % size;
  if (Math.abs(remainder) > 1e-9) {
    target = count >= 0 ? current + (size - remainder) : current - remainder;
  } else {
    target = current + count * size;
  }
  if (max !== null && target > max) {
    target = base + Math.floor((max - base) / size) * size;
  }
  if (min !== null && target < min) {
    target = base + Math.ceil((min - base) / size) * size;
  }
  if (kind === 'number' || kind === 'range') {
    target = Number(target.toPrecision(15));
  }
  storeValue(element, unitsText(kind, target));
}

export function rangeOverflowOf(element: El) {
  if (!isValidationCandidate(element) || !isInput(element)) return false;
  var kind = inputType(element);
  if ((STEP_TYPES as Record<string, boolean>)[kind] !== true) return false;
  var maxText = plainGet(element, 'max');
  if (maxText === null) return false;
  var value = unitsOf(kind, controlValue(element));
  var max = unitsOf(kind, String(maxText));
  if (value === null || max === null) return false;
  var minText = plainGet(element, 'min');
  var min = minText === null ? null : unitsOf(kind, String(minText));
  if (min !== null && max < min) return value > max && value < min;
  return value > max;
}

export function rangeUnderflowOf(element: El) {
  if (!isValidationCandidate(element) || !isInput(element)) return false;
  var kind = inputType(element);
  if ((STEP_TYPES as Record<string, boolean>)[kind] !== true) return false;
  var minText = plainGet(element, 'min');
  if (minText === null) return false;
  var value = unitsOf(kind, controlValue(element));
  var min = unitsOf(kind, String(minText));
  if (value === null || min === null) return false;
  var maxText = plainGet(element, 'max');
  var max = maxText === null ? null : unitsOf(kind, String(maxText));
  if (max !== null && max < min) return value > max && value < min;
  return value < min;
}
