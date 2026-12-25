// Captured Mouse Events: `CaptureController` and `CapturedMouseEvent`.
//
// The IDL is `tests/wpt/interfaces/captured-mouse-events.tentative.idl` and
// the partial interface of `screen-capture.idl`: `CaptureController` is
// `[Exposed=Window, SecureContext]` and `CapturedMouseEvent` is
// `[Exposed=Window]`. The host supplies a captured surface and its mouse
// coordinates; this module builds the page surface, the constructor
// validation and the `oncapturedmousechange` event handler attribute.
(function () {
  'use strict';

  interface RecordLike {
    isSecureContext?: unknown;
    CaptureController?: unknown;
    CapturedMouseEvent?: unknown;
  }

  interface ListenerTarget {
    addEventListener: (type: string, listener: (event: Event) => void) => void;
    removeEventListener: (type: string, listener: (event: Event) => void) => void;
  }

  var record = globalThis as unknown as RecordLike;
  if (record.CapturedMouseEvent !== undefined) {
    return;
  }

  var COORDINATES = new WeakMap<object, { x: number; y: number }>();
  var CONTROLLERS = new WeakSet<object>();
  var HANDLERS = new WeakMap<object, ((event: Event) => void) | null>();
  var FOCUS_BEHAVIORS = new WeakMap<object, string>();

  // WebIDL `long` conversion followed by the Captured Mouse Events rule: a
  // coordinate is `-1` (outside the surface) or a non-negative `long`.
  function coordinate(value: unknown, member: string): number {
    if (value === undefined) {
      return -1;
    }
    var number = Number(value);
    if (!isFinite(number)) {
      number = 0;
    }
    number = Math.trunc(number) % 4294967296;
    if (number < 0) {
      number += 4294967296;
    }
    if (number >= 2147483648) {
      number -= 4294967296;
    }
    if (number < -1) {
      throw new RangeError(
        "Failed to construct 'CapturedMouseEvent': The provided value " +
          String(value) +
          " is not a valid value for 'surface" +
          (member === 'x' ? 'X' : 'Y') +
          "'.",
      );
    }
    return number;
  }

  function dictionary(value: unknown): Record<string, unknown> {
    if (value === undefined || value === null) {
      return {};
    }
    if (typeof value !== 'object' && typeof value !== 'function') {
      throw new TypeError(
        "Failed to construct 'CapturedMouseEvent': The provided value is not of type 'CapturedMouseEventInit'.",
      );
    }
    return value as Record<string, unknown>;
  }

  // ---- CapturedMouseEvent --------------------------------------------------

  class CapturedMouseEvent extends Event {
    constructor(type: unknown, eventInitDict?: unknown) {
      if (arguments.length < 1) {
        throw new TypeError(
          "Failed to construct 'CapturedMouseEvent': 1 argument required, but only 0 present.",
        );
      }
      var init = dictionary(eventInitDict);
      var x = coordinate(init['surfaceX'], 'x');
      var y = coordinate(init['surfaceY'], 'y');
      // The two coordinates are both `-1` (outside the surface) or both
      // non-negative: a single `-1` is a RangeError.
      if ((x === -1) !== (y === -1)) {
        throw new RangeError(
          "Failed to construct 'CapturedMouseEvent': surfaceX and surfaceY must both be -1 or both be non-negative.",
        );
      }
      super(String(type), init as EventInit);
      COORDINATES.set(this, { x: x, y: y });
    }
  }

  function surfaceGetter(axis: 'x' | 'y'): (this: unknown) => number {
    var getter = function (this: unknown): number {
      if (this === null || this === undefined || !COORDINATES.has(this as object)) {
        throw new TypeError('Illegal invocation');
      }
      var pair = COORDINATES.get(this as object)!;
      return axis === 'x' ? pair.x : pair.y;
    };
    Object.defineProperty(getter, 'name', {
      value: axis === 'x' ? 'get surfaceX' : 'get surfaceY',
      configurable: true,
    });
    Object.defineProperty(getter, 'length', { value: 0, configurable: true });
    return getter;
  }

  Object.defineProperty(CapturedMouseEvent.prototype, 'surfaceX', {
    get: surfaceGetter('x'),
    enumerable: true,
    configurable: true,
  });
  Object.defineProperty(CapturedMouseEvent.prototype, 'surfaceY', {
    get: surfaceGetter('y'),
    enumerable: true,
    configurable: true,
  });
  Object.defineProperty(CapturedMouseEvent.prototype, Symbol.toStringTag, {
    value: 'CapturedMouseEvent',
    configurable: true,
  });
  Object.defineProperty(CapturedMouseEvent, 'length', { value: 1, configurable: true });

  Object.defineProperty(globalThis, 'CapturedMouseEvent', {
    value: CapturedMouseEvent,
    writable: true,
    enumerable: false,
    configurable: true,
  });

  // ---- CaptureController ---------------------------------------------------

  if (record.isSecureContext !== true) {
    return;
  }
  if (record.CaptureController !== undefined) {
    return;
  }

  // `CaptureStartFocusBehavior` is the union of the two values of the
  // tentative captured-mouse-events IDL and the three values of
  // `screen-capture.idl`.
  var FOCUS_BEHAVIOR_VALUES: Record<string, boolean> = {
    'focus-capturing-application': true,
    'focus-captured-surface': true,
    'no-focus-change': true,
  };

  class CaptureController extends EventTarget {
    constructor() {
      super();
      CONTROLLERS.add(this);
      HANDLERS.set(this, null);
    }
  }

  function requireController(receiver: unknown): object {
    if (receiver === null || receiver === undefined || !CONTROLLERS.has(receiver as object)) {
      throw new TypeError('Illegal invocation');
    }
    return receiver as object;
  }

  var setFocusBehavior = function (this: unknown, focusBehavior: unknown): void {
    var controller = requireController(this);
    if (arguments.length < 1) {
      throw new TypeError(
        "Failed to execute 'setFocusBehavior' on 'CaptureController': 1 argument required, but only 0 present.",
      );
    }
    var value = String(focusBehavior);
    if (FOCUS_BEHAVIOR_VALUES[value] !== true) {
      throw new TypeError(
        "Failed to execute 'setFocusBehavior' on 'CaptureController': The provided value '" +
          value +
          "' is not a valid enum value of type CaptureStartFocusBehavior.",
      );
    }
    FOCUS_BEHAVIORS.set(controller, value);
  };
  Object.defineProperty(setFocusBehavior, 'name', {
    value: 'setFocusBehavior',
    configurable: true,
  });
  Object.defineProperty(setFocusBehavior, 'length', { value: 1, configurable: true });
  Object.defineProperty(CaptureController.prototype, 'setFocusBehavior', {
    value: setFocusBehavior,
    writable: true,
    enumerable: true,
    configurable: true,
  });

  var getOnCapturedMouseChange = function (this: unknown): ((event: Event) => void) | null {
    var controller = requireController(this);
    var handler = HANDLERS.get(controller);
    return handler === undefined ? null : handler;
  };
  Object.defineProperty(getOnCapturedMouseChange, 'name', {
    value: 'get oncapturedmousechange',
    configurable: true,
  });
  Object.defineProperty(getOnCapturedMouseChange, 'length', { value: 0, configurable: true });

  var setOnCapturedMouseChange = function (this: unknown, value: unknown): void {
    var controller = requireController(this);
    var previous = HANDLERS.get(controller);
    if (previous !== undefined && previous !== null) {
      (controller as ListenerTarget).removeEventListener('capturedmousechange', previous);
    }
    var next = typeof value === 'function' ? (value as (event: Event) => void) : null;
    HANDLERS.set(controller, next);
    if (next !== null) {
      (controller as ListenerTarget).addEventListener('capturedmousechange', next);
    }
  };
  Object.defineProperty(setOnCapturedMouseChange, 'name', {
    value: 'set oncapturedmousechange',
    configurable: true,
  });
  Object.defineProperty(setOnCapturedMouseChange, 'length', { value: 1, configurable: true });

  Object.defineProperty(CaptureController.prototype, 'oncapturedmousechange', {
    get: getOnCapturedMouseChange,
    set: setOnCapturedMouseChange,
    enumerable: true,
    configurable: true,
  });
  Object.defineProperty(CaptureController.prototype, Symbol.toStringTag, {
    value: 'CaptureController',
    configurable: true,
  });

  Object.defineProperty(globalThis, 'CaptureController', {
    value: CaptureController,
    writable: true,
    enumerable: false,
    configurable: true,
  });
})();
