import { host as zipHost } from 'zip:host';

export function installNamedProperties(): void {
  // The window is an instance of `Window`, whose prototype inherits the
  // named properties object, then `EventTarget`, as the interfaces of a
  // browser chain. The global template gives the realm its `Window.prototype`
  // object; this installs the named properties object under it.
  var WindowProto = Object.getPrototypeOf(globalThis);
  var namedTarget = Object.create(Object.getPrototypeOf(WindowProto));
  Object.defineProperty(namedTarget, Symbol.toStringTag, {
    value: 'WindowProperties',
    writable: false,
    enumerable: false,
    configurable: true,
  });
  interface NamedNodeLike {
    nodeType?: number;
    firstChild?: NamedNodeLike | null;
    nextSibling?: NamedNodeLike | null;
    localName?: string;
    name?: string;
    id?: string;
    getAttribute?: (name: string) => string | null;
    contentWindow?: unknown;
  }
  var namedDocument =
    (globalThis as unknown as { document?: NamedNodeLike | null }).document ?? null;
  function namedValue(key: string): { found: boolean; value?: unknown } {
    var doc = namedDocument;
    if (doc === null || doc === undefined) {
      return { found: false };
    }
    var pending: NamedNodeLike[] = [];
    var rootChild = doc.firstChild;
    while (rootChild !== null && rootChild !== undefined) {
      pending.push(rootChild);
      rootChild = rootChild.nextSibling;
    }
    var elements: NamedNodeLike[] = [];
    var index: number;
    for (index = 0; index < pending.length; index++) {
      var node = pending[index];
      if (node === null || node === undefined) {
        continue;
      }
      if (node.nodeType === 1) {
        elements.push(node);
      }
      var child = node.firstChild;
      while (child !== null && child !== undefined) {
        pending.push(child);
        child = child.nextSibling;
      }
    }
    for (index = 0; index < elements.length; index++) {
      var element = elements[index];
      if (element === null || element === undefined) {
        continue;
      }
      var id = typeof element.getAttribute === 'function' ? element.getAttribute('id') : element.id;
      if (id === key) {
        return { found: true, value: element };
      }
    }
    for (index = 0; index < elements.length; index++) {
      var named = elements[index];
      if (named === null || named === undefined) {
        continue;
      }
      var local = String(named.localName ?? '').toLowerCase();
      var attr = typeof named.getAttribute === 'function' ? named.getAttribute('name') : named.name;
      if (attr !== key) {
        continue;
      }
      if (
        (local === 'iframe' || local === 'frame') &&
        named.contentWindow !== null &&
        named.contentWindow !== undefined
      ) {
        return { found: true, value: named.contentWindow };
      }
      if (local === 'embed' || local === 'form' || local === 'img' || local === 'object') {
        return { found: true, value: named };
      }
    }
    return { found: false };
  }
  var namedHost = zipHost as unknown as {
    __zipResolveGlobal?: (key: string) => unknown;
  };
  var resolvingGlobal = false;
  function resolveMissingGlobal(key: PropertyKey): unknown {
    if (typeof key !== 'string' || typeof namedHost.__zipResolveGlobal !== 'function') {
      return undefined;
    }
    if (resolvingGlobal) {
      return undefined;
    }
    resolvingGlobal = true;
    try {
      return namedHost.__zipResolveGlobal(key);
    } catch (error) {
      return undefined;
    } finally {
      resolvingGlobal = false;
    }
  }
  function namedVisible(key: string): boolean {
    var proto = Object.getPrototypeOf(namedTarget) as object | null;
    return proto === null ? true : !Reflect.has(proto, key);
  }
  function namedOwn(key: PropertyKey): PropertyDescriptor | undefined {
    if (typeof key === 'symbol') {
      return Reflect.getOwnPropertyDescriptor(namedTarget, key);
    }
    var name = String(key);
    if (!namedVisible(name)) {
      return undefined;
    }
    var found = namedValue(name);
    if (!found.found) {
      return undefined;
    }
    return { value: found.value, writable: true, enumerable: false, configurable: true };
  }
  var namedHandler: ProxyHandler<object> = {
    getPrototypeOf: function (target) {
      return Object.getPrototypeOf(target);
    },
    setPrototypeOf: function (target, proto) {
      return proto === Object.getPrototypeOf(target);
    },
    preventExtensions: function () {
      return false;
    },
    isExtensible: function (target) {
      return Reflect.isExtensible(target);
    },
    getOwnPropertyDescriptor: function (_target, key) {
      return namedOwn(key);
    },
    defineProperty: function () {
      return false;
    },
    deleteProperty: function () {
      return false;
    },
    has: function (target, key) {
      if (namedOwn(key) !== undefined) {
        return true;
      }
      if (Reflect.has(target, key)) {
        return true;
      }
      return resolveMissingGlobal(key) !== undefined;
    },
    get: function (target, key, receiver) {
      if (typeof key === 'string' && namedVisible(key) && namedOwn(key) !== undefined) {
        return namedOwn(key)?.value;
      }
      var inherited = Reflect.get(target, key, receiver);
      if (inherited !== undefined) {
        return inherited;
      }
      return resolveMissingGlobal(key);
    },
    set: function (target, key, value, receiver) {
      if (receiver === namedProxy) {
        if (key === '__proto__') {
          throw new TypeError('Cannot set the prototype of WindowProperties.');
        }
        return false;
      }
      var desc = namedOwn(key);
      if (desc === undefined) {
        var proto = Object.getPrototypeOf(target) as object | null;
        return proto === null ? true : Reflect.set(proto, key, value, receiver);
      }
      if (desc.set !== undefined || desc.get !== undefined) {
        if (desc.set === undefined) {
          return false;
        }
        desc.set.call(receiver, value);
        return true;
      }
      if (desc.writable !== true) {
        return false;
      }
      return Reflect.defineProperty(receiver as object, key, {
        value: value,
        writable: true,
        enumerable: true,
        configurable: true,
      });
    },
    ownKeys: function (target) {
      return Reflect.ownKeys(target);
    },
  };
  var namedProperties = new Proxy(namedTarget, namedHandler);
  var namedProxy = namedProperties;
  var Window = function Window() {};
  Window.prototype = WindowProto;
  Object.setPrototypeOf(WindowProto, namedProperties);
  Object.defineProperty(WindowProto, 'constructor', {
    value: Window,
    writable: true,
    configurable: true,
  });
  // WebIDL marks a global interface prototype object as an immutable
  // prototype exotic object; a non-extensible object refuses a new prototype.
  Object.preventExtensions(WindowProto);
  Object.defineProperty(globalThis, 'Window', {
    value: Window,
    writable: true,
    configurable: true,
  });
}
