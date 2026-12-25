import { getter, field, dictionary, member, numberMember } from './event-helpers';
import { Event } from './event';
import { states, stateOf, noType } from './state';
import type { EventInitDict } from './types';
import { UIEvent } from './ui-events';

export function ErrorEvent(this: object, type: unknown, eventInitDict: unknown) {
  if (!(this instanceof ErrorEvent)) {
    throw new TypeError("Failed to construct 'ErrorEvent': constructor requires 'new'.");
  }
  if (arguments.length < 1) throw noType('ErrorEvent');
  var init = dictionary(eventInitDict);
  Event.call(this, type, init);
  var state = states.get(this)!;
  state.message = String(member(init, 'message', ''));
  state.filename = String(member(init, 'filename', ''));
  state.lineno = numberMember(init, 'lineno');
  state.colno = numberMember(init, 'colno');
  var error = init.error;
  state.error = error === undefined ? null : error;
}

ErrorEvent.prototype = Object.create(Event.prototype);
Object.defineProperty(ErrorEvent.prototype, 'constructor', {
  value: ErrorEvent,
  writable: true,
  configurable: true,
});
['message', 'filename', 'lineno', 'colno', 'error'].forEach(function (name) {
  getter(ErrorEvent.prototype, name, field(name));
});
Object.defineProperty(ErrorEvent.prototype, Symbol.toStringTag, {
  value: 'ErrorEvent',
  configurable: true,
});

export function ClipboardEvent(this: object, type: unknown, eventInitDict: unknown) {
  if (!(this instanceof ClipboardEvent)) {
    throw new TypeError("Failed to construct 'ClipboardEvent': Please use the 'new' operator.");
  }
  if (arguments.length < 1) throw noType('ClipboardEvent');
  var init = dictionary(eventInitDict);
  Event.call(this, type, init);
  var state = states.get(this)!;
  state.clipboardData = member(init, 'clipboardData', null);
}

ClipboardEvent.prototype = Object.create(Event.prototype);
Object.defineProperty(ClipboardEvent.prototype, 'constructor', {
  value: ClipboardEvent,
  writable: true,
  configurable: true,
});
Object.defineProperty(ClipboardEvent.prototype, Symbol.toStringTag, {
  value: 'ClipboardEvent',
  configurable: true,
});
getter(ClipboardEvent.prototype, 'clipboardData', function (this: object) {
  return stateOf(this).clipboardData;
});
(globalThis as unknown as { ClipboardEvent: unknown }).ClipboardEvent = ClipboardEvent;

export function BeforeUnloadEvent(
  this: object,
  type: unknown,
  eventInitDict?: EventInitDict | null,
) {
  if (!(this instanceof BeforeUnloadEvent)) {
    throw new TypeError("Failed to construct 'BeforeUnloadEvent': constructor requires 'new'.");
  }
  if (arguments.length < 1) throw noType('BeforeUnloadEvent');
  Event.call(this, type, dictionary(eventInitDict));
  states.get(this)!['returnValue'] = '';
}

BeforeUnloadEvent.prototype = Object.create(Event.prototype);
Object.defineProperty(BeforeUnloadEvent.prototype, 'constructor', {
  value: BeforeUnloadEvent,
  writable: true,
  configurable: true,
});
Object.defineProperty(BeforeUnloadEvent.prototype, Symbol.toStringTag, {
  value: 'BeforeUnloadEvent',
  configurable: true,
});
Object.defineProperty(BeforeUnloadEvent.prototype, 'returnValue', {
  get: function (this: object) {
    return stateOf(this)['returnValue'];
  },
  set: function (this: object, value: unknown) {
    stateOf(this)['returnValue'] = String(value);
  },
  enumerable: true,
  configurable: true,
});
(globalThis as unknown as { BeforeUnloadEvent: unknown }).BeforeUnloadEvent = BeforeUnloadEvent;

