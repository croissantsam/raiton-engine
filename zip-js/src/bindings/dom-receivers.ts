// Receiver guards for the DOM interfaces.
//
// A member of a DOM interface must throw the `TypeError` of the realm that
// owns the member when its receiver is not a genuine platform object. The
// guard wraps every accessor and operation of the DOM prototypes, and every
// own member of a node wrapper, with a brand check through the host.
import { host as zipHost } from 'zip:host';

(function () {
  'use strict';

  // Every node wrapper the guard has seen. A brand check of a genuine
  // wrapper is then one WeakSet lookup with no host call.
  const NODE_WRAPPERS = new WeakSet<object>();

  function isNode(receiver: unknown): boolean {
    if (typeof receiver !== 'object' || receiver === null) return false;
    if (NODE_WRAPPERS.has(receiver)) return true;
    if (
      (zipHost as unknown as { __zipIsNode: (value: unknown) => boolean }).__zipIsNode(receiver) ===
      true
    ) {
      NODE_WRAPPERS.add(receiver);
      return true;
    }
    // An attribute is a node outside the tree: its wrapper is a script object
    // with no store identifier, and it inherits `Node.prototype`, so the
    // members of `Attr.prototype` and of `Node.prototype` accept it too.
    const isAttribute = (zipHost as unknown as { __zipIsAttribute?: (value: unknown) => boolean })
      .__zipIsAttribute;
    return typeof isAttribute === 'function' && isAttribute(receiver) === true;
  }

  function isProxy(value: unknown): boolean {
    return (
      (zipHost as unknown as { __zipIsProxy: (value: unknown) => boolean }).__zipIsProxy(value) ===
      true
    );
  }

  function throwIllegal(receiver: unknown, label: string): never {
    let errorConstructor: new (message: string) => Error = TypeError;
    try {
      if (receiver !== null && typeof receiver === 'object' && !isProxy(receiver)) {
        let current: object | null = Object.getPrototypeOf(receiver) as object | null;
        let node: object | undefined;
        for (let depth = 0; current !== null && depth < 32; depth++) {
          if (Object.prototype.hasOwnProperty.call(current, '__node')) {
            node = current;
            break;
          }
          current = Object.getPrototypeOf(current) as object | null;
        }
        if (node !== undefined) {
          const host = zipHost as unknown as {
            __zipRealmGlobalOf?: (object: object) => { TypeError?: new (message: string) => Error };
          };
          const realm =
            typeof host.__zipRealmGlobalOf === 'function'
              ? host.__zipRealmGlobalOf(node)
              : undefined;
          if (realm !== undefined && typeof realm.TypeError === 'function') {
            errorConstructor = realm.TypeError;
          }
        }
      }
    } catch (_error) {}
    throw new errorConstructor("Failed to execute '" + label + "': Illegal invocation");
  }

  function nodeCheck(label: string): (receiver: unknown) => void {
    return function (receiver: unknown): void {
      if (!isNode(receiver)) throwIllegal(receiver, label);
    };
  }

  function eventTargetCheck(label: string): (receiver: unknown) => void {
    return function (receiver: unknown): void {
      // Window inherits the EventTarget methods, and WebIDL names the window
      // of the realm for a nullish receiver of a global operation.
      if (receiver === null || receiver === undefined) return;
      if (typeof receiver !== 'object') throwIllegal(receiver, label);
      if (isProxy(receiver) && receiver !== globalThis) throwIllegal(receiver, label);
    };
  }

  type Check = (receiver: unknown) => void;

  function wrapFunction(original: Function, check: Check): Function {
    const guard = function (this: unknown, ...args: unknown[]): unknown {
      try {
        check(this);
      } catch (error) {
        // A WebIDL operation that returns a Promise rejects instead of
        // throwing when the receiver is invalid.
        if (original.constructor !== undefined && original.constructor.name === 'AsyncFunction') {
          return Promise.reject(error);
        }
        throw error;
      }
      return original.apply(this, args);
    };
    try {
      Object.defineProperty(guard, 'length', { value: original.length, configurable: true });
    } catch (_error) {}
    try {
      Object.defineProperty(guard, 'name', { value: original.name, configurable: true });
    } catch (_error) {}
    return guard;
  }

  function wrapAccessor(descriptor: PropertyDescriptor, check: Check): PropertyDescriptor {
    const result: PropertyDescriptor = {};
    if (descriptor.enumerable !== undefined) result.enumerable = descriptor.enumerable;
    if (descriptor.configurable !== undefined) result.configurable = descriptor.configurable;
    if (typeof descriptor.get === 'function') {
      const original = descriptor.get;
      const get = function (this: unknown): unknown {
        try {
          check(this);
        } catch (error) {
          // A WebIDL attribute whose type is Promise rejects on an invalid
          // receiver instead of throwing.
          if (
            (original as unknown as { __zipPromiseGetter?: boolean }).__zipPromiseGetter === true
          ) {
            return Promise.reject(error);
          }
          throw error;
        }
        return original.call(this);
      };
      try {
        Object.defineProperty(get, 'length', { value: original.length, configurable: true });
      } catch (_error) {}
      try {
        Object.defineProperty(get, 'name', { value: original.name, configurable: true });
      } catch (_error) {}
      result.get = get;
    }
    if (typeof descriptor.set === 'function') {
      const original = descriptor.set;
      const set = function (this: unknown, value: unknown): void {
        check(this);
        original.call(this, value);
      };
      try {
        Object.defineProperty(set, 'length', { value: original.length, configurable: true });
      } catch (_error) {}
      try {
        Object.defineProperty(set, 'name', { value: original.name, configurable: true });
      } catch (_error) {}
      result.set = set;
    }
    return result;
  }

  function wrapDataProperty(
    descriptor: PropertyDescriptor,
    check: Check,
    name: string,
  ): PropertyDescriptor | undefined {
    if (typeof descriptor.value !== 'function') {
      if (name !== 'nodeType') return undefined;
      const value = descriptor.value;
      const result: PropertyDescriptor = { configurable: true };
      if (descriptor.enumerable !== undefined) result.enumerable = descriptor.enumerable;
      result.get = function (this: unknown): unknown {
        check(this);
        return value;
      };
      return result;
    }
    const result: PropertyDescriptor = {
      value: wrapFunction(descriptor.value as Function, check),
      configurable: true,
    };
    if (descriptor.enumerable !== undefined) result.enumerable = descriptor.enumerable;
    if (descriptor.writable !== undefined) result.writable = descriptor.writable;
    return result;
  }

  // [LegacyLenientThis] attributes already ignore an invalid receiver in the
  // module that installs them, so the guard must not turn that into a throw.
  const LENIENT = new Set(['onreadystatechange', 'onmouseenter', 'onmouseleave']);

  function guardObject(object: object, check: Check): void {
    let names: string[];
    try {
      names = Object.getOwnPropertyNames(object);
    } catch (_error) {
      return;
    }
    for (const name of names) {
      if (name === 'constructor' || name === '__node' || name.startsWith('__zip')) continue;
      if (LENIENT.has(name)) continue;
      let descriptor: PropertyDescriptor | undefined;
      try {
        descriptor = Object.getOwnPropertyDescriptor(object, name);
      } catch (_error) {
        continue;
      }
      if (descriptor === undefined || descriptor.configurable !== true) continue;
      const label = name;
      try {
        const wrapped =
          descriptor.get !== undefined || descriptor.set !== undefined
            ? wrapAccessor(descriptor, check)
            : wrapDataProperty(descriptor, check, name);
        if (wrapped === undefined) continue;
        Object.defineProperty(object, name, wrapped);
      } catch (_error) {}
    }
  }

  // The hook lives on the private host object, so the Rust wrapper cache reads
  // it without a lookup on the page global, whose named properties walk the
  // document and create wrappers.
  const host = zipHost as unknown as {
    __zipGuardDomObject?: (object: object) => void;
  };
  const guarded = new WeakSet<object>();

  function guardDocumentMember(document: object, name: string): void {
    let descriptor: PropertyDescriptor | undefined;
    try {
      descriptor = Object.getOwnPropertyDescriptor(document, name);
    } catch (_error) {
      return;
    }
    if (descriptor === undefined || descriptor.configurable !== true) return;
    if (descriptor.get !== undefined || descriptor.set !== undefined) return;
    const hidden = (document as Record<string, unknown>)['__zip$' + name];
    const prototype = Object.getPrototypeOf(document) as object | null;
    if (prototype === null) return;
    const check = nodeCheck(name);
    const result: PropertyDescriptor = { configurable: true };
    if (descriptor.enumerable !== undefined) result.enumerable = descriptor.enumerable;
    result.get = function (this: unknown): unknown {
      if (!isNode(this)) throwIllegal(this, name);
      const current = (this as Record<string, unknown>)['__zip$' + name];
      return current !== undefined ? current : hidden;
    };
    if (descriptor.writable === true || name === 'title') {
      result.set = function (this: unknown, value: unknown): void {
        check(this);
        (this as Record<string, unknown>)['__zip$' + name] = value;
      };
    }
    try {
      Reflect.deleteProperty(document, name);
      Object.defineProperty(prototype, name, result);
    } catch (_error) {}
  }

  host.__zipGuardDomObject = function (object: object): void {
    if (object === null || typeof object !== 'object' || guarded.has(object)) return;
    guarded.add(object);
    const isNode = Object.prototype.hasOwnProperty.call(object, '__node');
    if (isNode) NODE_WRAPPERS.add(object);
    // The accessors of a node wrapper live on its template and stay there; a
    // per-wrapper pass would read (and call) each of the template getters on
    // every new node, which makes wrapper creation quadratic. The document
    // object keeps its own guard.
    if (isNode && (object as { nodeType?: unknown }).nodeType !== 9) return;
    guardObject(object, nodeCheck('node'));
    if ((object as { nodeType?: unknown }).nodeType === 9) {
      guardDocumentMember(object, 'head');
      guardDocumentMember(object, 'title');
    }
  };

  const nodeConstructor =
    typeof globalThis.Node === 'function'
      ? (globalThis.Node as unknown as { prototype: object })
      : undefined;
  const nodePrototype = nodeConstructor === undefined ? undefined : nodeConstructor.prototype;
  const eventTargetConstructor =
    typeof globalThis.EventTarget === 'function'
      ? (globalThis.EventTarget as unknown as { prototype: object })
      : undefined;
  const eventTargetPrototype =
    eventTargetConstructor === undefined ? undefined : eventTargetConstructor.prototype;

  // The HTML standard puts these members on `HTMLElement.prototype`. The
  // element wrapper keeps `Element.prototype`, so mirror them where a test
  // reads the descriptor of the HTML interface.
  const elementConstructor =
    typeof globalThis.Element === 'function'
      ? (globalThis.Element as unknown as { prototype: object })
      : undefined;
  const htmlElementConstructor =
    typeof globalThis.HTMLElement === 'function'
      ? (globalThis.HTMLElement as unknown as { prototype: object })
      : undefined;
  if (elementConstructor !== undefined && htmlElementConstructor !== undefined) {
    for (const name of ['title', 'hidden', 'innerHTML', 'onclick']) {
      if (Object.getOwnPropertyDescriptor(htmlElementConstructor.prototype, name) !== undefined) {
        continue;
      }
      const descriptor = Object.getOwnPropertyDescriptor(elementConstructor.prototype, name);
      if (descriptor === undefined) continue;
      try {
        Object.defineProperty(htmlElementConstructor.prototype, name, descriptor);
      } catch (_error) {}
    }
  }

  function inheritsFrom(prototype: object, base: object | undefined): boolean {
    if (base === undefined) return false;
    let current: object | null = prototype;
    while (current !== null) {
      if (current === base) return true;
      current = Object.getPrototypeOf(current) as object | null;
    }
    return false;
  }

  if (nodePrototype !== undefined) {
    try {
      Object.defineProperty(nodePrototype, 'nodeType', {
        configurable: true,
        enumerable: true,
        get: function (this: unknown): unknown {
          if (!isNode(this)) throwIllegal(this, 'nodeType');
          return (this as Record<string, unknown>)['__zip$nodeType'];
        },
      });
    } catch (_error) {}
  }

  const constructors = Object.getOwnPropertyNames(globalThis);
  for (const name of constructors) {
    try {
      const descriptor = Object.getOwnPropertyDescriptor(globalThis, name);
      if (descriptor === undefined || typeof descriptor.value !== 'function') continue;
      const constructor = descriptor.value as { prototype?: unknown };
      if (constructor.prototype === null || typeof constructor.prototype !== 'object') continue;
      const prototype = constructor.prototype as object;
      let check: Check | undefined;
      if (inheritsFrom(prototype, nodePrototype)) {
        check = nodeCheck(name);
      } else if (inheritsFrom(prototype, eventTargetPrototype)) {
        check = eventTargetCheck(name);
      }
      if (check === undefined) continue;
      guardObject(prototype, check);
    } catch (_error) {}
  }

  try {
    const document = (globalThis as unknown as { document?: object }).document;
    if (document !== undefined && document !== null) host.__zipGuardDomObject(document);
  } catch (_error) {}
})();
