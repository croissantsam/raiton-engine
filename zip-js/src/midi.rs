//! The Web MIDI interface subset: `MIDIMessageEvent`.
//!
//! The engine has no MIDI device source and no `navigator.requestMIDIAccess`.
//! This module gives the page the event interface so argument conversion of
//! `MIDIMessageEventInit` follows WebIDL: `data` is a `Uint8Array` without
//! `[AllowShared]`, so a view over a `SharedArrayBuffer` throws `TypeError`.

use crate::ScriptError;
use v8::PinScope;

/// The `MIDIMessageEvent` class, installed in the realm.
const CLASSES: &str = r#"
(function (zipHost) {
  'use strict';

  function isSharedBuffer(buffer) {
    if (buffer === null || buffer === undefined || typeof buffer !== 'object') {
      return false;
    }
    if (buffer.growable === true) {
      return true;
    }
    return Object.prototype.toString.call(buffer) === '[object SharedArrayBuffer]';
  }

  function MIDIMessageEvent(type, init) {
    if (!new.target) {
      throw new TypeError("Failed to construct 'MIDIMessageEvent': use 'new'");
    }
    init = init === undefined || init === null ? {} : init;
    var data = init.data;
    if (data !== undefined && data !== null && ArrayBuffer.isView(data)) {
      if (isSharedBuffer(data.buffer)) {
        throw new TypeError('MIDIMessageEvent.data must not be backed by a SharedArrayBuffer');
      }
    }
    var event = Reflect.construct(Event, [type, init], new.target);
    Object.defineProperty(event, '__zipMidiData', { value: data, writable: true, configurable: true });
    return event;
  }
  Object.defineProperty(MIDIMessageEvent, 'length', { value: 1, configurable: true });
  Object.defineProperty(MIDIMessageEvent.prototype, 'constructor', {
    value: MIDIMessageEvent, writable: true, configurable: true
  });
  Object.defineProperty(MIDIMessageEvent.prototype, Symbol.toStringTag, {
    value: 'MIDIMessageEvent', configurable: true
  });
  if (typeof globalThis.Event === 'function') {
    Object.setPrototypeOf(MIDIMessageEvent.prototype, globalThis.Event.prototype);
  }
  Object.defineProperty(MIDIMessageEvent.prototype, 'data', {
    get: function () {
      var value = this.__zipMidiData;
      return value === undefined ? null : value;
    },
    enumerable: true,
    configurable: true
  });
  globalThis.MIDIMessageEvent = MIDIMessageEvent;
})
"#;

/// Installs `MIDIMessageEvent` in the realm.
pub(crate) fn install(scope: &mut PinScope<'_, '_>) -> Result<(), ScriptError> {
    crate::js_modules::run_with_host(scope, CLASSES)
        .ok_or_else(|| crate::bindings::error("cannot install MIDIMessageEvent"))
}
