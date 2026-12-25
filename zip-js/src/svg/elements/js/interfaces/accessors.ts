import { host as zipHost } from 'zip:host';
import { PARENTS, isSvg } from './core.ts';
import { CONSTRUCTORS, interfaceOf } from './constructors.ts';
import { ELEMENT_PROPS, findProperty, parsePair } from './property-specs.ts';
import type { PropertySpec } from './constructors.ts';

export var READONLY_ATTRIBUTES: Record<string, boolean> = {
  animatedPoints: true,
  className: true,
  currentTranslate: true,
  cx: true,
  cy: true,
  dx: true,
  dy: true,
  fr: true,
  fx: true,
  fy: true,
  gradientTransform: true,
  gradientUnits: true,
  height: true,
  href: true,
  lengthAdjust: true,
  markerHeight: true,
  markerUnits: true,
  markerWidth: true,
  method: true,
  offset: true,
  orientAngle: true,
  orientType: true,
  ownerSVGElement: true,
  pathLength: true,
  patternContentUnits: true,
  patternTransform: true,
  patternUnits: true,
  points: true,
  preserveAspectRatio: true,
  r: true,
  refX: true,
  refY: true,
  relList: true,
  requiredExtensions: true,
  rotate: true,
  rx: true,
  ry: true,
  side: true,
  spacing: true,
  spreadMethod: true,
  startOffset: true,
  systemLanguage: true,
  target: true,
  textLength: true,
  transform: true,
  viewBox: true,
  viewportElement: true,
  width: true,
  x: true,
  x1: true,
  x2: true,
  y: true,
  y1: true,
  y2: true,
};
export var PREVIOUS: Record<string, PropertyDescriptor | null> = Object.create(null) as Record<
  string,
  PropertyDescriptor | null
>;
export function namedFunction(
  name: string,
  length: number,
  body: { apply(thisArg: unknown, args: ArrayLike<unknown>): unknown },
) {
  var wrapper = function (this: unknown) {
    return body.apply(this, arguments);
  };
  Object.defineProperty(wrapper, 'name', { value: name, configurable: true });
  Object.defineProperty(wrapper, 'length', { value: length, configurable: true });
  return wrapper;
}
export var PROPERTY_OWNERS: Record<string, string[]> = Object.create(null) as Record<
  string,
  string[]
