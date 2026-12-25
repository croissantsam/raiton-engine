// PushMessageData, the push events and the service-worker push dispatch.
import type { PushHost } from './30-push-helpers';
import {
  binaryToBytes,
  bytesToBinary,
  defineMethod,
  installInterface,
  toBytes,
} from './30-push-helpers';

export type PushEventConstructor = new (type: string, init?: unknown) => Event;

export function installPushEvents(host: PushHost): { PushEvent: PushEventConstructor } {
  var globalObject = globalThis as unknown as Record<string, unknown>;
  var EventCtor = globalThis.Event as unknown as { prototype: object } | undefined;
  var ExtendableCtor = globalObject['ExtendableEvent'] as unknown as
    | { prototype: object }
    | undefined;
  var eventParentProto =
    ExtendableCtor !== undefined && ExtendableCtor !== null
      ? ExtendableCtor.prototype
      : EventCtor !== undefined
        ? EventCtor.prototype
        : Object.prototype;

  // ---- PushMessageData ----------------------------------------------------

  var MESSAGE_BYTES = new WeakMap<object, Uint8Array>();

  function PushMessageData() {
    throw new TypeError('Illegal constructor');
  }
  var messageProto = installInterface('PushMessageData', PushMessageData, null);
  if (host.__zipWorkerService !== true) {
    // PushMessageData is exposed in service workers only.
    try {
      delete globalObject['PushMessageData'];
    } catch (error) {}
  }

  function messageData(bytes: Uint8Array): object {
    var data = Object.create(messageProto) as object;
    MESSAGE_BYTES.set(data, bytes);
    return data;
  }

  function messageBytes(target: object): Uint8Array {
    var bytes = MESSAGE_BYTES.get(target);
    if (bytes === undefined) throw new TypeError('Illegal invocation');
    return bytes;
  }

  defineMethod(
    messageProto,
    'arrayBuffer',
    function arrayBuffer(this: object) {
      var bytes = messageBytes(this);
      return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
    },
    0,
  );
  defineMethod(
    messageProto,
    'blob',
    function blob(this: object) {
      var bytes = messageBytes(this);
      var type = 'application/octet-stream';
      if (typeof globalThis.Blob === 'function') {
        return new globalThis.Blob([bytes], { type: type });
      }
      return {
        type: type,
        size: bytes.length,
        arrayBuffer: function () {
          return Promise.resolve(bytes.slice().buffer);
        },
      };
    },
    0,
  );
  defineMethod(
    messageProto,
    'bytes',
    function bytes(this: object) {
      return messageBytes(this).slice();
    },
    0,
  );
  defineMethod(
    messageProto,
    'json',
    function json(this: object) {
      var text =
        typeof TextDecoder === 'function'
          ? new TextDecoder('utf-8').decode(messageBytes(this))
          : bytesToBinary(messageBytes(this));
      return JSON.parse(text);
    },
    0,
  );
  defineMethod(
    messageProto,
    'text',
    function text(this: object) {
      if (typeof TextDecoder === 'function') {
        return new TextDecoder('utf-8').decode(messageBytes(this));
      }
      return bytesToBinary(messageBytes(this));
    },
    0,
  );

  // ---- events -------------------------------------------------------------

  function newBaseEvent(type: string): Record<string, unknown> {
    if (EventCtor !== undefined && EventCtor !== null) {
      var event = new (globalThis.Event as unknown as new (type: string) => object)(type);
      return event as unknown as Record<string, unknown>;
    }
    return { type: type, bubbles: false, cancelable: false, isTrusted: false };
  }

  function PushEvent(type: string, init?: unknown) {
    if (arguments.length < 1) {
      throw new TypeError(
        "Failed to construct 'PushEvent': 1 argument required, but only 0 present.",
      );
    }
    var event = newBaseEvent(String(type)) as unknown as object;
    Object.setPrototypeOf(event, PushEvent.prototype);
    var rawData: unknown = undefined;
    if (init !== undefined && init !== null && typeof init === 'object') {
      rawData = (init as { data?: unknown }).data;
    }
    var data: object | null = null;
    if (rawData !== undefined && rawData !== null) {
      data = messageData(new Uint8Array(toBytes(rawData)));
    }
    Object.defineProperty(event, 'data', {
      value: data,
      writable: false,
      enumerable: true,
      configurable: true,
    });
    return event;
  }
  var pushEventProto = Object.create(eventParentProto);
  (PushEvent as unknown as { prototype: object }).prototype = pushEventProto;
  Object.defineProperty(pushEventProto, 'constructor', {
    value: PushEvent,
    writable: true,
    configurable: true,
  });
  Object.defineProperty(pushEventProto, Symbol.toStringTag, {
    value: 'PushEvent',
    configurable: true,
  });
  if (host.__zipWorkerService === true) {
    Object.defineProperty(globalObject, 'PushEvent', {
      value: PushEvent,
      writable: true,
      enumerable: true,
      configurable: true,
    });
  }

  function PushSubscriptionChangeEvent(type: string, init?: unknown) {
    if (arguments.length < 1) {
      throw new TypeError(
        "Failed to construct 'PushSubscriptionChangeEvent': 1 argument required.",
      );
    }
    var event = newBaseEvent(String(type)) as unknown as object;
    Object.setPrototypeOf(event, PushSubscriptionChangeEvent.prototype);
    var source =
      init !== undefined && init !== null && typeof init === 'object'
        ? (init as { newSubscription?: unknown; oldSubscription?: unknown })
        : ({} as { newSubscription?: unknown; oldSubscription?: unknown });
    Object.defineProperty(event, 'newSubscription', {
      value: source.newSubscription === undefined ? null : source.newSubscription,
      writable: false,
      enumerable: true,
      configurable: true,
    });
    Object.defineProperty(event, 'oldSubscription', {
      value: source.oldSubscription === undefined ? null : source.oldSubscription,
      writable: false,
      enumerable: true,
      configurable: true,
    });
    return event;
  }
  var changeEventProto = Object.create(eventParentProto);
  (PushSubscriptionChangeEvent as unknown as { prototype: object }).prototype = changeEventProto;
  Object.defineProperty(changeEventProto, 'constructor', {
    value: PushSubscriptionChangeEvent,
    writable: true,
    configurable: true,
  });
  Object.defineProperty(changeEventProto, Symbol.toStringTag, {
    value: 'PushSubscriptionChangeEvent',
    configurable: true,
  });
  if (host.__zipWorkerService === true) {
    Object.defineProperty(globalObject, 'PushSubscriptionChangeEvent', {
      value: PushSubscriptionChangeEvent,
      writable: true,
      enumerable: true,
      configurable: true,
    });
  }

  return { PushEvent: PushEvent as unknown as PushEventConstructor };
}

