import { host as zipHost } from 'zip:host';
(function () {
  'use strict';

  var document = zipHost.__zipProcessingDocument;
  var create = zipHost.__zipProcessingCreate;
  if (typeof create !== 'function') {
    return;
  }
  Object.defineProperty(document, 'createProcessingInstruction', {
    value: function (this: unknown, target: string, data: string) {
      var checked = zipHost.__zipValidateProcessingInstruction(target, data) as [string, string];
      return create.call(this, checked[0], checked[1]);
    },
    writable: true,
    configurable: true,
  });
})();
