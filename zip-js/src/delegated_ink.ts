// The Ink API (`navigator.ink`, `Ink` and `DelegatedInkTrailPresenter`).
//
// The IDL is `tests/wpt/interfaces/ink-enhancement.idl`: `navigator.ink` is
// one `[SameObject]` Ink object per window realm, `requestPresenter()` takes
// an optional `InkPresenterParam` and returns a promise of a
// `DelegatedInkTrailPresenter`, and `updateInkTrailStartPoint()` checks the
// event, the style color and the diameter before any trail would be drawn.
// Zip has no compositor ink trail and no host paint hook, so a valid call
// records nothing and paints nothing; a presentation area removed from the
// document makes the call a no-op (see `docs/conformance/gaps.md`).
import { normalizeColor } from './style/js/values/core/normalize-color';

(function () {
  'use strict';

  function nameFunction(fn: Function, name: string, length: number): void {
    Object.defineProperty(fn, 'name', { value: name, configurable: true });
    Object.defineProperty(fn, 'length', { value: length, configurable: true });
  }

  function isObject(value: unknown): value is Record<string, unknown> {
    return value !== null && (typeof value === 'object' || typeof value === 'function');
  }

  function elementConstructor(): (new () => object) | undefined {
    var ctor = (globalThis as unknown as { Element?: new () => object }).Element;
    return typeof ctor === 'function' ? ctor : undefined;
  }

  function isElement(value: unknown): boolean {
    var ctor = elementConstructor();
    if (ctor !== undefined) {
      try {
        return value instanceof ctor;
      } catch (error) {}
    }
    return isObject(value) && value['nodeType'] === 1;
  }

  function isConnectedElement(element: object): boolean {
    return (element as { isConnected?: unknown }).isConnected === true;
  }

  function pointerEventConstructor(): (new (...args: never[]) => object) | undefined {
    var ctor = (globalThis as unknown as { PointerEvent?: new (...args: never[]) => object })
      .PointerEvent;
    return typeof ctor === 'function' ? ctor : undefined;
  }

  function isPointerEvent(value: unknown): boolean {
    if (!isObject(value)) return false;
    var ctor = pointerEventConstructor();
    if (ctor === undefined) return typeof value['type'] === 'string';
    try {
      return value instanceof ctor;
    } catch (error) {
      return false;
    }
  }

  function domError(message: string, name: string): unknown {
    var DOMExceptionCtor = (
      globalThis as unknown as { DOMException?: new (m: string, n: string) => unknown }
    ).DOMException;
    if (typeof DOMExceptionCtor === 'function') return new DOMExceptionCtor(message, name);
    var error = new Error(message);
    error.name = name;
    return error;
  }

  // One presenter object per fulfilled `requestPresenter()` call, keyed by its
  // presentation area (an Element or null). The area is only read for the
  // connectedness check; the wrapper of a removed element stays a valid key.
  var PRESENTER_AREAS = new WeakMap<object, object | null>();
  var PRESENTERS = new WeakMap<object, object>();

  function brandPresenter(receiver: unknown): object {
    if (!isObject(receiver) || !PRESENTER_AREAS.has(receiver)) {
      throw new TypeError('Illegal invocation');
    }
    return receiver;
  }

  function DelegatedInkTrailPresenter(this: object) {
    throw new TypeError('Illegal constructor');
  }

  Object.defineProperty(DelegatedInkTrailPresenter, 'prototype', {
    writable: false,
    enumerable: false,
    configurable: false,
  });
  Object.defineProperty(DelegatedInkTrailPresenter.prototype, 'constructor', {
    value: DelegatedInkTrailPresenter,
    writable: true,
    configurable: true,
  });
  Object.defineProperty(DelegatedInkTrailPresenter.prototype, Symbol.toStringTag, {
    value: 'DelegatedInkTrailPresenter',
    configurable: true,
  });

  var getPresentationArea = function (this: unknown) {
    var presenter = brandPresenter(this);
    return PRESENTER_AREAS.get(presenter) ?? null;
  };
  nameFunction(getPresentationArea, 'get presentationArea', 0);
  Object.defineProperty(DelegatedInkTrailPresenter.prototype, 'presentationArea', {
    get: getPresentationArea,
    enumerable: true,
    configurable: true,
  });

  // `InkTrailStyle` has two required members: `color` (DOMString) and
  // `diameter` (unrestricted double). Conversion runs before the method body,
  // so a missing member or a symbol is a TypeError.
  function trailStyle(value: unknown): { color: string; diameter: number } {
    if (value !== undefined && value !== null && !isObject(value)) {
      throw new TypeError(
        "Failed to execute 'updateInkTrailStartPoint' on 'DelegatedInkTrailPresenter': The provided value is not of type 'InkTrailStyle'.",
      );
    }
    var init: Record<string, unknown> = isObject(value) ? value : {};
    var rawColor = init['color'];
    if (rawColor === undefined) {
      throw new TypeError(
        "Failed to execute 'updateInkTrailStartPoint' on 'DelegatedInkTrailPresenter': required member color is undefined.",
      );
    }
    if (typeof rawColor === 'symbol') {
      throw new TypeError(
        "Failed to execute 'updateInkTrailStartPoint' on 'DelegatedInkTrailPresenter': The provided value cannot be converted to a string.",
      );
    }
    var rawDiameter = init['diameter'];
    if (rawDiameter === undefined) {
      throw new TypeError(
        "Failed to execute 'updateInkTrailStartPoint' on 'DelegatedInkTrailPresenter': required member diameter is undefined.",
      );
    }
    return { color: String(rawColor), diameter: Number(rawDiameter) };
  }

  function updateInkTrailStartPoint(this: object, event: unknown, style: unknown): void {
    var presenter = brandPresenter(this);
    if (arguments.length < 2) {
      throw new TypeError(
        "Failed to execute 'updateInkTrailStartPoint' on 'DelegatedInkTrailPresenter': 2 arguments required, but only " +
          String(arguments.length) +
          ' present.',
      );
    }
    if (!isPointerEvent(event)) {
      throw new TypeError(
        "Failed to execute 'updateInkTrailStartPoint' on 'DelegatedInkTrailPresenter': parameter 1 is not of type 'PointerEvent'.",
      );
    }
    var trail = trailStyle(style);
    var pointerEvent = event as { isTrusted?: unknown };
    if (pointerEvent.isTrusted !== true) {
      throw domError('The pointer event is not trusted.', 'NotAllowedError');
    }
    if (normalizeColor(trail.color) === null) {
      throw new TypeError(
        "Failed to execute 'updateInkTrailStartPoint' on 'DelegatedInkTrailPresenter': The color '" +
          trail.color +
          "' is not a valid CSS color.",
      );
    }
    if (!(trail.diameter > 0)) {
      throw domError('The ink diameter must be greater than 0.', 'NotSupportedError');
    }
    // A removed presentation area has nothing to draw on. Zip paints no ink
    // trail, so there is nothing more to record.
    var area = PRESENTER_AREAS.get(presenter) ?? null;
    if (area !== null && !isConnectedElement(area)) return;
  }
  nameFunction(updateInkTrailStartPoint, 'updateInkTrailStartPoint', 2);
  Object.defineProperty(DelegatedInkTrailPresenter.prototype, 'updateInkTrailStartPoint', {
    value: updateInkTrailStartPoint,
    writable: true,
    enumerable: true,
    configurable: true,
  });

  function createPresenter(area: object | null): object {
    var presenter = Object.create(DelegatedInkTrailPresenter.prototype) as object;
    PRESENTER_AREAS.set(presenter, area);
    PRESENTERS.set(presenter, presenter);
    return presenter;
  }

  function Ink(this: object) {
    throw new TypeError('Illegal constructor');
  }

  Object.defineProperty(Ink, 'prototype', {
    writable: false,
    enumerable: false,
    configurable: false,
  });
  Object.defineProperty(Ink.prototype, 'constructor', {
    value: Ink,
    writable: true,
    configurable: true,
  });
  Object.defineProperty(Ink.prototype, Symbol.toStringTag, {
    value: 'Ink',
    configurable: true,
  });

  function requestPresenter(this: object, param?: unknown): Promise<object> {
    if (!(this instanceof Ink)) {
      return Promise.reject(new TypeError('Illegal invocation'));
    }
    return new Promise<object>(function (resolve, reject) {
      try {
        if (param !== undefined && param !== null && !isObject(param)) {
          throw new TypeError(
            "Failed to execute 'requestPresenter' on 'Ink': The provided value is not of type 'InkPresenterParam'.",
          );
        }
        var area: object | null = null;
        if (isObject(param)) {
          var rawArea = param['presentationArea'];
          if (rawArea !== undefined && rawArea !== null) {
            if (!isElement(rawArea)) {
              throw new TypeError(
                "Failed to execute 'requestPresenter' on 'Ink': member presentationArea is not of type 'Element'.",
              );
            }
            area = rawArea;
          }
        }
        if (area !== null && !isConnectedElement(area)) {
          reject(
            domError(
              'The presentation area is not connected to a document.',
              'NotAllowedError',
            ) as unknown,
          );
          return;
        }
        resolve(createPresenter(area));
      } catch (error) {
        reject(error);
      }
    });
  }
  nameFunction(requestPresenter, 'requestPresenter', 0);
  Object.defineProperty(Ink.prototype, 'requestPresenter', {
    value: requestPresenter,
    writable: true,
    enumerable: true,
    configurable: true,
  });

  Object.defineProperty(globalThis, 'Ink', {
    value: Ink,
    writable: true,
    enumerable: false,
    configurable: true,
  });
  Object.defineProperty(globalThis, 'DelegatedInkTrailPresenter', {
    value: DelegatedInkTrailPresenter,
    writable: true,
    enumerable: false,
    configurable: true,
  });

  // `[Exposed=Window] partial interface Navigator { [SameObject] readonly
  // attribute Ink ink; }`: one Ink object per window realm.
  var navigatorObject = (globalThis as unknown as { navigator?: object }).navigator;
  if (navigatorObject !== undefined && navigatorObject !== null) {
    var navigatorPrototype = Object.getPrototypeOf(navigatorObject) as object | null;
    if (navigatorPrototype !== null && navigatorPrototype !== Object.prototype) {
      var ink: object = Object.create(Ink.prototype) as object;
      var getInk = function (this: unknown) {
        if (this !== navigatorObject) {
          throw new TypeError('Illegal invocation');
        }
        return ink;
      };
      nameFunction(getInk, 'get ink', 0);
      Object.defineProperty(navigatorPrototype, 'ink', {
        get: getInk,
        enumerable: true,
        configurable: true,
      });
    }
  }
})();
