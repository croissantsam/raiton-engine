// The Global Privacy Control mixin (`navigator.globalPrivacyControl`).
//
// The IDL is `interface mixin GlobalPrivacyControl { readonly attribute
// boolean globalPrivacyControl; };` included by `Navigator` and
// `WorkerNavigator`. The value is page state held in `zip-js/src/gpc.rs`: one
// boolean shared by every realm of the page, `false` by default, and written
// by the WPT harness testdriver bridge. The attribute is a getter on the
// prototype of the realm's navigator object, so the page realm gets it on
// `Navigator.prototype` and a worker realm on `WorkerNavigator.prototype`.
import { host as zipHost } from 'zip:host';
import { windowState } from './shared/window-state';

(function () {
  'use strict';

  interface GpcHost {
    __zipGlobalPrivacyControl?: () => boolean;
    __zipSetGlobalPrivacyControl?: (enabled: boolean) => boolean;
  }

  var host = zipHost as unknown as GpcHost;

  function readValue(): boolean {
    if (typeof host.__zipGlobalPrivacyControl !== 'function') return false;
    return host.__zipGlobalPrivacyControl() === true;
  }

  var navigatorObject = (globalThis as unknown as { navigator?: object }).navigator;
  if (navigatorObject !== undefined && navigatorObject !== null) {
    var navigatorPrototype = Object.getPrototypeOf(navigatorObject) as object | null;
    if (navigatorPrototype !== null && navigatorPrototype !== Object.prototype) {
      var getter = function (this: unknown) {
        if (this !== navigatorObject) {
          throw new TypeError('Illegal invocation');
        }
        return readValue();
      };
      Object.defineProperty(getter, 'name', {
        value: 'get globalPrivacyControl',
        configurable: true,
      });
      Object.defineProperty(getter, 'length', { value: 0, configurable: true });
      Object.defineProperty(navigatorPrototype, 'globalPrivacyControl', {
        get: getter,
        enumerable: true,
        configurable: true,
      });
    }
  }

  // The driver commands of the WPT harness reach the page state through the
  // window state symbol, as the permissions driver does.
  var state = windowState(globalThis);
  state['globalPrivacyControl'] = function (): boolean {
    return readValue();
  };
  state['setGlobalPrivacyControl'] = function (value: unknown): boolean {
    if (typeof host.__zipSetGlobalPrivacyControl !== 'function') return false;
    return host.__zipSetGlobalPrivacyControl(value === true) === true;
  };
})();
