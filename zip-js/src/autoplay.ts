// The Autoplay Policy Detection API
// (`navigator.getAutoplayPolicy()`).
//
// Zip has no autoplay restriction: an audible media element may play and an
// `AudioContext` may start without user activation. The policy answer follows
// that actual playback behavior: both a media element and an `AudioContext`
// report `"allowed"`. `"allowed-muted"` is never returned because muted
// playback is not treated differently, and `"disallowed"` is never returned.
// Keep the policy functions below as the one place that decides the answer, so
// a future autoplay gate changes the answer together with playback.
//
// The IDL is a `[Exposed=Window] partial interface Navigator` with three
// overloads. There is no interface object and no global to install. The
// module runs after `sw` has created `Navigator.prototype`.

(function () {
  'use strict';

  function nameAccessor(fn: object, name: string, length: number): void {
    Object.defineProperty(fn, 'name', { value: name, configurable: true });
    Object.defineProperty(fn, 'length', { value: length, configurable: true });
  }

  type Policy = 'allowed' | 'allowed-muted' | 'disallowed';

  function policyForMediaElement(_element: object): Policy {
    // Zip does not block media playback, so the element is allowed to play.
    return 'allowed';
  }

  function policyForAudioContext(_context: object): Policy {
    // Zip starts an `AudioContext` without user activation.
    return 'allowed';
  }

  function policyForType(type: string): Policy {
    if (type === 'mediaelement') {
      return 'allowed';
    }
    if (type === 'audiocontext') {
      return 'allowed';
    }
    throw new TypeError(
      "Failed to execute 'getAutoplayPolicy': The provided value '" +
        type +
        "' is not a valid AutoplayPolicyMediaType",
    );
  }

  function isInterface(value: unknown, name: string): boolean {
    var record = globalThis as unknown as Record<string, unknown>;
    var ctor = record[name];
    if (typeof ctor !== 'function') {
      return false;
    }
    try {
      return value instanceof (ctor as new (...args: unknown[]) => unknown);
    } catch (error) {
      return false;
    }
  }

  var navigatorObject = (globalThis as unknown as { navigator?: object }).navigator;
  if (navigatorObject === undefined || navigatorObject === null) {
    return;
  }
  var navigatorPrototype = Object.getPrototypeOf(navigatorObject) as object | null;
  if (navigatorPrototype === null || navigatorPrototype === Object.prototype) {
    return;
  }

  var getAutoplayPolicy = function (this: unknown, argument: unknown): Policy {
    if (this !== navigatorObject) {
      throw new TypeError('Illegal invocation');
    }
    if (arguments.length < 1) {
      throw new TypeError(
        "Failed to execute 'getAutoplayPolicy' on 'Navigator': 1 argument required, but only 0 present",
      );
    }
    if (typeof argument === 'string') {
      return policyForType(argument);
    }
    if (typeof argument === 'object' && argument !== null) {
      if (isInterface(argument, 'HTMLMediaElement')) {
        return policyForMediaElement(argument as object);
      }
      if (isInterface(argument, 'AudioContext')) {
        return policyForAudioContext(argument as object);
      }
    }
    throw new TypeError(
      "Failed to execute 'getAutoplayPolicy' on 'Navigator': The provided value does not match any overload",
    );
  };
  nameAccessor(getAutoplayPolicy, 'getAutoplayPolicy', 1);
  Object.defineProperty(navigatorPrototype, 'getAutoplayPolicy', {
    value: getAutoplayPolicy,
    writable: true,
    enumerable: true,
    configurable: true,
  });
})();
