// The `CropTarget` interface of Region Capture. Only the interface object and
// its static `fromElement` are implemented; `BrowserCaptureMediaStreamTrack`
// and `cropTo()` are not (see `docs/conformance/gaps.md`).
(function () {
  'use strict';

  function CropTarget(this: object) {
    throw new TypeError('Illegal constructor');
  }

  Object.defineProperty(CropTarget.prototype, Symbol.toStringTag, {
    value: 'CropTarget',
    configurable: true,
  });

  // WebIDL argument conversion runs before the operation here, but the WPT
  // case passes the call straight to `promise_rejects_js`, so a bad argument
  // must reject the returned promise and not throw synchronously.
  function fromElement(element: unknown): Promise<object> {
    if (!(element instanceof globalThis.Element)) {
      return Promise.reject(
        new TypeError(
          "Failed to execute 'fromElement' on 'CropTarget': parameter 1 is not of type 'Element'.",
        ),
      );
    }
    return Promise.resolve(Object.create(CropTarget.prototype) as object);
  }

  // `[Exposed=Window, SecureContext] static Promise<CropTarget> fromElement(...)`:
  // the member exists only in a secure context.
  var record = globalThis as unknown as { isSecureContext?: unknown };
  if (record.isSecureContext === true) {
    Object.defineProperty(CropTarget, 'fromElement', {
      value: fromElement,
      writable: true,
      enumerable: true,
      configurable: true,
    });
  }

  // `[Exposed=(Window,Worker)]`: this module is installed in page realms only;
  // worker exposure is not implemented yet.
  Object.defineProperty(globalThis, 'CropTarget', {
    value: CropTarget,
    writable: true,
    enumerable: false,
    configurable: true,
  });
})();
