// form-controls module of the DOM interface helpers.
import { host as zipHost } from 'zip:host';
import type { Doc } from './core-types';
import { plainGet, plainHas } from './core-types';
import {
  AUTOCOMPLETE_TOKENS,
  CONTROL_SELECTIONS,
  EDIT_TEXT,
  FILES,
  FILE_LISTS,
  SELECTIONS,
  VALUES,
  asciiLower,
  normalizeNewlines,
} from './tables-data';
import {
  NON_SELECTABLE,
  OPTION_SELECTED,
  OPTION_SELECTED_DIRTY,
  SELECT_NOTIFIED,
  SELECT_PENDING,
  isValidFloat,
  parseTimeString,
  selectionKey,
  trustedEvent,
} from './form-state';
import { unitsOf } from './validation-patterns';
import { unitsText } from './validity-state';
import type { El } from './focus-inert';
import { inputType } from './focus-inert';
import { BAD_INPUT, FOCUS_VALUE, USER_EDIT, USER_MODIFIED } from './interfaces-core';
import { activeOf, getter, setter } from './focus-helpers';
import { formAttribute } from './forms-submit';

export function finishValueChange(element: El) {
  if (!isTextControl(element)) return;
  var edited = USER_EDIT.has(element);
  var before = FOCUS_VALUE.get(element);
  USER_EDIT.delete(element);
  FOCUS_VALUE.delete(element);
  if (edited && before !== undefined && controlValue(element) !== before) {
    element.dispatchEvent(
      trustedEvent('change', { bubbles: true, cancelable: false }) as unknown as Event,
    );
  }
}

export function formProperty(name: string, read: Function, write: Function) {
  getter(Element.prototype, name, function () {
    if (this.localName !== 'form') return undefined;
    return read(this);
  });
  setter(Element.prototype, name, function (value) {
    if (this.localName !== 'form') {
      Object.defineProperty(this, name, {
        value: value,
        writable: true,
        enumerable: true,
        configurable: true,
      });
      return;
    }
    write(this, value);
  });
}

export function formText(form: El, name: string) {
  var value = formAttribute(form, name);
  return value === null ? '' : value;
}

export function formEncoding(form: El) {
  var value = formAttribute(form, 'enctype');
  if (value === null) return 'application/x-www-form-urlencoded';
  var lower = value.toLowerCase();
  if (lower === 'multipart/form-data' || lower === 'text/plain') return lower;
  return 'application/x-www-form-urlencoded';
}

// `formAction` reflects `formaction` on a button and on an input. An absent or
// empty attribute gives the address of the document, and a relative value
// resolves against the base URL.
export function formActionControl(element: El) {
  return element.localName === 'button' || element.localName === 'input';
}

export function autocompleteOf(element: El) {
  var tag = element.localName;
  if (tag === 'input' && inputType(element) === 'hidden') return '';
  var raw = plainGet(element, 'autocomplete');
  if (raw === null) return tag === 'form' ? 'on' : '';
  var parts = String(raw)
    .toLowerCase()
    .split(/[\t\n\f\r ]+/);
  var tokens = [];
  for (var index = 0; index < parts.length; index += 1) {
    if (parts[index] !== '') tokens.push(parts[index]);
  }
  if (tokens.length === 0) return '';
  for (var at = 0; at < tokens.length; at += 1) {
    var token = tokens[at]!;
    if (token === 'on' || token === 'off') {
      if (tokens.length === 1) continue;
      return tag === 'form' ? 'on' : '';
    }
    if (token!.slice(0, 8) === 'section-' && token!.length > 8) continue;
    if (AUTOCOMPLETE_TOKENS[token] === true) continue;
    return tag === 'form' ? 'on' : '';
  }
  return tokens.join(' ');
}

export function fileListItem(list: El[]) {
  var items = FILE_LISTS.get(list);
  if (items === undefined) throw new TypeError('Illegal invocation');
  return items;
}

