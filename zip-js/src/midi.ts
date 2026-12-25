// The `MIDIMessageEvent` interface.
(function () {
  'use strict';

  function isSharedBuffer(buffer: unknown): boolean {
    if (buffer === null || buffer === undefined || typeof buffer !== 'object') {
      return false;
    }
    if ((buffer as { growable?: unknown }).growable === true) {
      return true;
    }
    return Object.prototype.toString.call(buffer) === '[object SharedArrayBuffer]';
  }

  function MIDIMessageEvent(this: unknown, type: unknown, init: unknown) {
    if (new.target === undefined) {
      throw new TypeError("Failed to construct 'MIDIMessageEvent': use 'new'");
    }
    var initObject =
      init === undefined || init === null
        ? ({} as Record<string, unknown>)
        : (init as Record<string, unknown>);
    var data = initObject['data'];
    if (data !== undefined && data !== null && ArrayBuffer.isView(data)) {
      if (isSharedBuffer(data.buffer)) {
        throw new TypeError('MIDIMessageEvent.data must not be backed by a SharedArrayBuffer');
      }
    }
    var event = Reflect.construct(Event, [type, initObject], new.target) as Record<string, unknown>;
    Object.defineProperty(event, '__zipMidiData', {
      value: data,
      writable: true,
      configurable: true,
    });
    return event;
  }
  Object.defineProperty(MIDIMessageEvent, 'length', { value: 1, configurable: true });
  Object.defineProperty(MIDIMessageEvent.prototype, 'constructor', {
    value: MIDIMessageEvent,
    writable: true,
    configurable: true,
  });
  Object.defineProperty(MIDIMessageEvent.prototype, Symbol.toStringTag, {
    value: 'MIDIMessageEvent',
    configurable: true,
  });
  if (typeof globalThis.Event === 'function') {
    Object.setPrototypeOf(MIDIMessageEvent.prototype, globalThis.Event.prototype);
  }
  Object.defineProperty(MIDIMessageEvent.prototype, 'data', {
    get: function (this: { __zipMidiData?: unknown }) {
      var value = this.__zipMidiData;
      return value === undefined ? null : value;
    },
    enumerable: true,
    configurable: true,
  });
  (globalThis as unknown as { MIDIMessageEvent: unknown }).MIDIMessageEvent = MIDIMessageEvent;
})();
