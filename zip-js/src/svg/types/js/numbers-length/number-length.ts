import { host as zipHost } from 'zip:host';
import {
  SVG_NS,
  TRIM,
  accessor,
  clampFloat,
  define,
  formatNumber,
  interfaceNamed,
  parseNumberWithUnit,
  toFloat,
  toUint16,
} from './helpers.ts';

export var SVGNumber = interfaceNamed('SVGNumber');
export interface NumberState {
  value: number;
  guard: unknown;
  onChange: unknown;
}
export var NUMBER_STATE = new WeakMap<object, NumberState>();

export function makeNumber(initial?: number) {
  var object = Object.create(SVGNumber.prototype);
  NUMBER_STATE.set(object, {
    value: initial === undefined ? 0 : initial,
    guard: null,
    onChange: null,
  });
  return object;
}
export function numberState(object: object): NumberState {
  var state = NUMBER_STATE.get(object);
  if (state === undefined) throw new TypeError('Illegal invocation');
  return state;
}

accessor(
  SVGNumber.prototype,
  'value',
  function () {
    return numberState(this).value;
  },
  function (value) {
    var state = numberState(this);
    var number = toFloat(value);
    if (typeof state.guard === 'function') state.guard();
    state.value = number;
    if (typeof state.onChange === 'function') state.onChange();
  },
);
(zipHost as unknown as Record<string, unknown>)['__zipSvgNumberRead'] = function (object: object) {
  return numberState(object).value;
};
(zipHost as unknown as Record<string, unknown>)['__zipSvgNumberWriteRaw'] = function (
  object: object,
  value: number,
) {
  numberState(object).value = value;
};
(zipHost as unknown as Record<string, unknown>)['__zipSvgNumberClone'] = function (object: object) {
  return makeNumber(numberState(object).value);
};
(zipHost as unknown as Record<string, unknown>)['__zipSvgNumberBind'] = function (
  object: object,
  guard: unknown,
  onChange: unknown,
) {
  var state = numberState(object);
  state.guard = guard;
  state.onChange = onChange;
};

// ----- Length units ----------------------------------------------------

export var LENGTH_UNITS: Record<string, { type: number; factor: number; suffix: string }> = {
  '': { type: 1, factor: 1, suffix: '' },
  '%': { type: 2, factor: 1, suffix: '%' },
  em: { type: 3, factor: 16, suffix: 'em' },
  ex: { type: 4, factor: 8, suffix: 'ex' },
  px: { type: 5, factor: 1, suffix: 'px' },
  cm: { type: 6, factor: 96 / 2.54, suffix: 'cm' },
  mm: { type: 7, factor: 96 / 25.4, suffix: 'mm' },
  in: { type: 8, factor: 96, suffix: 'in' },
  pt: { type: 9, factor: 96 / 72, suffix: 'pt' },
  pc: { type: 10, factor: 16, suffix: 'pc' },
  q: { type: 0, factor: 96 / 101.6, suffix: 'q' },
  cap: { type: 0, factor: 14, suffix: 'cap' },
  ch: { type: 0, factor: 8, suffix: 'ch' },
  ic: { type: 0, factor: 16, suffix: 'ic' },
  lh: { type: 0, factor: 19.2, suffix: 'lh' },
  rem: { type: 0, factor: 16, suffix: 'rem' },
  rlh: { type: 0, factor: 19.2, suffix: 'rlh' },
  vw: { type: 0, factor: 10.24, suffix: 'vw' },
  vh: { type: 0, factor: 7.68, suffix: 'vh' },
  vmin: { type: 0, factor: 7.68, suffix: 'vmin' },
  vmax: { type: 0, factor: 10.24, suffix: 'vmax' },
};

export function lengthUnitForType(
  type: number,
): { type: number; factor: number; suffix: string } | null {
  if (type === 0) return null;
  for (var unit in LENGTH_UNITS) {
    if (LENGTH_UNITS[unit]!.type === type) return LENGTH_UNITS[unit]!;
  }
  return null;
}

