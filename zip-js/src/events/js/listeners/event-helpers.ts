import { stateOf, noType } from './state';
import type { EventState, EventInitDict } from './types';

export function getter(object: object, name: PropertyKey, read: unknown) {
  // A WebIDL attribute is enumerable on its prototype, and its getter has the
  // name `get <attribute>`.
  var getterFunction = read as () => unknown;
  if (typeof name === 'string' && typeof getterFunction === 'function') {
    try {
      Object.defineProperty(getterFunction, 'name', {
        value: 'get ' + name,
        configurable: true,
      });
    } catch (error) {}
  }
  Object.defineProperty(object, name, {
    get: getterFunction,
    configurable: true,
    enumerable: true,
  });
}

export function setter(object: object, name: PropertyKey, write: unknown) {
  Object.defineProperty(object, name, {
    set: write as (value: unknown) => void,
    configurable: true,
  });
}

export function constant(object: object, name: PropertyKey, value: unknown) {
  Object.defineProperty(object, name, {
    value: value,
    writable: false,
    enumerable: true,
    configurable: false,
  });
}

export function field(name: string) {
  return function (this: unknown) {
    return stateOf(this)[name];
  };
}

export function dictionary(init: unknown): EventInitDict {
  return init === undefined || init === null ? {} : (init as EventInitDict);
}

export function member(init: EventInitDict, name: string, fallback: unknown) {
  var value = init[name];
  return value === undefined ? fallback : value;
}

export function numberMember(init: EventInitDict, name: string) {
  var value = init[name];
  return value === undefined ? 0 : Number(value);
}

export function booleanMember(init: EventInitDict, name: string) {
  return Boolean(init[name]);
}

// A UI event view is a Window, or null.
export function windowMember(init: EventInitDict) {
  var view = init.view;
  if (view === undefined || view === null) return null;
  if (typeof view === 'object' && (view as { window?: unknown }).window === view) return view;
  throw new TypeError("Failed to construct: member view is not of type 'Window'.");
}

export function modifiers(init: EventInitDict, state: EventState) {
  state.ctrlKey = booleanMember(init, 'ctrlKey');
  state.shiftKey = booleanMember(init, 'shiftKey');
  state.altKey = booleanMember(init, 'altKey');
  state.metaKey = booleanMember(init, 'metaKey');
}

export function editableState(event: unknown, name: unknown): EventState | null {
  if (arguments.length < 1) throw noType(name);
  var state = stateOf(event);
  return state.dispatching ? null : state;
}

export function notSupported(name: unknown) {
  var message = "The interface '" + name + "' is not supported.";
  if (typeof DOMException === 'function') {
    return new DOMException(message, 'NotSupportedError');
  }
  var error = new Error(message);
  error.name = 'NotSupportedError';
  return error;
}