>;
Object.keys(ELEMENT_PROPS).forEach(function (localName: string) {
  Object.keys(ELEMENT_PROPS[localName]!).forEach(function (name: string) {
    var owners = PROPERTY_OWNERS[name];
    if (owners === undefined) {
      owners = [];
      PROPERTY_OWNERS[name] = owners;
    }
    var iface: string | undefined = interfaceOf(localName);
    while (iface && iface !== 'Element') {
      if (owners.indexOf(iface) < 0) owners.push(iface);
      iface = PARENTS[iface];
    }
  });
});
if (PROPERTY_OWNERS['pathLength'] !== undefined) {
  PROPERTY_OWNERS['pathLength'] = ['SVGGeometryElement'];
}
export function installAccessor(name: string) {
  if (PREVIOUS[name] !== undefined) return;
  var previous = Object.getOwnPropertyDescriptor(Element.prototype, name);
  PREVIOUS[name] = previous || null;
  var descriptor: PropertyDescriptor = { configurable: true, enumerable: true };
  descriptor.get = function (this: Element) {
    if (isSvg(this)) {
      var spec = findProperty(this, name);
      if (spec !== undefined) {
        if (spec.kind === 'length') {
          return zipHost.__zipSvgAnimatedLength(this, spec.attr!, spec.defaultValue);
        }
        if (spec.kind === 'angle') {
          return zipHost.__zipSvgAnimatedAngle(this, spec.attr!, spec.defaultValue);
        }
        if (spec.kind === 'rect') {
          return zipHost.__zipSvgAnimatedRect(this, spec.attr!);
        }
        if (spec.kind === 'preserveAspectRatio') {
          return zipHost.__zipSvgAnimatedPreserveAspectRatio(this, spec.attr!);
        }
        if (spec.kind === 'number') {
          return zipHost.__zipSvgAnimatedNumber(this, spec.attr!, spec.defaultValue);
        }
        if (spec.kind === 'integer') {
          return zipHost.__zipSvgAnimatedInteger(this, spec.attr!, spec.defaultValue);
        }
        if (spec.kind === 'string') {
          return zipHost.__zipSvgAnimatedString(this, spec.attr!);
        }
        if (spec.kind === 'boolean') {
          return zipHost.__zipSvgAnimatedBoolean(this, spec.attr!);
        }
        if (spec.kind === 'reflectedBoolean') {
          return this.hasAttribute(spec.attr!);
        }
        if (spec.kind === 'lengthList') {
          return zipHost.__zipSvgAnimatedLengthList(this, spec.attr!);
        }
        if (spec.kind === 'numberList') {
          return zipHost.__zipSvgAnimatedNumberList(this, spec.attr!);
        }
        if (spec.kind === 'transformList') {
          return zipHost.__zipSvgAnimatedTransformList(this, spec.attr!);
        }
        if (spec.kind === 'points') {
          var points = zipHost.__zipSvgPointList(this, spec.attr!);
          zipHost.__zipSvgSyncList(points);
          return points;
        }
        if (spec.kind === 'animatedPoints') {
          var animatedPoints = zipHost.__zipSvgAnimatedPointList(this, spec.attr!);
          zipHost.__zipSvgSyncList(animatedPoints);
          return animatedPoints;
        }
        if (spec.kind === 'stringList') {
          var strings = zipHost.__zipSvgStringList(this, spec.attr!);
          zipHost.__zipSvgSyncList(strings);
          return strings;
        }
        if (spec.kind === 'pair' || spec.kind === 'pairInteger') {
          return zipHost.__zipSvgPairNumber(this, spec);
        }
        if (spec.kind === 'enum') {
          return zipHost.__zipSvgAnimatedEnumeration(this, spec.attr!, spec);
        }
        if (spec.kind === 'crossOrigin') {
          var cross = this.getAttribute(spec.attr!);
          if (cross === null || cross === undefined) return null;
          var loweredCross = String(cross).trim().toLowerCase();
          return loweredCross === 'use-credentials' ? 'use-credentials' : 'anonymous';
        }
        if (spec.kind === 'fetchPriority') {
          var priority = this.getAttribute(spec.attr!);
          if (priority === null || priority === undefined) return 'auto';
          var loweredPriority = String(priority).trim().toLowerCase();
          if (loweredPriority === 'high' || loweredPriority === 'low' || loweredPriority === 'auto')
            return loweredPriority;
          return 'auto';
        }
        if (spec.kind === 'referrerPolicy') {
          var policy = this.getAttribute(spec.attr!);
          if (policy === null || policy === undefined) return '';
          var lowered = String(policy)
            .replace(/[\t\n\f\r ]+/g, ' ')
            .trim()
            .toLowerCase();
          var known = [
            '',
            'no-referrer',
            'no-referrer-when-downgrade',
            'same-origin',
            'origin',
            'strict-origin',
            'origin-when-cross-origin',
            'strict-origin-when-cross-origin',
            'unsafe-url',
          ];
          return known.indexOf(lowered) === -1 ? '' : lowered;
        }
        if (spec.kind === 'plain') {
          var raw = this.getAttribute(spec.attr!);
          return raw === null ? '' : String(raw);
        }
      }
    }
    if (previous && typeof previous.get === 'function') {
      return previous.get.call(this);
    }
    return undefined;
  };
  descriptor.set = function (this: Element, value: unknown) {
    if (isSvg(this)) {
      var spec = findProperty(this, name);
      if (spec !== undefined) {
        if (
          spec.kind === 'plain' ||
          spec.kind === 'referrerPolicy' ||
          spec.kind === 'fetchPriority'
        ) {
          this.setAttribute(spec.attr!, String(value));
          return;
        }
        if (spec.kind === 'reflectedBoolean') {
          if (value) this.setAttribute(spec.attr!, '');
          else this.removeAttribute(spec.attr!);
          return;
        }
        if (spec.kind === 'crossOrigin') {
          if (value === null || value === undefined) this.removeAttribute(spec.attr!);
          else this.setAttribute(spec.attr!, String(value));
          return;
        }
        if (spec.kind === 'string') {
          (zipHost.__zipSvgAnimatedString(this, spec.attr!) as { baseVal: unknown }).baseVal =
            value;
          return;
        }
        if (spec.kind === 'number') {
          (
            zipHost.__zipSvgAnimatedNumber(this, spec.attr!, spec.defaultValue) as {
              baseVal: unknown;
            }
          ).baseVal = value;
          return;
        }
      }
    }
    if (previous && typeof previous.set === 'function') {
      previous.set.call(this, value);
      return;
    }
    if (!isSvg(this) || findProperty(this, name) === undefined) {
      Object.defineProperty(this, name, {
        value: value,
        writable: true,
        enumerable: true,
        configurable: true,
      });
    }
  };
  var rawGet = descriptor.get;
  var rawSet = descriptor.set;
  descriptor.get = namedFunction('get ' + name, 0, function (this: Element) {
    if (!isSvg(this)) throw new TypeError('Illegal invocation');
    return rawGet!.call(this);
  });
  if (READONLY_ATTRIBUTES[name] !== true) {
    descriptor.set = namedFunction('set ' + name, 1, function (this: Element, value: unknown) {
      if (!isSvg(this)) throw new TypeError('Illegal invocation');
      return rawSet!.call(this, value);
    });
  } else {
    delete descriptor.set;
  }
  var owners = PROPERTY_OWNERS[name] || [];
  for (var index = 0; index < owners.length; index++) {
    var constructor = CONSTRUCTORS[owners[index]!];
    if (constructor !== undefined) {
      Object.defineProperty(constructor.prototype, name, descriptor);
    }
  }
}
export function installNamed(accessors: Record<string, boolean>) {
  for (var name in accessors) installAccessor(name);
}
export var names: Record<string, boolean> = Object.create(null) as Record<string, boolean>;
Object.keys(ELEMENT_PROPS).forEach(function (localName) {
  Object.keys(ELEMENT_PROPS[localName]!).forEach(function (name) {
    names[name] = true;
  });
});
installNamed(names);

