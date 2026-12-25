import { host as zipHost } from 'zip:host';
import { EventTarget, dispatchEvent } from './dispatch';
import { createEvent, laterTask, MessageEvent, transferPorts } from './event-classes';
import { Event } from './event';
import { addEventListener, removeEventListener } from './state';

// `XMLHttpRequest` is an event target: its prototype inherits the one of
// `EventTarget`, so a dispatch at a request runs the listeners the standard
// way. The `xhr` module installs before this one.
export var xhrClass = globalThis.XMLHttpRequest;
if (
  typeof xhrClass === 'function' &&
  xhrClass.prototype !== undefined &&
  xhrClass.prototype !== null
) {
  Object.setPrototypeOf(xhrClass.prototype, EventTarget.prototype);
}

// Nodes and the document become event targets. The methods are shared, and a
// wrapper of any node of one document reaches the same listener list. A
// worker realm has no document and no node prototypes.
export var nodePrototype =
  (zipHost.__zipPrototypes as unknown as { node?: unknown } | undefined) &&
  (zipHost.__zipPrototypes as unknown as { node?: unknown }).node;
if (nodePrototype !== undefined && nodePrototype !== null) {
  Object.defineProperty(nodePrototype, 'addEventListener', {
    value: addEventListener,
    writable: true,
    configurable: true,
  });
  Object.defineProperty(nodePrototype, 'removeEventListener', {
    value: removeEventListener,
    writable: true,
    configurable: true,
  });
  Object.defineProperty(nodePrototype, 'dispatchEvent', {
    value: dispatchEvent,
    writable: true,
    configurable: true,
  });
  // The node prototype inherits from EventTarget, so the document and every
  // node stay in the DOM prototype chain and are event targets too.
  Object.setPrototypeOf(nodePrototype, EventTarget.prototype);
  // `createEvent` belongs to a document, and a document a script made is a
  // node wrapper, so the node prototype carries the method and the call checks
  // the node kind.
  function documentCreateEvent(this: { nodeType?: number }, interfaceName: unknown) {
    if (this === null || this === undefined || this.nodeType !== 9) {
      throw new TypeError('Illegal invocation');
    }
    // The event belongs to the realm of the document, also when a method of
    // another realm made the call.
    if (typeof zipHost.__zipRealmGlobalOf === 'function') {
      var realm = zipHost.__zipRealmGlobalOf(this) as
        | { Document?: { prototype?: { createEvent?: unknown } } }
        | undefined;
      var method =
        realm && realm !== globalThis && realm.Document && realm.Document.prototype
          ? realm.Document.prototype.createEvent
          : undefined;
      if (typeof method === 'function') {
        return (method as (this: unknown, name: unknown) => unknown).call(this, interfaceName);
      }
    }
    return createEvent(interfaceName);
  }
  Object.defineProperty(nodePrototype, 'createEvent', {
    value: documentCreateEvent,
    writable: true,
    configurable: true,
  });
}

// The window is an event target of its own: it ends the path of a document
// event, and a test may add a listener to it or dispatch at it. The window
// inherits the event methods from `EventTarget.prototype`, so the method
// objects are the same ones a node uses, as a browser reports them.
// A document realm gets its `Window.prototype` object from the global template
// and that prototype keeps its own prototype, so the chain below the window
// links `Window.prototype` to `EventTarget.prototype`. A worker realm builds
// its global object in script and can change its prototype directly.
try {
  Object.setPrototypeOf(globalThis, EventTarget.prototype);
} catch (error) {
  Object.setPrototypeOf(Object.getPrototypeOf(globalThis), EventTarget.prototype);
}
// The origin of a window realm for a `message` event: the serialization of
// its document's origin, or the opaque origin the sandbox gives it. The
// target origin of `postMessage` only restricts who may receive the message;
// it never becomes the event's origin.
function originOfWindow(window_: unknown): string {
  if (window_ === null || window_ === undefined || typeof window_ !== 'object') {
    return '';
  }
  var value = window_ as {
    origin?: unknown;
    location?: { origin?: unknown; href?: unknown };
  };
  try {
    if (typeof value.origin === 'string') return value.origin;
    var location_ = value.location;
    if (location_ !== null && location_ !== undefined) {
      if (typeof location_.origin === 'string') return location_.origin;
      if (typeof location_.href === 'string' && location_.href !== '') {
        return new globalThis.URL(location_.href).origin;
      }
    }
  } catch (ignored) {}
  return '';
}

// `window.postMessage` delivers a `message` event to the window in a later
// task, as the HTML standard has it.
Object.defineProperty(globalThis, 'postMessage', {
  value: function postMessage(message: unknown, targetOrigin: unknown, transfer: unknown) {
    // The event source is the realm that called `postMessage`, not the
    // realm of the window that received it. The entered context is the
    // caller when a script of another realm calls this method.
    var source = globalThis;
    if (typeof zipHost.__zipEnteredRealmGlobal === 'function') {
      try {
        var entered = zipHost.__zipEnteredRealmGlobal();
        if (entered !== null && entered !== undefined && typeof entered === 'object') {
          source = entered as unknown as typeof globalThis;
        }
      } catch (ignored) {}
    }
    if (
      Object.prototype.toString.call(message) === '[object WebAssembly.Module]' &&
      typeof zipHost.__zipCSPAllowWasmEval === 'function'
    ) {
      zipHost.__zipCSPAllowWasmEval(globalThis.document, '');
    }
    var ports: unknown[] = [];
    if (arguments.length > 2 && transfer !== undefined && transfer !== null) {
      var enteredGlobal = source as unknown as { __zipMessagePortPeers?: WeakMap<object, unknown> };
      var callerPeers =
        enteredGlobal && typeof enteredGlobal === 'object'
          ? enteredGlobal.__zipMessagePortPeers
          : undefined;
      var raw = transfer as { transfer?: unknown; length?: unknown; [index: number]: unknown };
      var list: { length?: unknown; [index: number]: unknown } = raw;
      if (typeof raw.length !== 'number' && raw.transfer !== undefined) {
        list = raw.transfer as { length?: unknown; [index: number]: unknown };
      }
      if (list !== null && list !== undefined && typeof list === 'object') {
        var length = typeof list.length === 'number' && isFinite(list.length) ? list.length : 0;
        for (var index = 0; index < length; index += 1) {
          var item = list[index];
          if (item === null || item === undefined)
            throw new TypeError('The transfer list has a null entry.');
          if (typeof item === 'object' && callerPeers !== undefined && callerPeers.has(item)) {
            ports.push(item);
            continue;
          }
          if (item instanceof ArrayBuffer || ArrayBuffer.isView(item)) continue;
          throw new DOMException('The object cannot be transferred.', 'DataCloneError');
        }
      }
    }
    var init = {
      data: message,
      origin: originOfWindow(source),
      source: source,
      ports: ports,
    };
    laterTask(function () {
      globalThis.dispatchEvent(
        new (MessageEvent as unknown as new (type: string, init: unknown) => Event)(
          'message',
          init,
        ),
      );
    });
  },
  writable: true,
  configurable: true,
});