export function parseLength(text: unknown) {
  var parsed = parseNumberWithUnit(text);
  if (parsed === null) return null;
  var unit = LENGTH_UNITS[parsed.unit]!;
  if (unit === undefined) return null;
  return { unitType: unit.type, valueInSpecifiedUnits: parsed.value, suffix: unit.suffix };
}

export function lengthUnitFactor(state: LengthState, suffix: unknown): number {
  var key = suffix === undefined ? '' : String(suffix).toLowerCase();
  if (key === '' || key === 'px') return 1;
  if (key === 'cm' || key === 'mm' || key === 'in' || key === 'pt' || key === 'pc' || key === 'q') {
    return LENGTH_UNITS[key]!.factor;
  }
  var context = state.contextElement || state.element;
  if (typeof zipHost.__zipLengthFactor === 'function') {
    var dynamic = zipHost.__zipLengthFactor(key, context || null);
    if (dynamic !== null && dynamic !== undefined) return dynamic as number;
  }
  return LENGTH_UNITS[key]! === undefined ? 1 : LENGTH_UNITS[key]!.factor;
}

export function lengthText(state: LengthState): string {
  if (state.invalidText !== null && state.invalidText !== undefined) {
    return state.invalidText;
  }
  if (state.unitType === 0) {
    return formatNumber(state.valueInSpecifiedUnits) + (state.unitSuffix || '');
  }
  var unit = lengthUnitForType(state.unitType);
  if (unit === null) unit = LENGTH_UNITS['']!;
  return formatNumber(state.valueInSpecifiedUnits) + unit.suffix;
}

// ----- SVGLength -------------------------------------------------------

export var SVGLength = interfaceNamed('SVGLength');
export var LENGTH_STATE = new WeakMap();

export var LENGTH_CONSTANTS: Record<string, number> = {
  SVG_LENGTHTYPE_UNKNOWN: 0,
  SVG_LENGTHTYPE_NUMBER: 1,
  SVG_LENGTHTYPE_PERCENTAGE: 2,
  SVG_LENGTHTYPE_EMS: 3,
  SVG_LENGTHTYPE_EXS: 4,
  SVG_LENGTHTYPE_PX: 5,
  SVG_LENGTHTYPE_CM: 6,
  SVG_LENGTHTYPE_MM: 7,
  SVG_LENGTHTYPE_IN: 8,
  SVG_LENGTHTYPE_PT: 9,
  SVG_LENGTHTYPE_PC: 10,
};
for (var lengthConstant in LENGTH_CONSTANTS) {
  define(SVGLength, lengthConstant, LENGTH_CONSTANTS[lengthConstant]);
  define(SVGLength.prototype, lengthConstant, LENGTH_CONSTANTS[lengthConstant]);
}

