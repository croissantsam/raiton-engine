import { host as zipHost } from 'zip:host';
import type { ScriptElementLike } from './types';

// `async` and `defer` of a script element: a parser-created script whose
// target is disconnected reports async as true, as the standard says. A
// parsed element keeps `Element.prototype`, so the accessors go there too.
export function installScriptAccessors(proto: object): void {
  Object.defineProperty(proto, 'defer', {
    get: function (this: ScriptElementLike) {
      if (this.localName !== 'script') return undefined;
      return this.getAttribute('defer') !== null;
    },
    set: function (this: ScriptElementLike, value: unknown) {
      if (this.localName !== 'script') return;
      if (value) this.setAttribute('defer', '');
      else this.removeAttribute('defer');
    },
    configurable: true,
  });
  Object.defineProperty(proto, 'async', {
    get: function (this: ScriptElementLike) {
      if (this.localName !== 'script') return undefined;
      if (this.namespaceURI === 'http://www.w3.org/2000/svg') {
        return this.getAttribute('async') !== null;
      }
      if (this.getAttribute('async') !== null) return true;
      if (this.isConnected !== true) return true;
      return (
        typeof zipHost.__zipScriptForceAsync === 'function' &&
        zipHost.__zipScriptForceAsync(this) === true
      );
    },
    set: function (this: ScriptElementLike, value: unknown) {
      if (this.localName !== 'script') return;
      if (typeof zipHost.__zipScriptSetForceAsync === 'function') {
        zipHost.__zipScriptSetForceAsync(this, false);
      }
      if (value) this.setAttribute('async', '');
      else this.removeAttribute('async');
    },
    configurable: true,
  });
}
installScriptAccessors(Element.prototype);
if (globalThis.HTMLScriptElement !== undefined) {
  installScriptAccessors(globalThis.HTMLScriptElement.prototype);
}