export function isInput(element: El) {
  return element !== null && typeof element === 'object' && element.localName === 'input';
}

export function isTextarea(element: El) {
  return element !== null && typeof element === 'object' && element.localName === 'textarea';
}

export function isTextControl(element: El) {
  return isInput(element) || isTextarea(element);
}

export function childTextContent(element: El) {
  var text = '';
  var children = element.childNodes;
  if (children === undefined || children === null) return text;
  for (var index = 0; index < children.length; index++) {
    var child = children[index];
    if (child !== null && child !== undefined && (child.nodeType === 3 || child.nodeType === 4)) {
      text += String((child as unknown as El)['data']);
    }
  }
  return text;
}

export function rangeBounds(element: El) {
  var minText = plainGet(element, 'min');
  var maxText = plainGet(element, 'max');
  var min = minText !== null && isValidFloat(String(minText)) ? Number(minText) : 0;
  var max = maxText !== null && isValidFloat(String(maxText)) ? Number(maxText) : 100;
  if (max < min) max = min;
  return { min: min, max: max };
}

export function colorSpaceOf(element: El) {
  var value = plainGet(element, 'colorspace');
  if (value === null) return 'limited-srgb';
  return asciiLower(String(value)) === 'display-p3' ? 'display-p3' : 'limited-srgb';
}

function trimAsciiWhitespace(text: string) {
  return text.replace(/^[\t\n\f\r ]+|[\t\n\f\r ]+$/g, '');
}

// The e-mail state converts the domain of each address to ASCII, as the URL
// host parser does, so an IDN domain holds its punycode form.
function asciiEmailDomain(token: string) {
  var at = token.lastIndexOf('@');
  if (at < 0) return token;
  var domain = token.slice(at + 1);
  if (domain === '') return token;
  var parseUrl = zipHost.__zipUrlParse;
  if (typeof parseUrl !== 'function') return token;
  var flat = parseUrl('http://' + domain + '/', null);
  if (typeof flat !== 'string') return token;
  var host = flat.split('\u0000')[6];
  if (typeof host !== 'string' || host === '') return token;
  return token.slice(0, at + 1) + host;
}