// ---- service worker push dispatch ----------------------------------------

export function installServiceWorkerPush(PushEventCtor: PushEventConstructor): void {
  var pushHandlers = new WeakMap<object, unknown>();
  var subscriptionsHandlers = new WeakMap<object, unknown>();
  function defineGlobalHandler(name: string, handlers: WeakMap<object, unknown>): void {
    var type = name.slice(2);
    Object.defineProperty(globalThis, name, {
      get: function () {
        var handler = handlers.get(globalThis as object);
        return handler === undefined ? null : handler;
      },
      set: function (value: unknown) {
        var previous = handlers.get(globalThis as object);
        if (typeof previous === 'function') {
          try {
            (globalThis as unknown as EventTarget).removeEventListener(
              type,
              previous as EventListener,
            );
          } catch (error) {}
        }
        if (typeof value === 'function') {
          handlers.set(globalThis as object, value);
          try {
            (globalThis as unknown as EventTarget).addEventListener(type, value as EventListener);
          } catch (error) {}
        } else {
          handlers.set(globalThis as object, null);
        }
      },
      enumerable: true,
      configurable: true,
    });
  }
  defineGlobalHandler('onpush', pushHandlers);
  defineGlobalHandler('onpushsubscriptionchange', subscriptionsHandlers);

  Object.defineProperty(globalThis, '__zipSwDispatchPush', {
    value: function (dataText: unknown): void {
      var init: { data?: Uint8Array } = {};
      if (typeof dataText === 'string') {
        init.data = binaryToBytes(dataText);
      } else {
        init = {};
      }
      var event = new PushEventCtor('push', init);
      try {
        (globalThis as unknown as EventTarget).dispatchEvent(event);
      } catch (error) {}
    },
    writable: false,
    enumerable: false,
    configurable: false,
  });
}
