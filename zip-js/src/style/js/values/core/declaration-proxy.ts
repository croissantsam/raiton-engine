import { COMPUTED, SVG_DEFS } from './state';
import { toUnsignedLong } from './properties';
import { listingItemsOf } from './computed-items';

export function CSSStyleDeclaration() {
  throw new TypeError('Illegal constructor');
}

export function accessor(
  name: string,
  get: (this: CSSStyleDeclaration) => unknown,
  set?: (this: CSSStyleDeclaration, value: unknown) => void,
): void {
  Object.defineProperty(CSSStyleDeclaration.prototype, name, {
    get: get,
    set: set,
    enumerable: true,
    configurable: true,
  } as PropertyDescriptor);
}

export function method(
  name: string,
  value: (this: CSSStyleDeclaration, ...args: unknown[]) => unknown,
): void {
  Object.defineProperty(CSSStyleDeclaration.prototype, name, {
    value: value,
    writable: true,
    enumerable: true,
    configurable: true,
  });
}

export var handler: ProxyHandler<CSSStyleDeclaration> = {
  get: function (target: CSSStyleDeclaration, key: string | symbol, receiver: CSSStyleDeclaration) {
    if (typeof key === 'string' && /^(0|[1-9][0-9]*)$/.test(key)) {
      var items = listingItemsOf(receiver);
      var position = toUnsignedLong(key);
      return position >= items.length ? undefined : items[position]!.name;
    }
    var value = Reflect.get(target, key, receiver);
    if (value === undefined && typeof key === 'string' && SVG_DEFS[key] !== undefined) {
      var method = target.getPropertyValue;
      if (typeof method === 'function') {
        return method.call(receiver, key);
      }
    }
    if (value === undefined && typeof key === 'string' && COMPUTED.get(receiver) !== undefined) {
      if (/^[a-z][A-Za-z0-9]*$/.test(key)) return '';
    }
    return value;
  },
  has: function (target: CSSStyleDeclaration, key: string | symbol) {
    if (typeof key === 'string' && /^(0|[1-9][0-9]*)$/.test(key)) {
      return toUnsignedLong(key) < listingItemsOf(target as CSSStyleDeclaration).length;
    }
    if (typeof key === 'string' && SVG_DEFS[key] !== undefined) return true;
    return Reflect.has(target, key);
  },
  set: function (
    target: CSSStyleDeclaration,
    key: string | symbol,
    value: unknown,
    receiver: CSSStyleDeclaration,
  ) {
    return Reflect.set(target, key, value, receiver);
  },
  getOwnPropertyDescriptor: function (target: CSSStyleDeclaration, key: string | symbol) {
    if (typeof key === 'string' && /^(0|[1-9][0-9]*)$/.test(key)) {
      var items = listingItemsOf(target as CSSStyleDeclaration);
      var position = toUnsignedLong(key);
      if (position >= items.length) {
        return undefined;
      }
      return {
        value: items[position]!.name,
        writable: false,
        enumerable: true,
        configurable: true,
      };
    }
    return Reflect.getOwnPropertyDescriptor(target, key);
  },
};

// Grammars of single-keyword properties. A value is one of the listed words,