export function sanitizeInputValue(element: El, raw: unknown) {
  var kind = inputType(element);
  var text = String(raw);
  if (kind === 'text' || kind === 'search' || kind === 'tel' || kind === 'password') {
    return text.replace(/[\r\n]/g, '');
  }
  if (kind === 'url') {
    return text.replace(/[\r\n]/g, '').replace(/^[\t\n\f\r ]+|[\t\n\f\r ]+$/g, '');
  }
  if (kind === 'email') {
    var email = text.replace(/[\r\n]/g, '');
    if (plainHas(element, 'multiple')) {
      return email
        .split(',')
        .map(function (part) {
          return asciiEmailDomain(trimAsciiWhitespace(part));
        })
        .join(',');
    }
    return asciiEmailDomain(trimAsciiWhitespace(email));
  }
  if (kind === 'number') {
    return isValidFloat(text) ? text : '';
  }
  if (kind === 'range') {
    var bounds = rangeBounds(element);
    var stepText = plainGet(element, 'step');
    var step = 1;
    if (stepText !== null && String(stepText).trim() !== '') {
      var loweredStep = String(stepText)
        .trim()
        .replace(/[A-Z]/g, function (character) {
          return String.fromCharCode(character.charCodeAt(0) + 32);
        });
      if (loweredStep === 'any') {
        step = 0;
      } else if (isValidFloat(String(stepText)) && Number(stepText) > 0) {
        step = Number(stepText);
      }
    }
    var value = isValidFloat(text) ? Number(text) : bounds.min + (bounds.max - bounds.min) / 2;
    if (value < bounds.min) value = bounds.min;
    if (value > bounds.max) value = bounds.max;
    if (step > 0) {
      var lower = Math.floor((value - bounds.min) / step);
      var lowerValue = bounds.min + lower * step;
      var upperValue = lowerValue + step;
      var lowerDiff = Math.abs(value - lowerValue);
      var upperDiff = Math.abs(upperValue - value);
      if (
        upperValue <= bounds.max &&
        (upperDiff < lowerDiff || (upperDiff === lowerDiff && lowerDiff !== 0))
      ) {
        value = upperValue;
      } else {
        value = lowerValue;
      }
    }
    return String(Number(value.toFixed(10)));
  }
  if (kind === 'color') {
    // The color parser lives in the canvas bundle, which installs on first
    // canvas use. A color input needs it without a canvas, so start the
    // bundle here when the parser is not there yet.
    if (
      typeof zipHost.__zipParseColorValue !== 'function' &&
      typeof zipHost.__zipCanvasLazy === 'function'
    ) {
      zipHost.__zipCanvasLazy();
    }
    var parse = zipHost.__zipParseColorValue;
    var format = zipHost.__zipFormatInputColor;
    if (typeof parse === 'function' && typeof format === 'function') {
      var parsed = parse(text, null);
      if (parsed === null) parsed = { space: 'srgb', r: 0, g: 0, b: 0, a: 1 };
      return format(parsed, colorSpaceOf(element), plainHas(element, 'alpha'));
    }
    var color = text.toLowerCase();
    return /^#[0-9a-f]{6}$/.test(color) ? color : '#000000';
  }
  if (kind === 'time') return parseTimeString(text) === null ? '' : text;
  if (kind === 'date' || kind === 'month' || kind === 'week') {
    var units = unitsOf(kind, text);
    return units === null ? '' : unitsText(kind, units);
  }
  if (kind === 'datetime-local') {
    var local = unitsOf(kind, text);
    return local === null ? '' : unitsText(kind, local);
  }
  return text;
}

export function defaultValueOf(element: El) {
  if (isTextarea(element)) return childTextContent(element);
  var attribute = plainGet(element, 'value');
  return attribute === null ? '' : String(attribute);
}

export function controlValue(element: El) {
  if (isTextarea(element)) {
    var stored = VALUES.get(element);
    if (stored === undefined) return normalizeNewlines(childTextContent(element));
    return stored;
  }
  var kind = inputType(element);
  if (kind === 'file') return '';
  var value = VALUES.get(element);
  if (value === undefined) {
    var attribute = plainGet(element, 'value');
    if (attribute === null) {
      value = kind === 'checkbox' || kind === 'radio' ? 'on' : '';
    } else {
      value = String(attribute);
    }
  }
  return sanitizeInputValue(element, value);
}

export function selectionApplies(element: El) {
  if (isTextarea(element)) return true;
  if (!isInput(element)) return false;
  return (NON_SELECTABLE as Record<string, boolean>)[inputType(element)] !== true;
}

export function selectionOf(element: El) {
  var selection = SELECTIONS.get(element);
  if (selection === undefined) {
    return { start: 0, end: 0, direction: 'none' };
  }
  return selection;
}

export function storeSelection(element: El, start: number, end: number, direction: unknown) {
  var dir = direction === 'forward' || direction === 'backward' ? direction : 'none';
  SELECTIONS.set(element, { start: start, end: end, direction: dir });
}

export function editingText(element: El) {
  var raw = EDIT_TEXT.get(element);
  return raw === undefined ? controlValue(element) : raw;
}

// Stores the sanitized value of a user edit to an email control and keeps the
// raw text the user typed for the displayed value and the selection.
export function applyEmailEdit(element: El, raw: string) {
  EDIT_TEXT.set(element, raw);
  VALUES.set(element, sanitizeInputValue(element, raw));
  BAD_INPUT.delete(element);
  USER_EDIT.add(element);
  USER_MODIFIED.add(element);
}

