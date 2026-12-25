import { host as zipHost } from 'zip:host';
import {
  accessor,
  clampFloat,
  define,
  formatNumber,
  interfaceNamed,
  parseNumberWithUnit,
  toFloat,
  toUint16,
} from './helpers.ts';
import { animatedValue } from './number-length.ts';
import type { AngleState, AngleUnit } from './number-length.ts';

export var ANGLE_UNITS: Record<number, AngleUnit> = {
  1: { factor: 1, suffix: '' },
  2: { factor: 1, suffix: 'deg' },
  3: { factor: 180 / Math.PI, suffix: 'rad' },
  4: { factor: 0.9, suffix: 'grad' },
  5: { factor: 360, suffix: 'turn' },
};
export var ANGLE_SUFFIX_TO_TYPE: Record<string, number> = {
  '': 1,
  deg: 2,
  rad: 3,
  grad: 4,
  turn: 5,
};

export function parseAngle(text: unknown) {
  var parsed = parseNumberWithUnit(text);
  if (parsed === null) return null;
  var type = ANGLE_SUFFIX_TO_TYPE[parsed.unit];
  if (type === undefined) return null;
  return { unitType: type, valueInSpecifiedUnits: parsed.value };
}
export function angleText(state: AngleState): string {
  var unit = ANGLE_UNITS[state.unitType]!;
  if (unit === undefined) unit = ANGLE_UNITS[1]!;
  return formatNumber(state.valueInSpecifiedUnits) + unit.suffix;
}

export var SVGAngle = interfaceNamed('SVGAngle');
export var ANGLE_STATE = new WeakMap();

export var ANGLE_CONSTANTS: Record<string, number> = {
  SVG_ANGLETYPE_UNKNOWN: 0,
  SVG_ANGLETYPE_UNSPECIFIED: 1,
  SVG_ANGLETYPE_DEG: 2,
  SVG_ANGLETYPE_RAD: 3,
  SVG_ANGLETYPE_GRAD: 4,
};
for (var angleConstant in ANGLE_CONSTANTS) {
  define(SVGAngle, angleConstant, ANGLE_CONSTANTS[angleConstant]);
  define(SVGAngle.prototype, angleConstant, ANGLE_CONSTANTS[angleConstant]);
}

export function makeAngle(initial?: {
  element?: Element | null;
  attr?: string;
  defaultText?: string;
  animated?: boolean;
  unitType?: number;
  valueInSpecifiedUnits?: number;
  readOnly?: boolean;
}) {
  var object = Object.create(SVGAngle.prototype);
  var state: AngleState = {
    unitType: 1,
    valueInSpecifiedUnits: 0,
    element: null,
    attr: null as unknown as string,
    defaultText: '0',
    lastRaw: undefined,
    guard: null,
    onChange: null,
  };
  if (initial && initial.element) {
    state.element = initial.element;
    state.attr = initial.attr as string;
    state.defaultText = initial.defaultText === undefined ? '0' : initial.defaultText;
    state.animated = initial.animated === true;
    syncAngle(state);
  } else if (initial) {
    state.unitType = initial.unitType!;
    state.valueInSpecifiedUnits = initial.valueInSpecifiedUnits!;
  }
  ANGLE_STATE.set(object, state);
  return object;
}
export function angleState(object: object): AngleState {
  var state = ANGLE_STATE.get(object);
  if (state === undefined) throw new TypeError('Illegal invocation');
  syncAngle(state);
  return state;
}
export function syncAngle(state: AngleState): void {
  if (state.element === null || state.element === undefined) return;
  var raw =
    state.animated === true
      ? (animatedValue(state.element, state.attr as string) ??
        state.element.getAttribute(state.attr as string))
      : state.element.getAttribute(state.attr as string);
  if (raw === state.lastRaw) return;
  state.lastRaw = raw;
  var parsed = raw === null ? null : parseAngle(raw as string);
  if (parsed === null) parsed = parseAngle(state.defaultText);
  if (parsed === null) parsed = { unitType: 1, valueInSpecifiedUnits: 0 };
  state.unitType = parsed.unitType;
  state.valueInSpecifiedUnits = parsed.valueInSpecifiedUnits;
}
export function writeAngle(state: AngleState): void {
  if (state.element === null || state.element === undefined) return;
  var text = angleText(state);
  state.lastRaw = text;
  state.element.setAttribute(state.attr as string, text);
}
export function angleValue(state: AngleState): number {
  var unit = ANGLE_UNITS[state.unitType]! || ANGLE_UNITS[1]!;
  return clampFloat(state.valueInSpecifiedUnits * unit.factor);
}
export function requireAngleUnit(type: number): void {
  if (type < 1 || type > 4) {
    throw new globalThis.DOMException('Unsupported angle unit type.', 'NotSupportedError');
  }
}

