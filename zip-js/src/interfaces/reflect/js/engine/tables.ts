import { host as zipHost } from 'zip:host';
export interface ReflectSpec {
  t: string;
  a?: string | undefined;
  fb?: number | undefined;
  d?: unknown;
  k?: string[] | undefined;
  i?: string | null | undefined;
  nc?: Record<string, string | null> | undefined;
  q?: number | undefined;
  lo?: number | undefined;
  hi?: number | undefined;
  c?: number | undefined;
}
export interface ReflectElement {
  nodeType?: number;
  localName?: string;
  namespaceURI?: string | null;
  ownerDocument?: (Document & { __zipCSPHasHeaderPolicy?: boolean }) | null;
  getAttribute?: (name: string) => string | null;
  parentNode?: ReflectElement | null;
}
export type ReflectRow = Record<string, ReflectSpec | string>;
export var TABLE = zipHost.__zipReflectTable as unknown as Record<string, ReflectRow>;
delete (zipHost as unknown as { __zipReflectTable?: unknown }).__zipReflectTable;

// The hidden attribute bridges of `attrs`: a reflected write never calls a
// page method, so an overridden `getAttribute` or `setAttribute` has no
// effect on the value, and every write still reaches the observers.
export var attrGet = zipHost.__zipAttributeGet as unknown as (
  element: ReflectElement,
  name: string,
  flag: boolean,
) => string | null | undefined;
export var attrGetNS = zipHost.__zipGetAttributeNS as unknown as (
  element: ReflectElement,
  ns: string,
  name: string,
) => string | null | undefined;
export var attrSet = zipHost.__zipAttributeSet as unknown as (
  element: ReflectElement,
  attr: string,
  text: string,
) => void;
export var reflectBaseAttrSet = attrSet;
export var attrRemove = zipHost.__zipAttributeRemove as unknown as (
  element: ReflectElement,
  attr: string,
  flag: boolean,
) => void;
export function writeReflected(element: ReflectElement, attr: string, text: string): void {
  reflectBaseAttrSet(element, attr, text);
  if (typeof zipHost.__zipStyleAttributeSet === 'function') {
    try {
      (
        zipHost.__zipStyleAttributeSet as unknown as (
          e: ReflectElement,
          a: string,
          t: string,
        ) => void
      )(element, attr, text);
    } catch (error) {}
  }
}

export function getAttr(element: ReflectElement, name: string): string | null {
  // A reflected HTML attribute is the null-namespace one, for the same
  // reason a namespaced `style` or `slot` stays out of the HTML property.
  var value =
    typeof attrGetNS === 'function' ? attrGetNS(element, '', name) : attrGet(element, name, false);
  return value === undefined ? null : value;
}

export var XHTML = 'http://www.w3.org/1999/xhtml';
export var MAX_INT = 2147483647;
export var MIN_INT = -2147483648;

