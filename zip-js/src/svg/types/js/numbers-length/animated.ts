import { host as zipHost } from 'zip:host';
import {
  SVG_NS,
  accessor,
  formatNumber,
  interfaceNamed,
  parseInteger,
  parseNumber,
  toFloat,
} from './helpers.ts';
import { animatedValue, makeLength } from './number-length.ts';
import { makeAngle } from './angle-rect-point.ts';
import type { AnimatedOptions, AnimatedState } from './matrix-transform.ts';

// ----- Animated wrappers -----------------------------------------------

export var SVGAnimatedLength = interfaceNamed('SVGAnimatedLength');
export var SVGAnimatedNumber = interfaceNamed('SVGAnimatedNumber');
export var SVGAnimatedAngle = interfaceNamed('SVGAnimatedAngle');
export var SVGAnimatedString = interfaceNamed('SVGAnimatedString');
export var SVGAnimatedBoolean = interfaceNamed('SVGAnimatedBoolean');
export var SVGAnimatedInteger = interfaceNamed('SVGAnimatedInteger');
export var SVGAnimatedRect = interfaceNamed('SVGAnimatedRect');
export var SVGAnimatedEnumeration = interfaceNamed('SVGAnimatedEnumeration');
export var SVGAnimatedTransformList = interfaceNamed('SVGAnimatedTransformList');
export var SVGAnimatedLengthList = interfaceNamed('SVGAnimatedLengthList');
export var SVGAnimatedNumberList = interfaceNamed('SVGAnimatedNumberList');
export var SVGAnimatedPreserveAspectRatio = interfaceNamed('SVGAnimatedPreserveAspectRatio');

export var ANIMATED = new WeakMap<object, AnimatedState>();
export function animatedState(object: object): AnimatedState {
  var state = ANIMATED.get(object);
  if (state === undefined) throw new TypeError('Illegal invocation');
  return state;
}
export function makeAnimated(
  prototype: object,
  length: number,
  kind: string,
  element: Element,
  attr: string,
  options: AnimatedOptions,
) {
  var object = Object.create(prototype);
  var state: AnimatedState = {
    kind: kind,
    element: element,
    attr: attr,
    options: options || {},
    baseVal: null,
    animVal: null,
  };
  state.baseVal = makeBaseValue(state);
  state.animVal = makeAnimValue(state);
  ANIMATED.set(object, state);
  return object;
}
export function makeBaseValue(state: AnimatedState): unknown {
  if (state.kind === 'length') {
    return makeLength({
      element: state.element,
      attr: state.attr,
      defaultText: state.options.defaultValue || '0',
    });
  }
  if (state.kind === 'angle') {
    return makeAngle({
      element: state.element,
      attr: state.attr,
      defaultText: state.options.defaultValue || '0',
    });
  }
  return null;
}
export function makeAnimValue(state: AnimatedState): unknown {
  if (state.kind === 'length') {
    return makeLength({
      element: state.element,
      attr: state.attr,
      defaultText: state.options.defaultValue || '0',
      readOnly: true,
      animated: true,
    });
  }
  if (state.kind === 'angle') {
    return makeAngle({
      element: state.element,
      attr: state.attr,
      defaultText: state.options.defaultValue || '0',
      readOnly: true,
      animated: true,
    });
  }
  return null;
}
accessor(SVGAnimatedLength.prototype, 'baseVal', function () {
  return animatedState(this).baseVal;
});
accessor(SVGAnimatedLength.prototype, 'animVal', function () {
  var state = animatedState(this);
  return state.animVal === null ? state.baseVal : state.animVal;
});
accessor(SVGAnimatedAngle.prototype, 'baseVal', function () {
  return animatedState(this).baseVal;
});
accessor(SVGAnimatedAngle.prototype, 'animVal', function () {
  var state = animatedState(this);
  return state.animVal === null ? state.baseVal : state.animVal;
});

