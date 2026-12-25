import type { ListenerObject } from './window-events-types';

// The listeners of a window proxy. A proxy is not an EventTarget of the
// bindings, because those need a node of the tree, so it keeps its own list.
var LISTENERS = new WeakMap<object, Record<string, unknown[]>>();

export function listenersOf(target: object, type: string): unknown[] {
  var byType = LISTENERS.get(target);
  if (byType === undefined) {
    byType = Object.create(null) as Record<string, unknown[]>;
    LISTENERS.set(target, byType);
  }
  var key = String(type);
  var list = byType[key];
  if (list === undefined) {
    list = [];
    byType[key] = list;
  }
  return list;
}

export function dispatchWindowEvent(target: Record<string, unknown>, type: string, event: unknown) {
  var list = listenersOf(target, type).slice();
  for (var index = 0; index < list.length; index++) {
    var listener = list[index];
    try {
      if (typeof listener === 'function') listener.call(target, event);
      else if (
        listener !== null &&
        typeof listener === 'object' &&
        typeof (listener as ListenerObject).handleEvent === 'function'
      ) {
        (listener as { handleEvent(event: unknown): void }).handleEvent(event);
      }
    } catch (error) {}
  }
  var property = target['__zipOn' + type];
  if (typeof property === 'function') {
    try {
      property.call(target, event);
    } catch (error) {}
  }
}

export function dispatchMessage(target: Record<string, unknown>, event: unknown) {
  dispatchWindowEvent(target, 'message', event);
}
