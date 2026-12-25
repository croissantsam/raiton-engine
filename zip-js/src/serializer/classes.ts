import { host as zipHost } from 'zip:host';
(function () {
  'use strict';

  function XMLSerializer() {
    if (new.target === undefined) {
      throw new TypeError("XMLSerializer is not a function without 'new'");
    }
  }
  Object.defineProperty(XMLSerializer.prototype, Symbol.toStringTag, {
    value: 'XMLSerializer',
    configurable: true,
  });
  Object.defineProperty(XMLSerializer.prototype, 'serializeToString', {
    value: function (node: unknown) {
      if (node === null || typeof node !== 'object') {
        throw new TypeError('The argument is not a node.');
      }
      // An attribute node is not a node of the tree here, so it has no store
      // id and serializes as the empty string, as the standard says.
      if (typeof (node as { __node?: unknown }).__node !== 'number') {
        return '';
      }
      var serialized = zipHost.__zipSerializeXML((node as { __node: number }).__node);
      return typeof serialized === 'string' ? serialized : '';
    },
    writable: true,
    configurable: true,
  });

  (globalThis as unknown as { XMLSerializer: unknown }).XMLSerializer = XMLSerializer;
})();