accessor(SVGAngle.prototype, 'unitType', function () {
  var type = angleState(this).unitType;
  return type === 5 ? 0 : type;
});
accessor(
  SVGAngle.prototype,
  'value',
  function () {
    return angleValue(angleState(this));
  },
  function (value) {
    var state = angleState(this);
    var number = toFloat(value);
    var unit = ANGLE_UNITS[state.unitType]! || ANGLE_UNITS[1]!;
    state.valueInSpecifiedUnits = clampFloat(number / unit.factor);
    writeAngle(state);
  },
);
accessor(
  SVGAngle.prototype,
  'valueInSpecifiedUnits',
  function () {
    return angleState(this).valueInSpecifiedUnits;
  },
  function (value) {
    var state = angleState(this);
    state.valueInSpecifiedUnits = toFloat(value);
    writeAngle(state);
  },
);
accessor(
  SVGAngle.prototype,
  'valueAsString',
  function () {
    return angleText(angleState(this));
  },
  function (value) {
    var state = angleState(this);
    var parsed = parseAngle(value);
    if (parsed === null) {
      throw new globalThis.DOMException('Invalid angle value.', 'SyntaxError');
    }
    state.unitType = parsed.unitType;
    state.valueInSpecifiedUnits = parsed.valueInSpecifiedUnits;
    writeAngle(state);
  },
);
define(SVGAngle.prototype, 'newValueSpecifiedUnits', function (unitType, value) {
  var state = angleState(this);
  if (arguments.length < 2) {
    throw new TypeError('newValueSpecifiedUnits needs 2 arguments.');
  }
  var type = toUint16(unitType);
  var number = toFloat(value);
  requireAngleUnit(type);
  state.unitType = type;
  state.valueInSpecifiedUnits = number;
  writeAngle(state);
});
define(SVGAngle.prototype, 'convertToSpecifiedUnits', function (unitType) {
  var state = angleState(this);
  if (arguments.length < 1) {
    throw new TypeError('convertToSpecifiedUnits needs 1 argument.');
  }
  var type = toUint16(unitType);
  requireAngleUnit(type);
  var oldUnit = ANGLE_UNITS[state.unitType]! || ANGLE_UNITS[1]!;
  var newUnit = ANGLE_UNITS[type]!;
  state.valueInSpecifiedUnits = clampFloat(
    (state.valueInSpecifiedUnits * oldUnit.factor) / newUnit.factor,
  );
  state.unitType = type;
  writeAngle(state);
});

// ----- SVGRect ---------------------------------------------------------

export var SVGRect = interfaceNamed('SVGRect');
export var RECT_STATE = new WeakMap();

export function makeRect(initial?: { x: number; y: number; width: number; height: number }) {
  var object = Object.create(SVGRect.prototype);
  RECT_STATE.set(object, initial || { x: 0, y: 0, width: 0, height: 0 });
  return object;
}
export function rectState(object: object): {
  x: number;
  y: number;
  width: number;
  height: number;
  [key: string]: number;
} {
  var state = RECT_STATE.get(object);
  if (state === undefined) throw new TypeError('Illegal invocation');
  return state;
}
['x', 'y', 'width', 'height'].forEach(function (name) {
  accessor(
    SVGRect.prototype,
    name,
    function () {
      return rectState(this)[name];
    },
    function (value) {
      rectState(this)[name] = toFloat(value);
    },
  );
});

// ----- SVGPoint --------------------------------------------------------

export var SVGPoint = interfaceNamed('SVGPoint');
export var POINT_STATE = new WeakMap();

export function makePoint(x: number | undefined, y: number | undefined) {
  var object = Object.create(SVGPoint.prototype);
  POINT_STATE.set(object, {
    x: x === undefined ? 0 : x,
    y: y === undefined ? 0 : y,
    guard: null,
    onChange: null,
  });
  return object;
}
export function pointState(object: object): {
  x: number;
  y: number;
  guard: unknown;
  onChange: unknown;
} {
  var state = POINT_STATE.get(object);
  if (state === undefined) throw new TypeError('Illegal invocation');
  return state;
}
export function changedPoint(state: { onChange: unknown }): void {
  if (typeof state.onChange === 'function') state.onChange();
}
accessor(
  SVGPoint.prototype,
  'x',
  function () {
    return pointState(this).x;
  },
  function (value) {
    var state = pointState(this);
    var number = toFloat(value);
    if (typeof state.guard === 'function') state.guard();
    state.x = number;
    changedPoint(state);
  },
);
accessor(
  SVGPoint.prototype,
  'y',
  function () {
    return pointState(this).y;
  },
  function (value) {
    var state = pointState(this);
    var number = toFloat(value);
    if (typeof state.guard === 'function') state.guard();
    state.y = number;
    changedPoint(state);
  },
);
(zipHost as unknown as Record<string, unknown>)['__zipSvgPointRead'] = function (object: object) {
  var state = pointState(object);
  return { x: state.x, y: state.y };
};
(zipHost as unknown as Record<string, unknown>)['__zipSvgPointWriteRaw'] = function (
  object: object,
  raw: { x: number; y: number },
) {
  var state = pointState(object);
  state.x = raw.x;
  state.y = raw.y;
};
(zipHost as unknown as Record<string, unknown>)['__zipSvgPointClone'] = function (object: object) {
  var state = pointState(object);
  return makePoint(state.x, state.y);
};
(zipHost as unknown as Record<string, unknown>)['__zipSvgPointBind'] = function (
  object: object,
  guard: unknown,
  onChange: unknown,
) {
  var state = pointState(object);
  state.guard = guard;
  state.onChange = onChange;
};

// ----- SVGMatrix -------------------------------------------------------