export interface LengthState {
  unitType: number;
  valueInSpecifiedUnits: number;
  element: Element | null;
  attr: string;
  defaultText: string;
  lastRaw: string | null | undefined;
  guard: unknown;
  onChange: unknown;
  readOnly: boolean;
  contextElement: Element | null;
  contextAttr: string;
  unitSuffix: string;
  invalidText: string | null;
  animated?: boolean;
}
export function makeLength(initial?: {
  element?: Element | null;
  attr?: string;
  defaultText?: string;
  readOnly?: boolean;
  animated?: boolean;
  unitType?: number;
  valueInSpecifiedUnits?: number;
  suffix?: string;
  unitSuffix?: string;
  invalidText?: string | null;
}) {
  var object = Object.create(SVGLength.prototype);
  var state: LengthState = {
    unitType: 1,
    valueInSpecifiedUnits: 0,
    element: null,
    attr: null as unknown as string,
    defaultText: '0',
    lastRaw: undefined,
    guard: null,
    onChange: null,
    readOnly: false,
    contextElement: null,
    contextAttr: null as unknown as string,
    unitSuffix: '',
    invalidText: null,
  };
  if (initial && initial.element) {
    state.element = initial.element;
    state.attr = initial.attr as string;
    state.defaultText = initial.defaultText === undefined ? '0' : initial.defaultText;
    state.readOnly = initial.readOnly === true;
    state.animated = initial.animated === true;
    syncLength(state);
  } else if (initial) {
    state.unitType = initial.unitType!;
    state.valueInSpecifiedUnits = initial.valueInSpecifiedUnits!;
    var initialSuffix = initial.suffix !== undefined ? initial.suffix : initial.unitSuffix;
    state.unitSuffix =
      initialSuffix === undefined
        ? (lengthUnitForType(initial.unitType!) || LENGTH_UNITS['']!).suffix
        : initialSuffix;
    state.invalidText = initial.invalidText === undefined ? null : initial.invalidText;
  }
  LENGTH_STATE.set(object, state);
  return object;
}
export function lengthState(object: object): LengthState {
  var state = LENGTH_STATE.get(object);
  if (state === undefined) throw new TypeError('Illegal invocation');
  syncLength(state);
  return state;
}
export function animatedValue(element: Element | null, attr: string): string | null {
  var hook = zipHost.__zipSvgAnimatedValue;
  if (typeof hook !== 'function') return null;
  try {
    var value = hook(element, attr);
    if (value === null || value === undefined) return null;
    return String(value);
  } catch (error) {
    return null;
  }
}
export function syncLength(state: LengthState): void {
  if (state.element === null || state.element === undefined) return;
  var raw =
    state.animated === true
      ? (animatedValue(state.element, state.attr) ?? state.element.getAttribute(state.attr))
      : state.element.getAttribute(state.attr);
  if (raw === state.lastRaw) return;
  state.lastRaw = raw;
  if (raw !== null && raw !== undefined && /^var\(/i.test(String(raw).trim())) {
    state.unitType = 0;
    state.valueInSpecifiedUnits = 0;
    state.unitSuffix = '';
    state.invalidText = String(raw).trim();
    return;
  }
  state.invalidText = null;
  var parsed: { unitType: number; valueInSpecifiedUnits: number; suffix?: string } | null =
    raw === null ? null : parseLength(raw);
  if (
    parsed !== null &&
    parsed.valueInSpecifiedUnits < 0 &&
    (state.attr === 'r' ||
      state.attr === 'rx' ||
      state.attr === 'ry' ||
      state.attr === 'width' ||
      state.attr === 'height')
  ) {
    parsed = null;
  }
  if (parsed === null) parsed = parseLength(state.defaultText);
  if (parsed === null) parsed = { unitType: 1, valueInSpecifiedUnits: 0 };
  state.unitType = parsed.unitType;
  state.valueInSpecifiedUnits = parsed.valueInSpecifiedUnits;
  state.unitSuffix =
    parsed.suffix === undefined
      ? (lengthUnitForType(parsed.unitType) || LENGTH_UNITS['']!).suffix
      : parsed.suffix;
}
export function writeLength(state: LengthState): void {
  if (state.element === null || state.element === undefined) return;
  var text = lengthText(state);
  state.lastRaw = text;
  state.element.setAttribute(state.attr, text);
  state.lastRaw = undefined;
  syncLength(state);
}
export function guardLength(state: LengthState): void {
  if (state.readOnly) {
    throw new globalThis.DOMException('The length is read only.', 'NoModificationAllowedError');
  }
  if (typeof state.guard === 'function') state.guard();
}
export function changedLength(state: LengthState): void {
  writeLength(state);
  if (typeof state.onChange === 'function') state.onChange();
}
export function lengthAxis(attr: unknown): string {
  if (
    attr === 'x' ||
    attr === 'cx' ||
    attr === 'rx' ||
    attr === 'x1' ||
    attr === 'x2' ||
    attr === 'width' ||
    attr === 'dx' ||
    attr === 'textLength'
  ) {
    return 'width';
  }
  if (
    attr === 'y' ||
    attr === 'cy' ||
    attr === 'ry' ||
    attr === 'y1' ||
    attr === 'y2' ||
    attr === 'height' ||
    attr === 'dy'
  ) {
    return 'height';
  }
  return 'diagonal';
}
export function svgAncestor(element: Element | null): Element | null {
  var node = element;
  while (node !== null && node !== undefined && node.nodeType === 1) {
    if (node.namespaceURI === SVG_NS && node.localName === 'svg') return node;
    node = node.parentNode as Element | null;
  }
  return null;
}
export function viewportNumber(svg: Element, name: string, fallback: number): number {
  var raw = svg.getAttribute(name);
  if (raw === null || raw === undefined) return fallback;
  var text = String(raw).replace(TRIM, '');
  if (text === '') return fallback;
  var parsed = parseNumberWithUnit(text);
  if (parsed === null || parsed.value <= 0) return fallback;
  if (parsed.unit === '%') {
    var extent = name === 'width' ? globalThis.innerWidth || 1024 : globalThis.innerHeight || 768;
    return (parsed.value * extent) / 100;
  }
  return parsed.value;
}
export function percentBasis(state: LengthState): number {
  var contextElement = state.contextElement || state.element;
  var contextAttr = state.contextAttr || state.attr;
  if (!contextElement || !contextAttr) return 100;
  var svg = svgAncestor(contextElement);
  if (svg === null) return 100;
  var width = viewportNumber(svg, 'width', 300);
  var height = viewportNumber(svg, 'height', 150);
  var axis = lengthAxis(contextAttr);
  if (axis === 'width') return width;
  if (axis === 'height') return height;
  return Math.sqrt(width * width + height * height) / Math.sqrt(2);
}
export function lengthValue(state: LengthState): number {
  if (state.unitType === 2) {
    return clampFloat((state.valueInSpecifiedUnits * percentBasis(state)) / 100);
  }
  var suffix =
    state.unitType === 0
      ? state.unitSuffix || ''
      : (lengthUnitForType(state.unitType) || LENGTH_UNITS['']!).suffix;
  return clampFloat(state.valueInSpecifiedUnits * lengthUnitFactor(state, suffix));
}
export function requireLengthUnit(type: number): void {
  if (type < 1 || type > 10) {
    throw new globalThis.DOMException('Unsupported length unit type.', 'NotSupportedError');
  }
}

accessor(SVGLength.prototype, 'unitType', function () {
  return lengthState(this).unitType;
});
accessor(
  SVGLength.prototype,
  'value',
  function () {
    return lengthValue(lengthState(this));
  },
  function (value) {
    var state = lengthState(this);
    var number = toFloat(value);
    guardLength(state);
    if (state.unitType === 0 && state.invalidText !== null) {
      state.unitType = 1;
      state.unitSuffix = '';
    }
    var suffix =
      state.unitType === 0
        ? state.unitSuffix || ''
        : (lengthUnitForType(state.unitType) || LENGTH_UNITS['']!).suffix;
    state.invalidText = null;
    if (state.unitType === 2) {
      state.valueInSpecifiedUnits = clampFloat((number / percentBasis(state)) * 100);
    } else {
      state.valueInSpecifiedUnits = clampFloat(number / lengthUnitFactor(state, suffix));
    }
    changedLength(state);
  },
);
accessor(
  SVGLength.prototype,
  'valueInSpecifiedUnits',
  function () {
    return lengthState(this).valueInSpecifiedUnits;
  },
  function (value) {
    var state = lengthState(this);
    var number = toFloat(value);
    guardLength(state);
    state.invalidText = null;
    state.valueInSpecifiedUnits = number;
    changedLength(state);
  },
);
accessor(
  SVGLength.prototype,
  'valueAsString',
  function () {
    return lengthText(lengthState(this));
  },
  function (value) {
    var state = lengthState(this);
    var parsed = parseLength(value);
    if (parsed === null) {
      throw new globalThis.DOMException('Invalid length value.', 'SyntaxError');
    }
    guardLength(state);
    state.invalidText = null;
    state.unitType = parsed.unitType;
    state.valueInSpecifiedUnits = parsed.valueInSpecifiedUnits;
    state.unitSuffix =
      parsed.suffix === undefined
        ? (lengthUnitForType(parsed.unitType) || LENGTH_UNITS['']!).suffix
        : parsed.suffix;
    changedLength(state);
  },
);
define(SVGLength.prototype, 'newValueSpecifiedUnits', function (unitType, value) {
  var state = lengthState(this);
  if (arguments.length < 2) {
    throw new TypeError('newValueSpecifiedUnits needs 2 arguments.');
  }
  var type = toUint16(unitType);
  var number = toFloat(value);
  requireLengthUnit(type);
  guardLength(state);
  state.invalidText = null;
  state.unitType = type;
  state.valueInSpecifiedUnits = number;
  state.unitSuffix = (lengthUnitForType(type) || LENGTH_UNITS['']!).suffix;
  changedLength(state);
});
define(SVGLength.prototype, 'convertToSpecifiedUnits', function (unitType) {
  var state = lengthState(this);
  if (arguments.length < 1) {
    throw new TypeError('convertToSpecifiedUnits needs 1 argument.');
  }
  var type = toUint16(unitType);
  requireLengthUnit(type);
  guardLength(state);
  state.invalidText = null;
  var absolute = lengthValue(state);
  if (type === 2) {
    state.valueInSpecifiedUnits = clampFloat((absolute / percentBasis(state)) * 100);
    state.unitSuffix = '%';
  } else {
    var newUnit = lengthUnitForType(type) || LENGTH_UNITS['']!;
    state.unitSuffix = newUnit.suffix;
    state.valueInSpecifiedUnits = clampFloat(absolute / lengthUnitFactor(state, newUnit.suffix));
  }
  state.unitType = type;
  changedLength(state);
});
(globalThis as unknown as Record<string, unknown>)['__zipSvgLengthRead'] = function (
  object: object,
) {
  var state = lengthState(object);
  return {
    unitType: state.unitType,
    valueInSpecifiedUnits: state.valueInSpecifiedUnits,
    unitSuffix: state.unitSuffix,
    invalidText: state.invalidText,
  };
};
(zipHost as unknown as Record<string, unknown>)['__zipSvgLengthWriteRaw'] = function (
  object: object,
  raw: {
    unitType: number;
    valueInSpecifiedUnits: number;
    suffix?: string;
    unitSuffix?: string;
    invalidText?: string | null;
  },
) {
  var state = lengthState(object);
  state.unitType = raw.unitType;
  state.valueInSpecifiedUnits = raw.valueInSpecifiedUnits;
  var rawSuffix = raw.suffix !== undefined ? raw.suffix : raw.unitSuffix;
  state.unitSuffix =
    rawSuffix === undefined
      ? (lengthUnitForType(raw.unitType) || LENGTH_UNITS['']!).suffix
      : rawSuffix;
  state.invalidText = raw.invalidText === undefined ? null : raw.invalidText;
};
(zipHost as unknown as Record<string, unknown>)['__zipSvgLengthClone'] = function (object: object) {
  return makeLength(lengthState(object));
};
(zipHost as unknown as Record<string, unknown>)['__zipSvgLengthSetContext'] = function (
  object: object,
  element: Element | null | undefined,
  attr: string | null | undefined,
) {
  var state = LENGTH_STATE.get(object);
  if (state === undefined) return;
  state.contextElement = element || null;
  state.contextAttr = attr || (null as unknown as string);
};
(zipHost as unknown as Record<string, unknown>)['__zipSvgLengthBind'] = function (
  object: object,
  guard: unknown,
  onChange: unknown,
) {
  var state = lengthState(object);
  state.guard = guard;
  state.onChange = onChange;
};

// ----- Angle units -----------------------------------------------------

export interface AngleUnit {
  factor: number;
  suffix: string;
}
export interface AngleState {
  unitType: number;
  valueInSpecifiedUnits: number;
  element: Element | null;
  attr: string;
  defaultText: string;
  lastRaw: string | null | undefined;
  guard: unknown;
  onChange: unknown;
  animated?: boolean;
}
