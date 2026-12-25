import { host as zipHost } from 'zip:host';
import { COMPUTED, COMPUTED_CACHE, ELEMENTS } from './state';
import { CSSStyleDeclaration, handler, method } from './declaration';

export function computedFor(
  element: Element,
  pseudo: string | null | undefined,
): CSSStyleDeclaration {
  var key = pseudo === undefined || pseudo === null ? '' : String(pseudo);
  var cache = COMPUTED_CACHE.get(element);
  if (cache === undefined) {
    cache = Object.create(null);
    COMPUTED_CACHE.set(element, cache);
  }
  if (cache[key] !== undefined) {
    return cache[key];
  }
  var target = Object.create(CSSStyleDeclaration.prototype);
  var proxy = new Proxy(target, handler);
  ELEMENTS.set(proxy, element);
  ELEMENTS.set(target, element);
  COMPUTED.set(proxy, key);
  COMPUTED.set(target, key);
  cache[key] = proxy;
  return proxy;
}

export function getComputedStyle(element: Element, pseudo?: string | null): CSSStyleDeclaration {
  if (!element || typeof element !== 'object' || element.nodeType !== 1) {
    throw new TypeError(
      "Failed to execute 'getComputedStyle': parameter 1 is not of type 'Element'.",
    );
  }
  var before = (zipHost as unknown as { __zipBeforeComputedStyle?: unknown })
    .__zipBeforeComputedStyle;
  if (typeof before === 'function') {
    (before as (target: Element) => void)(element);
  }
  return computedFor(element, pseudo);
}

export interface KeywordValue {
  value: string;
}

export interface UnitValue {
  value: number;
  unit: string;
}

export function CSSNumericValue() {
  throw new TypeError('Illegal constructor');
}

export interface StyleMap {
  _element?: Element;
}

export interface StylableElement extends Element {
  style: CSSStyleDeclaration;
}

export type UnitCtor = new (value: unknown, unit: unknown) => UnitValue;

export type KeywordCtor = new (value: unknown) => KeywordValue;

export function CSSKeywordValue(this: KeywordValue, value: unknown) {
  if (!(this instanceof CSSKeywordValue)) {
    throw new TypeError("Failed to construct 'CSSKeywordValue': Please use the 'new' operator.");
  }
  this.value = String(value);
}

export function CSSUnitValue(this: UnitValue, value: unknown, unit: unknown) {
  if (!(this instanceof CSSUnitValue)) {
    throw new TypeError("Failed to construct 'CSSUnitValue': Please use the 'new' operator.");
  }
  this.value = Number(value);
  this.unit = String(unit);
}

export function StylePropertyMap() {
  throw new TypeError('Illegal constructor');
}

export var STYLE_MAPS = new WeakMap();

export function styleMapFor(element: Element): StyleMap {
  var existing = STYLE_MAPS.get(element);
  if (existing !== undefined) return existing;
  var map = Object.create(StylePropertyMap.prototype);
  Object.defineProperty(map, '_element', { value: element, configurable: true });
  STYLE_MAPS.set(element, map);
  return map;
}

export function styleMapElement(map: unknown): StylableElement {
  if (!map || typeof map !== 'object' || (map as StyleMap)._element === undefined) {
    throw new TypeError('Illegal invocation');
  }
  return (map as StyleMap)._element! as StylableElement;
}