// The attributes every HTML element reflects.
export var COMMON: Record<string, ReflectSpec | string> = {
  title: 's',
  lang: 's',
  dir: { t: 'e', k: ['ltr', 'rtl', 'auto'] },
  className: { t: 's', a: 'class' },
  autofocus: 'b',
  hidden: 'b',
  inert: 'b',
  accessKey: { t: 's', a: 'accesskey' },
  tabIndex: { t: 'i', d: -1 },
  virtualKeyboardPolicy: { t: 'e', k: ['auto', 'manual'] },
};
// ARIA reflection: an enumerated attribute of the tentative ARIA model,
// and the nullable strings of the rest of the ARIA state.
export var ARIA: Record<string, ReflectSpec> = {
  role: { t: 'S', a: 'role' },
  ariaAtomic: {
    t: 'e',
    d: null,
    k: ['true', 'false'],
    i: 'false',
    nc: { '': 'false' },
    q: 1,
    a: 'aria-atomic',
  },
  ariaAutoComplete: {
    t: 'e',
    d: 'none',
    k: ['inline', 'list', 'both', 'none'],
    i: 'none',
    q: 1,
    a: 'aria-autocomplete',
  },
  ariaBrailleLabel: { t: 'S', a: 'aria-braillelabel' },
  ariaBrailleRoleDescription: { t: 'S', a: 'aria-brailleroledescription' },
  ariaBusy: {
    t: 'e',
    d: 'false',
    k: ['true', 'false'],
    i: 'false',
    nc: { '': 'false' },
    q: 1,
    a: 'aria-busy',
  },
  ariaChecked: {
    t: 'e',
    d: null,
    k: ['true', 'false', 'mixed'],
    i: null,
    nc: { '': null },
    q: 1,
    a: 'aria-checked',
  },
  ariaColCount: { t: 'S', a: 'aria-colcount' },
  ariaColIndex: { t: 'S', a: 'aria-colindex' },
  ariaColIndexText: { t: 'S', a: 'aria-colindextext' },
  ariaColSpan: { t: 'S', a: 'aria-colspan' },
  ariaCurrent: {
    t: 'e',
    d: 'false',
    k: ['page', 'step', 'location', 'date', 'time', 'true', 'false'],
    i: 'true',
    nc: { '': 'false' },
    q: 1,
    a: 'aria-current',
  },
  ariaDescription: { t: 'S', a: 'aria-description' },
  ariaDisabled: {
    t: 'e',
    d: 'false',
    k: ['true', 'false'],
    i: 'false',
    nc: { '': 'false' },
    q: 1,
    a: 'aria-disabled',
  },
  ariaExpanded: {
    t: 'e',
    d: null,
    k: ['true', 'false'],
    i: null,
    nc: { '': null },
    q: 1,
    a: 'aria-expanded',
  },
  ariaHasPopup: {
    t: 'e',
    d: null,
    k: ['true', 'false', 'menu', 'dialog', 'listbox', 'tree', 'grid'],
    i: 'false',
    q: 1,
    a: 'aria-haspopup',
  },
  ariaHidden: {
    t: 'e',
    d: 'false',
    k: ['true', 'false'],
    i: 'false',
    nc: { '': 'false' },
    q: 1,
    a: 'aria-hidden',
  },
  ariaInvalid: {
    t: 'e',
    d: 'false',
    k: ['true', 'false', 'spelling', 'grammar'],
    i: 'true',
    nc: { '': 'false' },
    q: 1,
    a: 'aria-invalid',
  },
  ariaKeyShortcuts: { t: 'S', a: 'aria-keyshortcuts' },
  ariaLabel: { t: 'S', a: 'aria-label' },
  ariaLevel: { t: 'S', a: 'aria-level' },
  ariaLive: {
    t: 'e',
    d: 'off',
    k: ['polite', 'assertive', 'off'],
    i: 'off',
    q: 1,
    a: 'aria-live',
  },
  ariaModal: {
    t: 'e',
    d: 'false',
    k: ['true', 'false'],
    i: 'false',
    nc: { '': 'false' },
    q: 1,
    a: 'aria-modal',
  },
  ariaMultiLine: {
    t: 'e',
    d: 'false',
    k: ['true', 'false'],
    i: 'false',
    nc: { '': 'false' },
    q: 1,
    a: 'aria-multiline',
  },
  ariaMultiSelectable: {
    t: 'e',
    d: 'false',
    k: ['true', 'false'],
    i: 'false',
    nc: { '': 'false' },
    q: 1,
    a: 'aria-multiselectable',
  },
  ariaOrientation: {
    t: 'e',
    d: null,
    k: ['horizontal', 'vertical'],
    i: null,
    nc: { '': null },
    q: 1,
    a: 'aria-orientation',
  },
  ariaPlaceholder: { t: 'S', a: 'aria-placeholder' },
  ariaPosInSet: { t: 'S', a: 'aria-posinset' },
  ariaPressed: {
    t: 'e',
    d: null,
    k: ['true', 'false', 'mixed'],
    i: null,
    nc: { '': null },
    q: 1,
    a: 'aria-pressed',
  },
  ariaReadOnly: {
    t: 'e',
    d: 'false',
    k: ['true', 'false'],
    i: 'false',
    nc: { '': 'false' },
    q: 1,
    a: 'aria-readonly',
  },
  ariaRelevant: { t: 'S', a: 'aria-relevant' },
  ariaRequired: {
    t: 'e',
    d: 'false',
    k: ['true', 'false'],
    i: 'false',
    nc: { '': 'false' },
    q: 1,
    a: 'aria-required',
  },
  ariaRoleDescription: { t: 'S', a: 'aria-roledescription' },
  ariaRowCount: { t: 'S', a: 'aria-rowcount' },
  ariaRowIndex: { t: 'S', a: 'aria-rowindex' },
  ariaRowIndexText: { t: 'S', a: 'aria-rowindextext' },
  ariaRowSpan: { t: 'S', a: 'aria-rowspan' },
  ariaSelected: {
    t: 'e',
    d: null,
    k: ['true', 'false'],
    i: null,
    nc: { '': null },
    q: 1,
    a: 'aria-selected',
  },
  ariaSetSize: { t: 'S', a: 'aria-setsize' },
  ariaSort: {
    t: 'e',
    d: 'none',
    k: ['ascending', 'descending', 'other', 'none'],
    i: 'none',
    q: 1,
    a: 'aria-sort',
  },
  ariaValueMax: { t: 'S', a: 'aria-valuemax' },
  ariaValueMin: { t: 'S', a: 'aria-valuemin' },
  ariaValueNow: { t: 'S', a: 'aria-valuenow' },
  ariaValueText: { t: 'S', a: 'aria-valuetext' },
};
for (var ariaName in ARIA) COMMON[ariaName] = ARIA[ariaName]!;
for (var tagName in TABLE) {
  var row = TABLE[tagName]!;
  for (var commonName in COMMON) {
    if (row[commonName] === undefined) row[commonName] = COMMON[commonName]!;
  }
}
// `form.action` and `formAction` of a button or an input report the URL of
// the document when the attribute is absent or empty.
TABLE['form']!['action'] = { t: 'u', fb: 1 };
TABLE['input']!['formAction'] = { t: 'u', fb: 1 };
TABLE['button']!['formAction'] = { t: 'u', fb: 1 };