export function HashChangeEvent(this: object, type: unknown, eventInitDict?: EventInitDict | null) {
  if (!(this instanceof HashChangeEvent)) {
    throw new TypeError("Failed to construct 'HashChangeEvent': constructor requires 'new'.");
  }
  if (arguments.length < 1) throw noType('HashChangeEvent');
  var init = dictionary(eventInitDict);
  Event.call(this, type, init);
  var state = states.get(this)!;
  state['oldURL'] = String(member(init, 'oldURL', ''));
  state['newURL'] = String(member(init, 'newURL', ''));
}

HashChangeEvent.prototype = Object.create(Event.prototype);
Object.defineProperty(HashChangeEvent.prototype, 'constructor', {
  value: HashChangeEvent,
  writable: true,
  configurable: true,
});
Object.defineProperty(HashChangeEvent.prototype, Symbol.toStringTag, {
  value: 'HashChangeEvent',
  configurable: true,
});
getter(HashChangeEvent.prototype, 'oldURL', field('oldURL'));
getter(HashChangeEvent.prototype, 'newURL', field('newURL'));
(globalThis as unknown as { HashChangeEvent: unknown }).HashChangeEvent = HashChangeEvent;

export function DeviceMotionEvent(
  this: object,
  type: unknown,
  eventInitDict?: EventInitDict | null,
) {
  if (!(this instanceof DeviceMotionEvent)) {
    throw new TypeError("Failed to construct 'DeviceMotionEvent': constructor requires 'new'.");
  }
  if (arguments.length < 1) throw noType('DeviceMotionEvent');
  Event.call(this, type, dictionary(eventInitDict));
}

DeviceMotionEvent.prototype = Object.create(Event.prototype);
Object.defineProperty(DeviceMotionEvent.prototype, 'constructor', {
  value: DeviceMotionEvent,
  writable: true,
  configurable: true,
});
Object.defineProperty(DeviceMotionEvent.prototype, Symbol.toStringTag, {
  value: 'DeviceMotionEvent',
  configurable: true,
});
(globalThis as unknown as { DeviceMotionEvent: unknown }).DeviceMotionEvent = DeviceMotionEvent;

export function DeviceOrientationEvent(
  this: object,
  type: unknown,
  eventInitDict?: EventInitDict | null,
) {
  if (!(this instanceof DeviceOrientationEvent)) {
    throw new TypeError(
      "Failed to construct 'DeviceOrientationEvent': constructor requires 'new'.",
    );
  }
  if (arguments.length < 1) throw noType('DeviceOrientationEvent');
  Event.call(this, type, dictionary(eventInitDict));
}

DeviceOrientationEvent.prototype = Object.create(Event.prototype);
Object.defineProperty(DeviceOrientationEvent.prototype, 'constructor', {
  value: DeviceOrientationEvent,
  writable: true,
  configurable: true,
});
Object.defineProperty(DeviceOrientationEvent.prototype, Symbol.toStringTag, {
  value: 'DeviceOrientationEvent',
  configurable: true,
});
(globalThis as unknown as { DeviceOrientationEvent: unknown }).DeviceOrientationEvent =
  DeviceOrientationEvent;

// A legacy `TextEvent` is a UI event that carries a data string. The
// `document.createEvent('TextEvent')` alias still asks for the interface.
export function TextEvent(this: object, type: unknown, eventInitDict?: EventInitDict | null) {
  if (!(this instanceof TextEvent)) {
    throw new TypeError("Failed to construct 'TextEvent': constructor requires 'new'.");
  }
  if (arguments.length < 1) throw noType('TextEvent');
  var init = dictionary(eventInitDict);
  UIEvent.call(this, type, init);
  states.get(this)!.data = String(member(init, 'data', ''));
}

TextEvent.prototype = Object.create(UIEvent.prototype);
Object.defineProperty(TextEvent.prototype, 'constructor', {
  value: TextEvent,
  writable: true,
  configurable: true,
});
Object.defineProperty(TextEvent.prototype, Symbol.toStringTag, {
  value: 'TextEvent',
  configurable: true,
});
getter(TextEvent.prototype, 'data', field('data'));
(globalThis as unknown as { TextEvent: unknown }).TextEvent = TextEvent;

