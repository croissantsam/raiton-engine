import { host as zipHost } from 'zip:host';
import { Node } from './constructors';

export function installNodeProps(): void {
  Object.defineProperty(Node.prototype, 'hasChildNodes', {
    value: function () {
      return this.childNodes.length > 0;
    },
    writable: true,
    configurable: true,
  });
  Object.defineProperty(Node.prototype, 'ownerDocument', {
    get: function () {
      return globalThis.document;
    },
    configurable: true,
  });
  Object.defineProperty(Node.prototype, 'nodeValue', {
    get: function () {
      return zipHost.__zipNodeRead(this, 'nodeValue');
    },
    configurable: true,
  });
  Object.defineProperty(Node.prototype, 'parentElement', {
    get: function () {
      return zipHost.__zipNodeRead(this, 'parentElement');
    },
    configurable: true,
  });
  Object.defineProperty(Node.prototype, 'previousSibling', {
    get: function () {
      return zipHost.__zipNodeRead(this, 'previousSibling');
    },
    configurable: true,
  });
  Object.defineProperty(Node.prototype, 'nextSibling', {
    get: function () {
      return zipHost.__zipNodeRead(this, 'nextSibling');
    },
    configurable: true,
  });
  Object.defineProperty(Node.prototype, 'textContent', {
    get: function () {
      return zipHost.__zipNodeRead(this, 'textContent');
    },
    configurable: true,
  });
  Object.defineProperty(Node.prototype, 'isConnected', {
    get: function () {
      return zipHost.__zipNodeRead(this, 'isConnected');
    },
    configurable: true,
  });
}