// Members that the SVG2 draft moved to SVGGeometryElement live on its own
// prototype object, while their implementation stays on Element.prototype.
export var geometryPrototype =
  CONSTRUCTORS['SVGGeometryElement'] && CONSTRUCTORS['SVGGeometryElement'].prototype;
if (geometryPrototype !== undefined) {
  ['getPointAtLength', 'getTotalLength'].forEach(function (methodName: string) {
    Object.defineProperty(geometryPrototype, methodName, {
      configurable: true,
      enumerable: true,
      writable: true,
      value: function (this: Element) {
        var method = (Element.prototype as unknown as Record<string, unknown>)[methodName];
        return typeof method === 'function'
          ? (method as (...args: unknown[]) => unknown).apply(
              this,
              arguments as unknown as unknown[],
            )
          : undefined;
      },
    });
  });
  var pathLengthDescriptor = Object.getOwnPropertyDescriptor(Element.prototype, 'pathLength');
  if (pathLengthDescriptor !== undefined) {
    Object.defineProperty(geometryPrototype, 'pathLength', {
      configurable: true,
      enumerable: true,
      get: function (this: Element) {
        return pathLengthDescriptor!.get!.call(this);
      },
      set: function (this: Element, value: unknown) {
        pathLengthDescriptor!.set!.call(this, value);
      },
    });
  }
}

// Pair wrapper: reads one slot of a two-number content attribute.

export interface PairState {
  element: Element;
  spec: PropertySpec;
}
export interface SmilMethods {
  [name: string]: (...args: unknown[]) => unknown;
}

export var PAIR_STATE = new WeakMap<object, PairState>();
export var SVGAnimatedNumberPrototype: object | null = zipHost.__zipSvgAnimatedNumberPrototype as
  | object
  | null;
export function pairValue(object: object, animatedOnly: boolean): unknown {
  var state = PAIR_STATE.get(object)!;
  var spec = state.spec;
  var raw = state.element.getAttribute(spec.attr!);
  if (animatedOnly && typeof zipHost.__zipSvgAnimatedValue === 'function') {
    try {
      var animated = zipHost.__zipSvgAnimatedValue(state.element, spec.attr);
      if (animated !== null && animated !== undefined) raw = String(animated);
    } catch (error) {}
  }
  var pair = parsePair(raw, spec, animatedOnly);
  return pair[spec.index!];
}
(zipHost as unknown as { __zipSvgPairNumber: unknown }).__zipSvgPairNumber = function (
  element: Element,
  spec: PropertySpec,
) {
  var key = 'pair:' + spec.attr + ':' + spec.index;
  return pairWrapper(element, key, spec);
};
export var PAIR_CACHE = new WeakMap<object, Record<string, unknown>>();
export function pairWrapper(element: Element, key: string, spec: PropertySpec): unknown {
  var table = PAIR_CACHE.get(element);
  if (table === undefined) {
    table = Object.create(null) as Record<string, unknown>;
    PAIR_CACHE.set(element, table);
  }
  if (table[key] === undefined) {
    var prototype =
      spec.kind === 'pairInteger'
        ? (zipHost.__zipSvgAnimatedIntegerPrototype as object | null)
        : SVGAnimatedNumberPrototype;
    var object = Object.create(prototype);
    PAIR_STATE.set(object, { element: element, spec: spec });
    table[key] = object;
  }
  return table[key];
}
(zipHost as unknown as { __zipSvgPairRead: unknown }).__zipSvgPairRead = function (
  object: object,
  animated: unknown,
) {
  var state = PAIR_STATE.get(object);
  if (state === undefined) return undefined;
  return pairValue(object, animated === true);
};
(zipHost as unknown as { __zipSvgPairWrite: unknown }).__zipSvgPairWrite = function (
  object: object,
  value: unknown,
) {
  var state = PAIR_STATE.get(object);
  if (state === undefined) return false;
  var number = Number(value);
  if (state.spec.kind === 'pairInteger') {
    state.element.setAttribute(state.spec.attr!, String(number | 0));
    return true;
  }
  if (!Number.isFinite(number)) throw new TypeError('Not a finite number.');
  state.element.setAttribute(state.spec.attr!, String(number));
  return true;
};

// HyperlinkElementUtils and tabIndex on SVG anchors.
