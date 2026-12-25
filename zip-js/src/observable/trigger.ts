// The accessor that triggers the Observable domain on `EventTarget.when`.
import { host as zipHost } from 'zip:host';

(function () {
  'use strict';

  interface ObservableHost {
    __zipObservableLazy?: () => void;
  }

  var host = zipHost as unknown as ObservableHost;

  var proto = globalThis.EventTarget && globalThis.EventTarget.prototype;
  if (!proto || Object.prototype.hasOwnProperty.call(proto, 'when')) return;
  function read(): unknown {
    try {
      if (typeof host.__zipObservableLazy === 'function') host.__zipObservableLazy();
    } catch (error) {}
    var desc = Object.getOwnPropertyDescriptor(proto, 'when');
    if (desc && typeof desc.value === 'function') return desc.value;
    return undefined;
  }
  function write(value: unknown): void {
    Object.defineProperty(proto, 'when', {
      value: value,
      writable: true,
      configurable: true,
      enumerable: true,
    });
  }
  Object.defineProperty(proto, 'when', {
    configurable: true,
    enumerable: true,
    get: read,
    set: write,
  });
})();