export function asciiLower(text: string): string {
  return String(text).replace(/[A-Z]/g, function (character: string) {
    return String.fromCharCode(character.charCodeAt(0) + 32);
  });
}

// The rules for parsing signed integers. Zero carries no sign (`-0` reads as
// zero), as the standard says.
export function parseInteger(text: string): number | null {
  var input = String(text);
  var position = 0;
  var sign = 1;
  while (position < input.length && /^[ \t\n\f\r]$/.test(input.charAt(position))) {
    position++;
  }
  if (position >= input.length) return null;
  if (input.charAt(position) === '-') {
    sign = -1;
    position++;
  } else if (input.charAt(position) === '+') {
    position++;
  }
  if (position >= input.length || !/^[0-9]$/.test(input.charAt(position))) {
    return null;
  }
  var value = 0;
  while (position < input.length && /^[0-9]$/.test(input.charAt(position))) {
    value = value * 10 + (input.charCodeAt(position) - 48);
    position++;
  }
  if (value === 0) return 0;
  return sign * value;
}

export function parseNonnegative(text: string): number | null {
  var value = parseInteger(text);
  if (value === null || value < 0) return null;
  return value;
}

// The rules for parsing floating point numbers: ASCII whitespace, a sign, a
// mantissa and an optional exponent. A failure gives null.
export function parseFloating(text: string): number | null {
  var input = String(text);
  var position = 0;
  var value = 1;
  var divisor = 1;
  var exponent = 1;
  while (position < input.length && /^[ \t\n\f\r]$/.test(input.charAt(position))) {
    position++;
  }
  if (position >= input.length) return null;
  if (input.charAt(position) === '-') {
    value = -1;
    divisor = -1;
    position++;
  } else if (input.charAt(position) === '+') {
    position++;
  }
  if (position >= input.length) return null;
  if (
    input.charAt(position) === '.' &&
    position + 1 < input.length &&
    /^[0-9]$/.test(input.charAt(position + 1))
  ) {
    value = 0;
  } else if (!/^[0-9]$/.test(input.charAt(position))) {
    return null;
  } else {
    var whole = 0;
    while (position < input.length && /^[0-9]$/.test(input.charAt(position))) {
      whole = whole * 10 + (input.charCodeAt(position) - 48);
      position++;
    }
    value *= whole;
  }
  if (position < input.length && input.charAt(position) === '.') {
    position++;
    while (position < input.length && /^[0-9]$/.test(input.charAt(position))) {
      divisor *= 10;
      value += (input.charCodeAt(position) - 48) / divisor;
      position++;
    }
  }
  if (
    position < input.length &&
    (input.charAt(position) === 'e' || input.charAt(position) === 'E')
  ) {
    position++;
    if (position < input.length) {
      if (input.charAt(position) === '-') {
        exponent = -1;
        position++;
      } else if (input.charAt(position) === '+') {
        position++;
      }
      if (position < input.length && /^[0-9]$/.test(input.charAt(position))) {
        var digits = 0;
        while (position < input.length && /^[0-9]$/.test(input.charAt(position))) {
          digits = digits * 10 + (input.charCodeAt(position) - 48);
          position++;
        }
        exponent *= digits;
        value *= Math.pow(10, exponent);
      }
    }
  }
  if (!isFinite(value)) return null;
  if (value === 0) return 0;
  return value;
}

