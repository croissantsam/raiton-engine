import { host as zipHost } from 'zip:host';
import { S, SHEETS } from './state';
import { CSSStyleSheet, styleSheetFor } from './stylesheets';

var ADOPTED = new WeakMap<object, object[]>();

// One view of the adopted styles, as an array that stays open to own
// properties. A write of an index or of `length` changes the underlying list
// and asks for a new style pass; other own properties stay on the array.
function observableSheets(owner: object, list: object[]): object[] {
  var target = list.slice();
  function sync(): void {
    ADOPTED.set(owner, Array.prototype.slice.call(target) as object[]);
    S.CSSOM_EPOCH += 1;
  }
  // A null prototype keeps the handler from offering inherited traps, such as
  // a `getPrototypeOf` property added to `Object.prototype`.
  var handler: ProxyHandler<object[]> = Object.create(null) as ProxyHandler<object[]>;
  handler.set = function (array: object[], key: string | symbol, value: unknown, receiver: object) {
    var indexed = typeof key === 'string' && /^(0|[1-9][0-9]*)$/.test(key) ? Number(key) : null;
    if (key === 'length' || indexed !== null) {
      var ok = Reflect.set(array, key, value, array);
      if (ok) sync();
      return ok;
    }
    return Reflect.set(array, key, value, receiver);
  };
  handler.defineProperty = function (
    array: object[],
    key: string | symbol,
    descriptor: PropertyDescriptor,
  ) {
    var ok = Reflect.defineProperty(array, key, descriptor);
    if (ok && (key === 'length' || (typeof key === 'string' && /^(0|[1-9][0-9]*)$/.test(key)))) {
      sync();
    }
    return ok;
  };
  handler.deleteProperty = function (array: object[], key: string | symbol) {
    var ok = Reflect.deleteProperty(array, key);
    if (ok && typeof key === 'string' && /^(0|[1-9][0-9]*)$/.test(key)) sync();
    return ok;
  };
  return new Proxy(target, handler) as object[];
}

export function adoptedGetter(this: object): object[] {
  var list = ADOPTED.get(this);
  if (list === undefined) {
    list = [];
    ADOPTED.set(this, list);
  }
  return observableSheets(this, list);
}

function adoptedSetter(this: object, value: unknown): void {
  if (!Array.isArray(value)) throw new TypeError('adoptedStyleSheets must be a sequence');
  var next: object[] = [];
  for (var index = 0; index < value.length; index++) {
    var sheet = value[index];
    if (!(sheet instanceof CSSStyleSheet)) throw new TypeError('Not a CSSStyleSheet');
    if (next.indexOf(sheet as object) !== -1) throw new TypeError('Duplicate stylesheet');
    if (SHEETS.get(sheet)?.ownerNode)
      throw new DOMException('Sheet has an owner node', 'NotAllowedError');
    next.push(sheet as object);
  }
  ADOPTED.set(this, next);
  S.CSSOM_EPOCH += 1;
}

export function installAdoptedStyleSheets(): void {
  (zipHost as unknown as Record<string, unknown>)['__zipGetAdoptedStyleSheets'] = adoptedGetter;
  (zipHost as unknown as Record<string, unknown>)['__zipSetAdoptedStyleSheets'] = adoptedSetter;
  var globals = globalThis as unknown as Record<string, { prototype?: object } | undefined>;
  var shadow = globals['ShadowRoot'];
  if (shadow !== undefined && shadow.prototype !== undefined) {
    if (Object.getOwnPropertyDescriptor(shadow.prototype, 'adoptedStyleSheets') === undefined) {
      Object.defineProperty(shadow.prototype, 'adoptedStyleSheets', {
        get: adoptedGetter,
        set: adoptedSetter,
        enumerable: true,
        configurable: true,
      });
    }
  }
}

export function installStyleDisabled(): void {
  function getter(this: Element): unknown {
    if (this !== null && typeof this === 'object' && this.localName === 'style') {
      var sheet = styleSheetFor(this);
      if (sheet === null) return false;
      var state = SHEETS.get(sheet);
      return state !== undefined && state.disabled === true;
    }
    return undefined;
  }
  function setter(this: Element, value: unknown): void {
    if (this !== null && typeof this === 'object' && this.localName === 'style') {
      var sheet = styleSheetFor(this);
      if (sheet !== null) {
        var state = SHEETS.get(sheet);
        if (state !== undefined) {
          state.disabled = Boolean(value);
          S.CSSOM_EPOCH += 1;
        }
      }
      return;
    }
  }
  var globals = globalThis as unknown as Record<string, { prototype?: object } | undefined>;
  var styleCtor = globals['HTMLStyleElement'];
  if (styleCtor !== undefined && styleCtor.prototype !== undefined) {
    Object.defineProperty(styleCtor.prototype, 'disabled', {
      get: getter,
      set: setter,
      enumerable: true,
      configurable: true,
    });
  }
  if (typeof Element === 'function') {
    var existing = Object.getOwnPropertyDescriptor(Element.prototype, 'disabled');
    if (existing !== undefined && existing.get !== undefined && existing.set !== undefined) {
      var oldGet = existing.get;
      var oldSet = existing.set;
      Object.defineProperty(Element.prototype, 'disabled', {
        get: function (this: Element) {
          if (this !== null && typeof this === 'object' && this.localName === 'style') {
            return getter.call(this);
          }
          return oldGet.call(this) as unknown;
        },
        set: function (this: Element, value: unknown) {
          if (this !== null && typeof this === 'object' && this.localName === 'style') {
            setter.call(this, value);
            return;
          }
          oldSet.call(this, value);
        },
        enumerable: existing.enumerable === true,
        configurable: true,
      });
    }
  }
}
