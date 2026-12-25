// ElementInternals and Element.attachInternals.
import { host as zipHost } from 'zip:host';
import { hostRecord } from './state';

var INTERNALS = new WeakMap();

export function ElementInternals() {
  throw new TypeError('Illegal constructor');
}

export function installInternals(): void {
  Object.defineProperty(ElementInternals.prototype, Symbol.toStringTag, {
    value: 'ElementInternals',
    configurable: true,
  });
  Object.defineProperty(ElementInternals.prototype, 'shadowRoot', {
    get: function () {
      var host = this.__zipInternalsHost;
      if (host === undefined) return null;
      var record = hostRecord(host);
      if (record === undefined || record.availableToInternals !== true) return null;
      return record.root;
    },
    enumerable: true,
    configurable: true,
  });
  Object.defineProperty(ElementInternals.prototype, 'form', {
    get: function () {
      var host = this.__zipInternalsHost;
      if (host === undefined) return null;
      if (typeof zipHost.__zipFormOwnerFor === 'function') {
        return zipHost.__zipFormOwnerFor(host);
      }
      return null;
    },
    enumerable: true,
    configurable: true,
  });
  ElementInternals.prototype.setFormValue = function () {};
  ElementInternals.prototype.setValidity = function () {};

  if (Object.prototype.hasOwnProperty.call(Element.prototype, 'attachInternals') === false) {
    Object.defineProperty(Element.prototype, 'attachInternals', {
      value: function attachInternals() {
        if (!this || this.nodeType !== 1) {
          throw new TypeError('Illegal invocation');
        }
        var name = typeof this.localName === 'string' ? this.localName : '';
        if (name.indexOf('-') === -1) {
          throw new DOMException(
            'This element does not support attachInternals',
            'NotSupportedError',
          );
        }
        if (INTERNALS.has(this)) {
          throw new DOMException('This element already has element internals', 'NotSupportedError');
        }
        var internals = Object.create(ElementInternals.prototype);
        Object.defineProperty(internals, '__zipInternalsHost', {
          value: this,
          configurable: true,
        });
        INTERNALS.set(this, internals);
        return internals;
      },
      writable: true,
      enumerable: true,
      configurable: true,
    });
  }
}