// The WebIDL conversion to a signed 32-bit integer.
export function toLong(value: unknown): number {
  var number = Number(value);
  if (!isFinite(number) || number !== number) return 0;
  number = number < 0 ? Math.ceil(number) : Math.floor(number);
  number = number % 4294967296;
  if (number >= 2147483648) number -= 4294967296;
  if (number < -2147483648) number += 4294967296;
  return number === 0 ? 0 : number;
}

// The WebIDL conversion to an unsigned 32-bit integer.
export function toUnsignedLong(value: unknown): number {
  var number = Number(value);
  if (number !== number || number === 0 || !isFinite(number)) return 0;
  number = number < 0 ? Math.ceil(number) : Math.floor(number);
  number = number % 4294967296;
  if (number < 0) number += 4294967296;
  return number;
}

export function documentBase(element: ReflectElement): string {
  var doc = element.ownerDocument;
  if (doc === null || doc === undefined) doc = globalThis.document;
  if (doc !== null && doc !== undefined) {
    try {
      if (typeof doc.baseURI === 'string' && doc.baseURI !== '') return doc.baseURI;
    } catch (error) {}
    try {
      if (typeof doc.URL === 'string' && doc.URL !== '') return doc.URL;
    } catch (error) {}
  }
  var location = globalThis.location;
  if (
    location !== null &&
    typeof location === 'object' &&
    typeof location.href === 'string' &&
    location.href !== ''
  ) {
    return location.href;
  }
  return 'about:blank';
}

export function documentUrl(element: ReflectElement): string {
  var doc = element.ownerDocument;
  if (doc === null || doc === undefined) doc = globalThis.document;
  if (doc !== null && doc !== undefined) {
    try {
      if (typeof doc.URL === 'string' && doc.URL !== '') return doc.URL;
    } catch (error) {}
  }
  return documentBase(element);
}

export function resolveValue(element: ReflectElement, text: string): string {
  var base = documentBase(element);
  try {
    if (typeof URL === 'function') return new URL(text, base).href;
  } catch (error) {}
  return text;
}

// The value of an enumerated attribute: the matching keyword in its
// canonical case, or the invalid value default mapped through `nonCanon`.
// The comparison is ASCII case-insensitive only, as the standard says.
export function enumValue(spec: ReflectSpec, text: string): string | null {
  var keywords = spec.k!;
  var lowered = asciiLower(text);
  var match: string | null = null;
  for (var index = 0; index < keywords.length; index++) {
    if (asciiLower(keywords[index]!) === lowered) {
      match = keywords[index]!;
      break;
    }
  }
  var result =
    match !== null ? match : spec.i !== undefined ? spec.i : spec.d !== undefined ? spec.d : '';
  if (result !== null && typeof result === 'object') {
    return keywords.length > 0 ? keywords[keywords.length - 1]! : '';
  }
  if (typeof result !== 'string') return null;
  if (spec.nc !== undefined && spec.nc !== null && spec.nc[result] !== undefined) {
    return spec.nc[result]!;
  }
  return result;
}
