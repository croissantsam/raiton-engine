// The accessors that wake the WebAssembly streaming domain on first use.
import { host as zipHost } from 'zip:host';

(function () {
  'use strict';

  interface WasmHost {
    __zipWasmEnsure?: () => void;
  }

  var host = zipHost as unknown as WasmHost;
  if (typeof WebAssembly === 'undefined' || WebAssembly === null) {
    return;
  }
  function ensure(): void {
    if (typeof host.__zipWasmEnsure === 'function') {
      host.__zipWasmEnsure();
    }
  }
  var namespace = WebAssembly as unknown as Record<string, unknown>;
  ['compileStreaming', 'instantiateStreaming'].forEach(function (name) {
    var current = Object.getOwnPropertyDescriptor(namespace, name);
    if (current !== undefined && typeof current.value === 'function') {
      return;
    }
    var getter = function (): unknown {
      ensure();
      var desc = Object.getOwnPropertyDescriptor(namespace, name);
      if (desc && desc.get === getter) {
        return undefined;
      }
      return namespace[name];
    };
    Object.defineProperty(namespace, name, {
      get: getter,
      set: function (value: unknown) {
        Object.defineProperty(namespace, name, {
          value: value,
          writable: true,
          enumerable: true,
          configurable: true,
        });
      },
      enumerable: true,
      configurable: true,
    });
  });
})();
