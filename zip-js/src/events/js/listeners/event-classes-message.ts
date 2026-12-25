import { getter, field, dictionary, member } from './event-helpers';
import { Event } from './event';
import { states, noType } from './state';
import type { EventInitDict } from './types';
import { toSequence } from '../../../shared/sequence';

export function MessageEvent(this: object, type: unknown, eventInitDict?: EventInitDict | null) {
  if (!(this instanceof MessageEvent)) {
    throw new TypeError("Failed to construct 'MessageEvent': constructor requires 'new'.");
  }
  if (arguments.length < 1) throw noType('MessageEvent');
  var init = dictionary(eventInitDict);
  Event.call(this, type, init);
  var state = states.get(this)!;
  state.data = Object.prototype.hasOwnProperty.call(init, 'data') ? init.data : null;
  state.origin = String(member(init, 'origin', ''));
  state.lastEventId = String(member(init, 'lastEventId', ''));
  state.source = member(init, 'source', null);
  var ports = toSequence(member(init, 'ports', []), function (item: unknown) {
    return item;
  });
  state.ports = Object.freeze(ports);
}

MessageEvent.prototype = Object.create(Event.prototype);
Object.defineProperty(MessageEvent.prototype, 'constructor', {
  value: MessageEvent,
  writable: true,
  configurable: true,
});
Object.defineProperty(MessageEvent.prototype, Symbol.toStringTag, {
  value: 'MessageEvent',
  configurable: true,
});
['data', 'origin', 'lastEventId', 'source', 'ports'].forEach(function (name) {
  getter(MessageEvent.prototype, name, field(name));
});
