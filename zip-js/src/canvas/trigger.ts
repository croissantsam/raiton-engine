// The forwarding wrappers that trigger the canvas domain on first use.
import { host as zipHost } from 'zip:host';

(function () {
  'use strict';

  interface CanvasHost {
    __zipCanvasLazy: () => void;
  }

  interface CanvasElementLike {
    nodeType?: number;
    localName?: string;
    namespaceURI?: string;
  }

  var host = zipHost as unknown as CanvasHost;
  var proto = globalThis.Element && globalThis.Element.prototype;
  if (!proto) return;
  var methods = [
    'getContext',
    'toDataURL',
    'toBlob',
    'transferControlToOffscreen',
    'captureStream',
  ];
  methods.forEach(function (name) {
    if (Object.prototype.hasOwnProperty.call(proto, name)) return;
    var wrapper = function (this: unknown) {
      host.__zipCanvasLazy();
      var desc = Object.getOwnPropertyDescriptor(proto, name);
      if (desc && typeof desc.value === 'function' && desc.value !== wrapper) {
        return desc.value.apply(this, arguments as unknown as unknown[]);
      }
      return undefined;
    };
    Object.defineProperty(proto, name, {
      value: wrapper,
      writable: true,
      configurable: true,
      enumerable: false,
    });
  });
  if (!Object.prototype.hasOwnProperty.call(proto, Symbol.toStringTag)) {
    var tagGetter = function (this: unknown): unknown {
      var element = this as CanvasElementLike | null | undefined;
      if (
        element &&
        element.nodeType === 1 &&
        element.localName === 'canvas' &&
        element.namespaceURI === 'http://www.w3.org/1999/xhtml'
      ) {
        host.__zipCanvasLazy();
        var desc = Object.getOwnPropertyDescriptor(proto, Symbol.toStringTag);
        if (desc && typeof desc.get === 'function' && desc.get !== tagGetter) {
          var value = desc.get.call(this);
          if (value !== undefined) return value;
        }
        return 'HTMLCanvasElement';
      }
      return undefined;
    };
    Object.defineProperty(proto, Symbol.toStringTag, {
      configurable: true,
      get: tagGetter,
    });
  }
})();