export function numberValue(state: AnimatedState): number {
  var raw = state.element.getAttribute(state.attr);
  var parsed = raw === null ? null : parseNumber(raw);
  if (parsed === null) return (state.options.defaultValue as unknown as number) || 0;
  return parsed;
}
export function animatedNumberValue(state: AnimatedState): number {
  var animated = animatedValue(state.element, state.attr);
  if (animated !== null) {
    var parsed = parseNumber(animated);
    if (parsed !== null) return parsed;
  }
  return numberValue(state);
}
export function pairRead(object: object, animated: boolean): unknown {
  var hook = zipHost.__zipSvgPairRead;
  if (typeof hook !== 'function') return undefined;
  return hook(object, animated);
}
export function pairWrite(object: object, value: unknown): boolean {
  var hook = zipHost.__zipSvgPairWrite;
  if (typeof hook !== 'function') return false;
  return hook(object, value) === true;
}
accessor(
  SVGAnimatedNumber.prototype,
  'baseVal',
  function () {
    var pair = pairRead(this, false);
    if (pair !== undefined) return pair;
    return numberValue(animatedState(this));
  },
  function (value) {
    if (pairWrite(this, value)) return;
    var state = animatedState(this);
    var number = toFloat(value);
    state.element.setAttribute(state.attr, formatNumber(number));
  },
);
accessor(SVGAnimatedNumber.prototype, 'animVal', function () {
  var pair = pairRead(this, true);
  if (pair !== undefined) return pair;
  return animatedNumberValue(animatedState(this));
});

export var XLINK_NS = 'http://www.w3.org/1999/xlink';
export function stringValue(state: AnimatedState): string {
  if (state.attr === 'href' && state.element.namespaceURI === SVG_NS) {
    var own =
      typeof state.element.getAttributeNS === 'function'
        ? state.element.getAttributeNS(null, 'href')
        : state.element.getAttribute('href');
    if (own !== null && own !== undefined) return String(own);
    var linked =
      typeof state.element.getAttributeNS === 'function'
        ? state.element.getAttributeNS(XLINK_NS, 'href')
        : null;
    return linked === null || linked === undefined ? '' : String(linked);
  }
  var raw = state.element.getAttribute(state.attr);
  return raw === null ? '' : String(raw);
}
export function writeString(state: AnimatedState, value: unknown): void {
  var text = String(value);
  if (state.attr === 'href' && state.element.namespaceURI === SVG_NS) {
    var hasOwn =
      typeof state.element.hasAttributeNS === 'function'
        ? state.element.hasAttributeNS(null, 'href')
        : state.element.hasAttribute('href');
    var hasXlink =
      typeof state.element.hasAttributeNS === 'function' &&
      state.element.hasAttributeNS(XLINK_NS, 'href');
    if (!hasOwn && hasXlink) {
      state.element.setAttributeNS(XLINK_NS, 'xlink:href', text);
    } else {
      state.element.setAttribute('href', text);
    }
    return;
  }
  state.element.setAttribute(state.attr, text);
}
accessor(
  SVGAnimatedString.prototype,
  'baseVal',
  function () {
    return stringValue(animatedState(this));
  },
  function (value) {
    writeString(animatedState(this), value);
  },
);
accessor(SVGAnimatedString.prototype, 'animVal', function () {
  var state = animatedState(this);
  var animated = animatedValue(state.element, state.attr);
  if (animated !== null) return animated;
  return stringValue(state);
});

export function booleanValue(state: AnimatedState): boolean {
  var raw = state.element.getAttribute(state.attr);
  if (raw === null) return false;
  return String(raw).toLowerCase() !== 'false';
}
export function animatedBooleanValue(state: AnimatedState): boolean {
  var animated = animatedValue(state.element, state.attr);
  if (animated !== null) return animated.toLowerCase() !== 'false';
  return booleanValue(state);
}
accessor(
  SVGAnimatedBoolean.prototype,
  'baseVal',
  function () {
    return booleanValue(animatedState(this));
  },
  function (value) {
    var state = animatedState(this);
    if (value) state.element.setAttribute(state.attr, 'true');
    else state.element.removeAttribute(state.attr);
  },
);
accessor(SVGAnimatedBoolean.prototype, 'animVal', function () {
  return animatedBooleanValue(animatedState(this));
});

