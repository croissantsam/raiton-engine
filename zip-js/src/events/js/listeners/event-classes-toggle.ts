import { getter, field, dictionary, member } from './event-helpers';
import { Event } from './event';
import { states, stateOf, noType, retarget } from './state';
import type { EventInitDict } from './types';

export function ToggleEvent(this: object, type: unknown, eventInitDict?: EventInitDict | null) {
  if (!(this instanceof ToggleEvent)) {
    throw new TypeError("Failed to construct 'ToggleEvent': constructor requires 'new'.");
  }
  if (arguments.length < 1) throw noType('ToggleEvent');
  var init = dictionary(eventInitDict);
  Event.call(this, type, init);
  var state = states.get(this)!;
  state.oldState = String(member(init, 'oldState', ''));
  state.newState = String(member(init, 'newState', ''));
  state.source = member(init, 'source', null);
  state.sourceRetargets = true;
}

ToggleEvent.prototype = Object.create(Event.prototype);
Object.defineProperty(ToggleEvent.prototype, 'constructor', {
  value: ToggleEvent,
  writable: true,
  configurable: true,
});
Object.defineProperty(ToggleEvent.prototype, Symbol.toStringTag, {
  value: 'ToggleEvent',
  configurable: true,
});
['oldState', 'newState'].forEach(function (name) {
  getter(ToggleEvent.prototype, name, field(name));
});
// Each attribute has its own getter function object, so each interface gets
// its own wrapper around the shared source reader.
getter(ToggleEvent.prototype, 'source', function (this: object) {
  return sourceField.call(this);
});

// A command event names the command and its invoker. During dispatch its
// source retargets against the current target, as ToggleEvent.source does.
function sourceField(this: object) {
  var state = stateOf(this);
  if (
    state.sourceRetargets === true &&
    state.dispatching === true &&
    state.currentTarget !== null &&
    state.currentTarget !== undefined
  ) {
    return retarget(state.source, state.currentTarget);
  }
  return state.source;
}

export function InterestEvent(this: object, type: unknown, eventInitDict?: EventInitDict | null) {
  if (!(this instanceof InterestEvent)) {
    throw new TypeError("Failed to construct 'InterestEvent': constructor requires 'new'.");
  }
  if (arguments.length < 1) throw noType('InterestEvent');
  var init = dictionary(eventInitDict);
  Event.call(this, type, init);
  var state = states.get(this)!;
  var source = init.source;
  state.source = source === undefined ? null : source;
  state.sourceRetargets = true;
}

InterestEvent.prototype = Object.create(Event.prototype);
Object.defineProperty(InterestEvent.prototype, 'constructor', {
  value: InterestEvent,
  writable: true,
  configurable: true,
});
Object.defineProperty(InterestEvent.prototype, Symbol.toStringTag, {
  value: 'InterestEvent',
  configurable: true,
});
getter(InterestEvent.prototype, 'source', function (this: object) {
  return sourceField.call(this);
});

export function CommandEvent(this: object, type: unknown, eventInitDict?: EventInitDict | null) {
  if (!(this instanceof CommandEvent)) {
    throw new TypeError("Failed to construct 'CommandEvent': constructor requires 'new'.");
  }
  if (arguments.length < 1) throw noType('CommandEvent');
  var init = dictionary(eventInitDict);
  Event.call(this, type, init);
  var state = states.get(this)!;
  var command = init['command'];
  state.command = command === undefined ? '' : String(command);
  var source = init.source;
  if (source === undefined || source === null) {
    state.source = null;
  } else if (typeof source !== 'object' || (source as { nodeType?: unknown }).nodeType !== 1) {
    throw new TypeError("Failed to construct 'CommandEvent': source is not an Element");
  } else {
    state.source = source;
  }
  state.sourceRetargets = true;
}

CommandEvent.prototype = Object.create(Event.prototype);
Object.defineProperty(CommandEvent.prototype, 'constructor', {
  value: CommandEvent,
  writable: true,
  configurable: true,
});
Object.defineProperty(CommandEvent.prototype, Symbol.toStringTag, {
  value: 'CommandEvent',
  configurable: true,
});
getter(CommandEvent.prototype, 'command', field('command'));
getter(CommandEvent.prototype, 'source', function (this: object) {
  return sourceField.call(this);
});
