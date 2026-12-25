import { getter, field, dictionary, member } from './event-helpers';
import { Event } from './event';
import { stateOf, noType, states } from './state';
import type { EventInitDict } from './types';

// `ProgressEvent` is the event of a request that moves bytes. `xhr` builds
// its progress events here so that a page can check them with `instanceof`.
// The second argument is optional, so the constructor reports one required
// argument, as `ProgressEvent.length === 1` in the interface test.
export function ProgressEvent(this: object, type: unknown) {
  if (!(this instanceof ProgressEvent)) {
    throw new TypeError("Failed to construct 'ProgressEvent': constructor requires 'new'.");
  }
  if (arguments.length < 1) throw noType('ProgressEvent');
  var eventInitDict = arguments[1];
  Event.call(this, type, eventInitDict);
  var init = eventInitDict === undefined || eventInitDict === null ? {} : eventInitDict;
  var state = stateOf(this);
  state.computable = Boolean(init.lengthComputable);
  state.loaded = init.loaded === undefined ? 0 : Number(init.loaded);
  state.total = init.total === undefined ? 0 : Number(init.total);
}

ProgressEvent.prototype = Object.create(Event.prototype);
Object.defineProperty(ProgressEvent.prototype, 'constructor', {
  value: ProgressEvent,
  writable: true,
  configurable: true,
});
// An interface object reports its prototype as a read-only property, and the
// interface test checks the descriptor of it.
Object.defineProperty(ProgressEvent, 'prototype', {
  value: ProgressEvent.prototype,
  writable: false,
  enumerable: false,
  configurable: false,
});
getter(ProgressEvent.prototype, 'lengthComputable', field('computable'));
getter(ProgressEvent.prototype, 'loaded', field('loaded'));
getter(ProgressEvent.prototype, 'total', field('total'));
(globalThis as unknown as { ProgressEvent: unknown }).ProgressEvent = ProgressEvent;

// `PopStateEvent` is the event of a history traversal. Its state is already a
// JavaScript value: the realm parses the serialized state of the entry before
// it builds the event.
// `StorageEvent` is the event of a storage area change. Its constructor and
// its legacy `initStorageEvent` carry the key, the old and new values, the
// source URL and the storage area; the defaults are those of the HTML
// standard.
export function StorageEvent(this: object, type: unknown, eventInitDict?: EventInitDict | null) {
  if (!(this instanceof StorageEvent)) {
    throw new TypeError("Failed to construct 'StorageEvent': constructor requires 'new'.");
  }
  if (arguments.length < 1) throw noType('StorageEvent');
  var init = dictionary(eventInitDict);
  Event.call(this, type, init);
  var state = states.get(this)! as unknown as Record<string, unknown>;
  var key = member(init, 'key', null);
  state['key'] = key === null ? null : String(key);
  var oldValue = member(init, 'oldValue', null);
  state['oldValue'] = oldValue === null ? null : String(oldValue);
  var newValue = member(init, 'newValue', null);
  state['newValue'] = newValue === null ? null : String(newValue);
  var url = init['url'];
  state['url'] = url === undefined ? '' : String(url);
  var area = member(init, 'storageArea', null);
  state['storageArea'] = area === null ? null : area;
}

StorageEvent.prototype = Object.create(Event.prototype);
Object.defineProperty(StorageEvent.prototype, 'constructor', {
  value: StorageEvent,
  writable: true,
  configurable: true,
});
Object.defineProperty(StorageEvent.prototype, Symbol.toStringTag, {
  value: 'StorageEvent',
  configurable: true,
});
Object.defineProperty(StorageEvent, 'length', { value: 1, configurable: true });
['key', 'oldValue', 'newValue', 'url', 'storageArea'].forEach(function (name) {
  getter(StorageEvent.prototype, name, field(name));
});
StorageEvent.prototype.initStorageEvent = function (
  this: object,
  type: unknown,
  bubbles: unknown,
  cancelable: unknown,
  key: unknown,
  oldValue: unknown,
  newValue: unknown,
  url: unknown,
  storageArea: unknown,
) {
  if (arguments.length < 1) throw noType('initStorageEvent');
  var state = stateOf(this) as unknown as Record<string, unknown>;
  if (state['dispatching']) return;
  var initEvent = (
    Event.prototype as unknown as {
      initEvent: (this: object, type: unknown, bubbles: unknown, cancelable: unknown) => void;
    }
  ).initEvent;
  initEvent.call(this, type, bubbles, cancelable);
  state['key'] = key === undefined || key === null ? null : String(key);
  state['oldValue'] = oldValue === undefined || oldValue === null ? null : String(oldValue);
  state['newValue'] = newValue === undefined || newValue === null ? null : String(newValue);
  state['url'] = url === undefined ? '' : String(url);
  state['storageArea'] = storageArea === undefined || storageArea === null ? null : storageArea;
};
Object.defineProperty(StorageEvent.prototype, 'initStorageEvent', {
  value: StorageEvent.prototype.initStorageEvent,
  writable: true,
  configurable: true,
});
Object.defineProperty(StorageEvent.prototype.initStorageEvent, 'length', {
  value: 1,
  configurable: true,
});
(globalThis as unknown as { StorageEvent: unknown }).StorageEvent = StorageEvent;

// `PopStateEvent` is the event of a history traversal. Its state is already a
// JavaScript value: the realm parses the serialized state of the entry before
// it builds the event.
export function PopStateEvent(this: object, type: unknown, eventInitDict: unknown) {
  if (!(this instanceof PopStateEvent)) {
    throw new TypeError("Failed to construct 'PopStateEvent': constructor requires 'new'.");
  }
  if (arguments.length < 1) throw noType('PopStateEvent');
  var init = dictionary(eventInitDict);
  Event.call(this, type, init);
  var state = stateOf(this);
  state.popstate = member(init, 'state', null);
  state.hasUAVisualTransition = Boolean(member(init, 'hasUAVisualTransition', false));
}

PopStateEvent.prototype = Object.create(Event.prototype);
Object.defineProperty(PopStateEvent.prototype, 'constructor', {
  value: PopStateEvent,
  writable: true,
  configurable: true,
});
getter(PopStateEvent.prototype, 'state', field('popstate'));
getter(PopStateEvent.prototype, 'hasUAVisualTransition', field('hasUAVisualTransition'));
(globalThis as unknown as { PopStateEvent: unknown }).PopStateEvent = PopStateEvent;