export function GamepadEvent(this: object, type: unknown, eventInitDict?: EventInitDict | null) {
  if (!(this instanceof GamepadEvent)) {
    throw new TypeError("Failed to construct 'GamepadEvent': constructor requires 'new'.");
  }
  if (arguments.length < 1) throw noType('GamepadEvent');
  var init = dictionary(eventInitDict);
  Event.call(this, type, init);
  states.get(this)!['gamepad'] = member(init, 'gamepad', null);
}

GamepadEvent.prototype = Object.create(Event.prototype);
Object.defineProperty(GamepadEvent.prototype, 'constructor', {
  value: GamepadEvent,
  writable: true,
  configurable: true,
});
Object.defineProperty(GamepadEvent.prototype, Symbol.toStringTag, {
  value: 'GamepadEvent',
  configurable: true,
});
getter(GamepadEvent.prototype, 'gamepad', field('gamepad'));
(globalThis as unknown as { GamepadEvent: unknown }).GamepadEvent = GamepadEvent;

export function AnimationEvent(this: object, type: unknown, eventInitDict?: EventInitDict | null) {
  if (!(this instanceof AnimationEvent)) {
    throw new TypeError("Failed to construct 'AnimationEvent': constructor requires 'new'.");
  }
  if (arguments.length < 1) throw noType('AnimationEvent');
  var init = dictionary(eventInitDict);
  Event.call(this, type, init);
  var state = states.get(this)!;
  state['animationName'] = String(member(init, 'animationName', ''));
  state['elapsedTime'] = init['elapsedTime'] === undefined ? 0 : Number(init['elapsedTime']);
  state['pseudoElement'] = String(member(init, 'pseudoElement', ''));
}

AnimationEvent.prototype = Object.create(Event.prototype);
Object.defineProperty(AnimationEvent.prototype, 'constructor', {
  value: AnimationEvent,
  writable: true,
  configurable: true,
});
Object.defineProperty(AnimationEvent.prototype, Symbol.toStringTag, {
  value: 'AnimationEvent',
  configurable: true,
});
getter(AnimationEvent.prototype, 'animationName', field('animationName'));
getter(AnimationEvent.prototype, 'elapsedTime', field('elapsedTime'));
getter(AnimationEvent.prototype, 'pseudoElement', field('pseudoElement'));
(globalThis as unknown as { AnimationEvent: unknown }).AnimationEvent = AnimationEvent;

export function TransitionEvent(this: object, type: unknown, eventInitDict?: EventInitDict | null) {
  if (!(this instanceof TransitionEvent)) {
    throw new TypeError("Failed to construct 'TransitionEvent': constructor requires 'new'.");
  }
  if (arguments.length < 1) throw noType('TransitionEvent');
  var init = dictionary(eventInitDict);
  Event.call(this, type, init);
  var state = states.get(this)!;
  state['propertyName'] = String(member(init, 'propertyName', ''));
  state['elapsedTime'] = init['elapsedTime'] === undefined ? 0 : Number(init['elapsedTime']);
  state['pseudoElement'] = String(member(init, 'pseudoElement', ''));
}

TransitionEvent.prototype = Object.create(Event.prototype);
Object.defineProperty(TransitionEvent.prototype, 'constructor', {
  value: TransitionEvent,
  writable: true,
  configurable: true,
});
Object.defineProperty(TransitionEvent.prototype, Symbol.toStringTag, {
  value: 'TransitionEvent',
  configurable: true,
});
getter(TransitionEvent.prototype, 'propertyName', field('propertyName'));
getter(TransitionEvent.prototype, 'elapsedTime', field('elapsedTime'));
getter(TransitionEvent.prototype, 'pseudoElement', field('pseudoElement'));
(globalThis as unknown as { TransitionEvent: unknown }).TransitionEvent = TransitionEvent;
