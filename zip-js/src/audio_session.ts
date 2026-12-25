// The Audio Session API (`navigator.audioSession` and `AudioSession`).
//
// Zip has no audio session host: no audio output device, no category routing
// and no interruption source. The session records the requested `type`
// (default "auto"), keeps `state` at "inactive", and never fires
// `statechange`. One instance exists per realm and `navigator.audioSession`
// returns it.
(function () {
  'use strict';

  var globalRecord = globalThis as unknown as Record<string, unknown>;
  if (globalRecord['AudioSession'] !== undefined) {
    return;
  }

  function AudioSession() {
    throw new TypeError('Illegal constructor');
  }

  var eventTarget = (globalThis as unknown as { EventTarget?: { prototype: object } }).EventTarget;
  if (eventTarget !== undefined && eventTarget !== null) {
    Object.setPrototypeOf(AudioSession, eventTarget);
    Object.setPrototypeOf(AudioSession.prototype, eventTarget.prototype);
  }
  Object.defineProperty(AudioSession.prototype, 'constructor', {
    value: AudioSession,
    writable: true,
    configurable: true,
  });
  Object.defineProperty(AudioSession.prototype, Symbol.toStringTag, {
    value: 'AudioSession',
    configurable: true,
  });
  Object.defineProperty(AudioSession, 'prototype', {
    value: AudioSession.prototype,
    writable: false,
    enumerable: false,
    configurable: false,
  });

  function nameAccessor(fn: object, name: string, length: number): void {
    Object.defineProperty(fn, 'name', { value: name, configurable: true });
    Object.defineProperty(fn, 'length', { value: length, configurable: true });
  }

  interface ListenerTarget {
    addEventListener: (type: string, listener: (event: unknown) => void) => void;
    removeEventListener: (type: string, listener: (event: unknown) => void) => void;
  }

  var handlers = new WeakMap<object, ((event: unknown) => void) | null>();
  var session: object = Object.create(AudioSession.prototype) as object;
  var sessionType = 'auto';

  var validTypes = [
    'auto',
    'playback',
    'transient',
    'transient-solo',
    'ambient',
    'play-and-record',
  ];

  function brandCheck(receiver: unknown): object {
    if (receiver !== session) {
      throw new TypeError('Illegal invocation');
    }
    return session;
  }

  var getType = function (this: unknown) {
    brandCheck(this);
    return sessionType;
  };
  nameAccessor(getType, 'get type', 0);
  var setType = function (this: unknown, value: unknown) {
    brandCheck(this);
    if (typeof value !== 'string' || validTypes.indexOf(value) === -1) {
      throw new TypeError(
        "Failed to execute 'type' on 'AudioSession': The provided value '" +
          String(value) +
          "' is not a valid enum value of type AudioSessionType.",
      );
    }
    sessionType = value;
  };
  nameAccessor(setType, 'set type', 1);
  Object.defineProperty(AudioSession.prototype, 'type', {
    get: getType,
    set: setType,
    enumerable: true,
    configurable: true,
  });

  var getState = function (this: unknown) {
    brandCheck(this);
    return 'inactive';
  };
  nameAccessor(getState, 'get state', 0);
  Object.defineProperty(AudioSession.prototype, 'state', {
    get: getState,
    enumerable: true,
    configurable: true,
  });

  var getOnstatechange = function (this: unknown) {
    var target = brandCheck(this);
    var handler = handlers.get(target);
    return handler === undefined ? null : handler;
  };
  nameAccessor(getOnstatechange, 'get onstatechange', 0);
  var setOnstatechange = function (this: unknown, value: unknown) {
    var target = brandCheck(this);
    var previous = handlers.get(target);
    if (previous !== undefined && previous !== null) {
      (target as ListenerTarget).removeEventListener('statechange', previous);
    }
    var next = typeof value === 'function' ? (value as (event: unknown) => void) : null;
    handlers.set(target, next);
    if (next !== null) {
      (target as ListenerTarget).addEventListener('statechange', next);
    }
  };
  nameAccessor(setOnstatechange, 'set onstatechange', 1);
  Object.defineProperty(AudioSession.prototype, 'onstatechange', {
    get: getOnstatechange,
    set: setOnstatechange,
    enumerable: true,
    configurable: true,
  });
  handlers.set(session, null);

  Object.defineProperty(globalThis, 'AudioSession', {
    value: AudioSession,
    writable: true,
    enumerable: false,
    configurable: true,
  });

  var navigatorObject = (globalThis as unknown as { navigator?: object }).navigator;
  if (navigatorObject !== undefined && navigatorObject !== null) {
    var navigatorPrototype = Object.getPrototypeOf(navigatorObject) as object | null;
    if (navigatorPrototype !== null && navigatorPrototype !== Object.prototype) {
      var getAudioSession = function (this: unknown) {
        if (this !== navigatorObject) {
          throw new TypeError('Illegal invocation');
        }
        return session;
      };
      nameAccessor(getAudioSession, 'get audioSession', 0);
      Object.defineProperty(navigatorPrototype, 'audioSession', {
        get: getAudioSession,
        enumerable: true,
        configurable: true,
      });
    }
  }
})();
