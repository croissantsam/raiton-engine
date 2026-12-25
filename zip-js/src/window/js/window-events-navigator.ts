import { windowState } from '../../shared/window-state';

var view = globalThis;

export function installNavigator(): void {
  // `navigator.cookieEnabled` says whether the document may store a cookie.
  // A frame without cookie access keeps the legacy answer, true, because its
  // write is refused by the sandbox rather than ignored.
  if (globalThis.navigator === undefined) {
    Object.defineProperty(view, 'navigator', {
      value: {},
      writable: true,
      configurable: true,
    });
  }
  Object.defineProperty(globalThis.navigator, 'cookieEnabled', {
    get: function () {
      return true;
    },
    enumerable: true,
    configurable: true,
  });
  // Navigator user agent metadata, secure contexts only.
  (function () {
    var navigatorObject = globalThis.navigator as unknown as Record<string, unknown>;
    if (navigatorObject === null || navigatorObject === undefined) return;
    if (
      navigatorObject['userAgentData'] !== undefined &&
      navigatorObject['userAgentData'] !== null
    ) {
      return;
    }
    function NavigatorUAData() {
      throw new TypeError('Illegal constructor');
    }
    Object.defineProperty(NavigatorUAData.prototype, Symbol.toStringTag, {
      value: 'NavigatorUAData',
      configurable: true,
    });
    if ((globalThis as unknown as { NavigatorUAData?: unknown }).NavigatorUAData === undefined) {
      (globalThis as unknown as { NavigatorUAData: unknown }).NavigatorUAData = NavigatorUAData;
    }
    var uaData = Object.create(NavigatorUAData.prototype);
    Object.defineProperties(uaData, {
      brands: { value: [], enumerable: true },
      mobile: { value: false, enumerable: true },
      platform: { value: '', enumerable: true },
      getHighEntropyValues: {
        value: function (hints: string[]) {
          void hints;
          return Promise.resolve({
            brands: [],
            mobile: false,
            platform: '',
            architecture: 'x86',
            bitness: '64',
            model: '',
            platformVersion: '',
            fullVersionList: [],
            uaFullVersion: '',
            wow64: false,
            formFactors: [],
          });
        },
        enumerable: true,
      },
      toJSON: {
        value: function () {
          return { brands: [], mobile: false, platform: '' };
        },
        enumerable: true,
      },
    });
    Object.defineProperty(navigatorObject, 'userAgentData', {
      get: function () {
        var secureContextOf = windowState(globalThis)['secureContextOf'] as
          | ((doc?: unknown) => boolean)
          | undefined;
        var doc = (globalThis as unknown as { document?: unknown }).document;
        var secure = typeof secureContextOf === 'function' ? secureContextOf(doc) === true : true;
        return secure ? uaData : undefined;
      },
      enumerable: true,
      configurable: true,
    });
  })();
}