// A number control keeps a raw editing text because its intermediate states
// ("1e", "1.") are not valid floating-point numbers yet. The value is empty
// while the raw text is invalid and badInput is set, except for a trailing
// decimal point, which the value ignores.
export function applyNumberEdit(element: El, raw: string) {
  EDIT_TEXT.set(element, raw);
  BAD_INPUT.delete(element);
  if (isValidFloat(raw)) {
    VALUES.set(element, raw);
  } else if (/^[+-]?\d+\.$/.test(raw)) {
    VALUES.set(element, raw.slice(0, -1));
  } else {
    VALUES.set(element, '');
    if (raw !== '') BAD_INPUT.add(element);
  }
  USER_EDIT.add(element);
  USER_MODIFIED.add(element);
}

// The text a number control accepts while the user types: a mantissa (digits,
// one optional point, an optional leading minus sign), or that mantissa with a
// digit and an exponent (e or E, one optional sign, digits). Anything else is
// a rejected key, as a second sign after the exponent letter is.
function numberTextAllowed(text: string) {
  // A valid floating-point number has no leading plus sign, so a leading '+'
  // key is rejected too.
  if (/^-?\d*\.?\d*$/.test(text)) return true;
  return /^-?(\d+\.?\d*|\.?\d+)[eE][+-]?\d*$/.test(text);
}

// Applies one key to the editing text of an email or number control: an arrow
// key moves the internal caret, Backspace and Delete remove text, and any other
// key inserts at the caret. A number control rejects a key that would break
// its number grammar and keeps its text and caret. The test harness typing
// simulation calls this through `userInputKey`.
export function userInputKey(element: El, key: unknown) {
  if (element === null || typeof element !== 'object' || !isInput(element)) return;
  var kind = inputType(element);
  if (kind !== 'number' && kind !== 'email') return;
  var text = String(key);
  if (text === '') return;
  var raw = editingText(element);
  var selection = CONTROL_SELECTIONS.get(element);
  var start = selection === undefined ? raw.length : selection.start;
  var end = selection === undefined ? raw.length : selection.end;
  if (start > raw.length) start = raw.length;
  if (end > raw.length) end = raw.length;
  if (end < start) end = start;
  var nextStart = start;
  var nextEnd = end;
  var next = raw;
  if (text === '\uE012') {
    nextStart = start === end ? Math.max(0, start - 1) : start;
    nextEnd = nextStart;
  } else if (text === '\uE014') {
    nextStart = start === end ? Math.min(raw.length, end + 1) : end;
    nextEnd = nextStart;
  } else if (text === '\uE003') {
    var from = start === end ? Math.max(0, start - 1) : start;
    next = raw.slice(0, from) + raw.slice(end);
    nextStart = from;
    nextEnd = from;
  } else if (text === '\uE017') {
    var to = start === end ? Math.min(raw.length, end + 1) : end;
    next = raw.slice(0, start) + raw.slice(to);
    nextStart = start;
    nextEnd = start;
  } else {
    var code = text.charCodeAt(0);
    if (code >= 0xe000 && code <= 0xf8ff) return;
    var candidate = raw.slice(0, start) + text + raw.slice(end);
    if (kind === 'number' && numberTextAllowed(candidate) === false) return;
    next = candidate;
    nextStart = start + text.length;
    nextEnd = nextStart;
  }
  CONTROL_SELECTIONS.set(element, { start: nextStart, end: nextEnd });
  if (next === raw) return;
  if (kind === 'number') applyNumberEdit(element, next);
  else applyEmailEdit(element, next);
}

// The text of the realm selection when the focused element is a text control:
// `getSelection().toString()` answers the selected text of a focused control.
zipHost.__zipControlSelectionText = function () {
  var document = globalThis.document;
  if (document === null || document === undefined) return null;
  var active = activeOf(document as unknown as Doc) as unknown as El | null | undefined;
  if (active === null || active === undefined || isTextControl(active) === false) return null;
  var raw = editingText(active);
  var selection = CONTROL_SELECTIONS.get(active);
  if (selection === undefined) {
    if (selectionApplies(active) === false) return '';
    selection = selectionOf(active);
  }
  var start = Math.max(0, Math.min(selection.start, raw.length));
  var end = Math.max(start, Math.min(selection.end, raw.length));
  return raw.slice(start, end);
} as unknown as (...args: unknown[]) => unknown;

