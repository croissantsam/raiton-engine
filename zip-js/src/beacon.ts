// The Beacon API (`navigator.sendBeacon`).
//
// `NavigatorBeacon` is a mixin of the `Navigator` interface. The method lives
// on `Navigator.prototype`, which `sw` creates before this module runs. The
// request path, the body rules, the keepalive quota and the resource timing
// entry live in `src/net/js/intro/index.ts` behind `__zipSendBeacon`.
import { host as zipHost } from 'zip:host';

(function () {
  'use strict';

  interface BeaconHost {
    __zipSendBeacon?: (url: unknown, data?: unknown) => boolean;
  }

  var host = zipHost as unknown as BeaconHost;

  var navigatorObject = (globalThis as unknown as { navigator?: object }).navigator;
  if (navigatorObject === undefined || navigatorObject === null) return;
  var navigatorPrototype = Object.getPrototypeOf(navigatorObject) as object | null;
  if (navigatorPrototype === null || navigatorPrototype === Object.prototype) return;

  var sendBeacon = function (this: unknown, url: unknown, data?: unknown): boolean {
    if (this !== navigatorObject) {
      throw new TypeError('Illegal invocation');
    }
    if (arguments.length < 1) {
      throw new TypeError(
        "Failed to execute 'sendBeacon' on 'Navigator': 1 argument required, but only 0 present.",
      );
    }
    if (typeof host.__zipSendBeacon !== 'function') return false;
    if (arguments.length < 2) return host.__zipSendBeacon(url);
    return host.__zipSendBeacon(url, data);
  };
  Object.defineProperty(sendBeacon, 'name', { value: 'sendBeacon', configurable: true });
  Object.defineProperty(sendBeacon, 'length', { value: 1, configurable: true });
  Object.defineProperty(navigatorPrototype, 'sendBeacon', {
    value: sendBeacon,
    writable: true,
    enumerable: true,
    configurable: true,
  });
})();