export function integerValue(state: AnimatedState): number {
  var raw = state.element.getAttribute(state.attr);
  var parsed = raw === null ? null : parseInteger(raw);
  if (parsed === null) return (state.options.defaultValue as unknown as number) || 0;
  return parsed;
}
export function animatedIntegerValue(state: AnimatedState): number {
  var animated = animatedValue(state.element, state.attr);
  if (animated !== null) {
    var parsed = parseInteger(animated);
    if (parsed !== null) return parsed;
    var numeric = parseNumber(animated);
    if (numeric !== null) return Math.round(numeric);
  }
  return integerValue(state);
}
accessor(
  SVGAnimatedInteger.prototype,
  'baseVal',
  function () {
    var pair = pairRead(this, false);
    if (pair !== undefined) return pair;
    return integerValue(animatedState(this));
  },
  function (value) {
    if (pairWrite(this, value)) return;
    var state = animatedState(this);
    var number = Number(value);
    if (!Number.isFinite(number)) number = 0;
    state.element.setAttribute(state.attr, String(number | 0));
  },
);
accessor(SVGAnimatedInteger.prototype, 'animVal', function () {
  var pair = pairRead(this, true);
  if (pair !== undefined) return pair;
  return animatedIntegerValue(animatedState(this));
});

// The wrappers are created once per element and property, so reading a
// property twice returns the same object (WebIDL [SameObject]).
export var ELEMENT_VALUES = new WeakMap<object, Record<string, unknown>>();
export function cachedValue(element: object, key: string, make: () => unknown): unknown {
  var table = ELEMENT_VALUES.get(element);
  if (table === undefined) {
    table = Object.create(null) as Record<string, unknown>;
    ELEMENT_VALUES.set(element, table);
  }
  if (table[key] === undefined) table[key] = make();
  return table[key];
}
(zipHost as unknown as Record<string, unknown>)['__zipSvgAnimatedLength'] = function (
  element: Element,
  attr: string,
  defaultValue: string | undefined,
) {
  return cachedValue(element, 'length:' + attr + ':' + (defaultValue || '0'), function () {
    return makeAnimated(SVGAnimatedLength.prototype, 0, 'length', element, attr, {
      defaultValue: defaultValue as unknown as string,
    });
  });
};
(zipHost as unknown as Record<string, unknown>)['__zipSvgAnimatedAngle'] = function (
  element: Element,
  attr: string,
  defaultValue: string | undefined,
) {
  return cachedValue(element, 'angle:' + attr + ':' + (defaultValue || '0'), function () {
    return makeAnimated(SVGAnimatedAngle.prototype, 0, 'angle', element, attr, {
      defaultValue: defaultValue as unknown as string,
    });
  });
};
(zipHost as unknown as Record<string, unknown>)['__zipSvgAnimatedNumber'] = function (
  element: Element,
  attr: string,
  defaultValue: number | undefined,
) {
  return cachedValue(element, 'number:' + attr + ':' + (defaultValue || 0), function () {
    return makeAnimated(SVGAnimatedNumber.prototype, 0, 'number', element, attr, {
      defaultValue: defaultValue as unknown as string,
    });
  });
};
(zipHost as unknown as Record<string, unknown>)['__zipSvgAnimatedInteger'] = function (
  element: Element,
  attr: string,
  defaultValue: number | undefined,
) {
  return cachedValue(element, 'integer:' + attr + ':' + (defaultValue || 0), function () {
    return makeAnimated(SVGAnimatedInteger.prototype, 0, 'integer', element, attr, {
      defaultValue: defaultValue as unknown as string,
    });
  });
};
(zipHost as unknown as Record<string, unknown>)['__zipSvgAnimatedString'] = function (
  element: Element,
  attr: string,
) {
  return cachedValue(element, 'string:' + attr, function () {
    return makeAnimated(SVGAnimatedString.prototype, 0, 'string', element, attr, {});
  });
};
(zipHost as unknown as Record<string, unknown>)['__zipSvgAnimatedBoolean'] = function (
  element: Element,
  attr: string,
) {
  return cachedValue(element, 'boolean:' + attr, function () {
    return makeAnimated(SVGAnimatedBoolean.prototype, 0, 'boolean', element, attr, {});
  });
};

// ----- Reflected rectangle (viewBox) -----------------------------------

export interface ReflectedRectState {
  element: Element;
  attr: string;
  x: number;
  y: number;
  width: number;
  height: number;
  lastRaw: string | undefined;
  animated: boolean;
  [key: string]: unknown;
}