// Returns the editing text of a control for the `userInputText` hook.
export function userInputText(element: El) {
  return editingText(element);
}

export function storeValue(element: El, text: string) {
  BAD_INPUT.delete(element);
  EDIT_TEXT.delete(element);
  CONTROL_SELECTIONS.delete(element);
  if (isInput(element) && inputType(element) === 'file') {
    text = String(text);
    if (String(text) !== '') {
      throw new DOMException(
        'The input element accepts a filename, which may only be programmatically set to the empty string',
        'InvalidStateError',
      );
    }
    VALUES.delete(element);
    FILES.delete(element);
    SELECTIONS.delete(element);
    return;
  }
  var previous = controlValue(element);
  var next = isTextarea(element) ? normalizeNewlines(text) : sanitizeInputValue(element, text);
  VALUES.set(element, next);
  if (selectionApplies(element) && next !== previous) {
    SELECTIONS.set(element, {
      start: (next as string).length,
      end: (next as string).length,
      direction: 'none',
    });
  }
}

export function queueSelectEvent(element: El, before: El | null) {
  var after = selectionOf(element);
  if (
    before!['start'] === after.start &&
    before!['end'] === after.end &&
    before!['direction'] === after.direction
  ) {
    return;
  }
  if (SELECT_PENDING.get(element) === true) return;
  SELECT_PENDING.set(element, true);
  if (typeof globalThis.setTimeout !== 'function') return;
  globalThis.setTimeout(function () {
    SELECT_PENDING.set(element, false);
    var current = selectionOf(element);
    var key = selectionKey(current);
    if (SELECT_NOTIFIED.get(element) === key) return;
    SELECT_NOTIFIED.set(element, key);
    element.dispatchEvent(
      trustedEvent('select', { bubbles: true, cancelable: false }) as unknown as Event,
    );
  }, 0);
}

// A parsed element keeps `Element.prototype` and not the prototype of its
// interface, so the accessors of a form control live there and check the tag.
export function htmlAwareText(node: El) {
  var text = '';
  var children = node.childNodes;
  if (children === null || children === undefined) return text;
  for (var index = 0; index < children.length; index++) {
    var child = children[index];
    if (child!.nodeType === 3 || child!.nodeType === 4) {
      text += String(
        (child as unknown as El)!['data'] === undefined
          ? child!.nodeValue
          : (child as unknown as El)!['data'],
      );
      continue;
    }
    if (child!.nodeType !== 1) continue;
    var local = String((child as unknown as El)!.localName || '').toLowerCase();
    var namespace = (child as unknown as El)!.namespaceURI;
    var htmlOrSvg =
      namespace === 'http://www.w3.org/1999/xhtml' || namespace === 'http://www.w3.org/2000/svg';
    if (htmlOrSvg && local === 'script') continue;
    if (namespace === 'http://www.w3.org/1999/xhtml' && local === 'img') continue;
    text += htmlAwareText(child! as unknown as El);
  }
  return text;
}

export function optionTextOf(option: El) {
  var text = htmlAwareText(option);
  return String(text)
    .replace(/[\t\n\f\r ]+/g, ' ')
    .replace(/^ /, '')
    .replace(/ $/, '');
}

export function optionValue(option: El) {
  var value = plainGet(option, 'value');
  if (value !== null) return String(value);
  return optionTextOf(option);
}

export function optionExplicitSelected(option: El) {
  if (OPTION_SELECTED_DIRTY.has(option)) {
    return OPTION_SELECTED.get(option) === true;
  }
  return plainHas(option, 'selected');
}
