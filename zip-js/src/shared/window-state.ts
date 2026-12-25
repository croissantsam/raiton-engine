// Per-window engine state shared across realms.
//
// A window object of another realm is reachable as a normal object, but its
// private `zip:host` object is not. Cross-realm hooks and flags live in one
// state record on each window, stored under a well-known symbol so page
// scripts do not see `__zip*` string properties.

export type WindowState = Record<string, unknown>;

export var WINDOW_STATE = Symbol.for('zip.window.state');

export function windowState(windowObject: unknown): WindowState {
  if (windowObject === null || windowObject === undefined) {
    return {};
  }
  var target = windowObject as Record<PropertyKey, unknown>;
  var existing = target[WINDOW_STATE];
  if (existing !== null && existing !== undefined && typeof existing === 'object') {
    return existing as WindowState;
  }
  var state: WindowState = {};
  try {
    Object.defineProperty(windowObject, WINDOW_STATE, {
      value: state,
      writable: true,
      configurable: true,
    });
  } catch (error) {}
  return state;
}
