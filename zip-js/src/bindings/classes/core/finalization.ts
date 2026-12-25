// `FinalizationRegistry.prototype.cleanupSome`: the explicit cleanup call of
// the older TC39 proposal that V8 158 no longer exposes.
//
// V8 keeps the native registry and its automatic cleanup callback. The shim
// keeps one cell list per registry, marks a cell collected when the native
// cleanup callback arrives, and calls the native callback in a later task —
// the host-deferred cleanup of the standard — so `cleanupSome` can still drain
// the cell first. A cell the shim drained is dropped from the list before the
// native callback fires for it, and the deferred callback is not called for
// it. The cost is one cell object, its holdings and its unregister token per
// registration; `unregister` and every cleanup pass remove the cells they
// match. The token is kept strongly until then.

interface FinalizationCell {
  target: WeakRef<object>;
  holdings: unknown;
  token: object | null;
  collected: boolean;
  drained: boolean;
}

type CallbackFunction = (this: unknown, ...args: unknown[]) => unknown;

interface FinalizationHost {
  FinalizationRegistry?: unknown;
  setTimeout?: (callback: () => void, delay?: number) => unknown;
}

interface NativeRegistry {
  prototype?: {
    cleanupSome?: unknown;
    register?: unknown;
    unregister?: unknown;
  };
}

/// Installs `FinalizationRegistry.prototype.cleanupSome` when V8 lacks it.
export function installFinalizationRegistryCleanupSome(): void {
  var host = globalThis as unknown as FinalizationHost;
  var native = host.FinalizationRegistry;
  if (typeof native !== 'function') {
    return;
  }
  var prototype = (native as NativeRegistry).prototype;
  if (prototype === undefined || prototype === null) {
    return;
  }
  if (typeof prototype.cleanupSome === 'function') {
    return;
  }
  var nativeRegister = prototype.register;
  var nativeUnregister = prototype.unregister;
  if (typeof nativeRegister !== 'function' || typeof nativeUnregister !== 'function') {
    return;
  }
  var cellsByRegistry = new WeakMap<object, FinalizationCell[]>();
  var callbackByRegistry = new WeakMap<object, CallbackFunction>();
  var constructor = native as new (...args: unknown[]) => object;

  function defer(callback: () => void): void {
    if (typeof host.setTimeout === 'function') {
      try {
        host.setTimeout(callback, 1);
        return;
      } catch (error) {}
    }
    void Promise.resolve().then(callback);
  }

  function findHolding(registry: object, holding: unknown): FinalizationCell | null {
    var cells = cellsByRegistry.get(registry);
    if (cells === undefined) return null;
    for (var index = 0; index < cells.length; index += 1) {
      if (!cells[index]!.collected && Object.is(cells[index]!.holdings, holding)) {
        return cells[index]!;
      }
    }
    return null;
  }

  // `new FinalizationRegistry(callback)` records the registry's cells and its
  // cleanup callback. The native constructor still validates the arguments.
  var Wrapped = new Proxy(constructor, {
    construct: function (
      target: new (...args: unknown[]) => object,
      args: unknown[],
      newTarget: new (...args: unknown[]) => object,
    ): object {
      var callback = args[0];
      var created: { registry?: object } = {};
      var list: unknown[] = [];
      for (var index = 0; index < args.length; index += 1) list.push(args[index]);
      if (typeof callback === 'function') {
        var original = callback as CallbackFunction;
        list[0] = function (this: unknown, holding: unknown): unknown {
          if (created.registry !== undefined) {
            var cell = findHolding(created.registry, holding);
            if (cell !== null) {
              var selected = cell;
              selected.collected = true;
              var registry = created.registry;
              defer(function () {
                if (selected.drained) return;
                selected.drained = true;
                var cells = cellsByRegistry.get(registry);
                if (cells !== undefined) {
                  var at = cells.indexOf(selected);
                  if (at >= 0) cells.splice(at, 1);
                }
                original(selected.holdings);
              });
              return undefined;
            }
            // A cell the shim already drained no longer belongs to the cells
            // of the registry, so the native callback is not called for it.
            if (cellsByRegistry.has(created.registry)) {
              return undefined;
            }
          }
          return original.call(this, holding);
        };
      }
      var registry = Reflect.construct(target, list, newTarget);
      created.registry = registry;
      cellsByRegistry.set(registry, []);
      if (typeof callback === 'function') {
        callbackByRegistry.set(registry, callback as CallbackFunction);
      }
      return registry;
    },
  });

  Object.defineProperty(prototype, 'register', {
    value: function register(this: unknown, target: unknown, heldValue: unknown, token?: unknown) {
      (nativeRegister as CallbackFunction).call(this, target, heldValue, token);
      if (
        this === null ||
        (typeof this !== 'object' && typeof this !== 'function') ||
        target === null ||
        (typeof target !== 'object' && typeof target !== 'function')
      ) {
        return;
      }
      var cells = cellsByRegistry.get(this as object);
      if (cells === undefined) return;
      cells.push({
        target: new WeakRef(target as object),
        holdings: heldValue,
        token:
          token !== null &&
          token !== undefined &&
          (typeof token === 'object' || typeof token === 'function')
            ? (token as object)
            : null,
        collected: false,
        drained: false,
      });
    },
    writable: true,
    enumerable: false,
    configurable: true,
  });

  Object.defineProperty(prototype, 'unregister', {
    value: function unregister(this: unknown, token: unknown): boolean {
      var removed = (nativeUnregister as CallbackFunction).call(this, token) === true;
      if (!removed || this === null || (typeof this !== 'object' && typeof this !== 'function')) {
        return removed;
      }
      var cells = cellsByRegistry.get(this as object);
      if (cells === undefined) return removed;
      for (var index = cells.length - 1; index >= 0; index -= 1) {
        var entry = cells[index]!;
        if (entry.token !== null && entry.token === token) {
          entry.drained = true;
          cells.splice(index, 1);
        }
      }
      return removed;
    },
    writable: true,
    enumerable: false,
    configurable: true,
  });

  Object.defineProperty(prototype, 'cleanupSome', {
    value: function cleanupSome(this: unknown, callback?: unknown): void {
      if (this === null || (typeof this !== 'object' && typeof this !== 'function')) {
        throw new TypeError('Illegal invocation');
      }
      var cells = cellsByRegistry.get(this as object);
      if (cells === undefined) {
        throw new TypeError('Illegal invocation');
      }
      if (callback !== undefined && typeof callback !== 'function') {
        throw new TypeError('The callback is not callable');
      }
      var chosen =
        callback !== undefined ? callback : (callbackByRegistry.get(this as object) as unknown);
      if (typeof chosen !== 'function') return;
      for (;;) {
        var found = -1;
        for (var index = 0; index < cells.length; index += 1) {
          if (cells[index]!.collected || cells[index]!.target.deref() === undefined) {
            found = index;
            break;
          }
        }
        if (found < 0) break;
        // Remove the cell before the call, so a callback that re-enters
        // `cleanupSome` or `unregister` does not see it a second time.
        var cell = cells.splice(found, 1)[0]!;
        cell.drained = true;
        (chosen as CallbackFunction).call(undefined, cell.holdings);
      }
    },
    writable: true,
    enumerable: false,
    configurable: true,
  });

  Object.defineProperty(host, 'FinalizationRegistry', {
    value: Wrapped,
    writable: true,
    enumerable: false,
    configurable: true,
  });
}
