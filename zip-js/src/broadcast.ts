// `BroadcastChannel`, `window.status` and `navigator.userActivation`.
import { host as zipHost } from 'zip:host';

(function () {
  'use strict';

  interface BroadcastHost {
    __zipBroadcastClasses?: boolean;
    __zipBroadcastOpen?: (name: string) => unknown;
    __zipBroadcastPost?: (id: unknown, data: unknown) => unknown;
    __zipBroadcastClose?: (id: unknown) => unknown;
  }

  interface BroadcastChannelInstance {
    __zipChannelName?: unknown;
    __zipChannelClosed?: boolean;
    __zipChannelId?: number;
    __zipChannelHandler?: unknown;
    addEventListener: (type: string, listener: unknown) => void;
    removeEventListener: (type: string, listener: unknown) => void;
    dispatchEvent: (event: Event) => boolean;
  }

  interface ActivationTree {
    isActive: boolean;
    hasBeenActive: boolean;
  }

  var host = zipHost as unknown as BroadcastHost;

  if (host.__zipBroadcastClasses === true) {
    return;
  }
  host.__zipBroadcastClasses = true;

  // Channels are registered in the host, so one page and its workers share them.
  var CHANNELS = new Map<number, BroadcastChannelInstance>();
  var BroadcastChannel = function (this: BroadcastChannelInstance, name?: unknown) {
    if (new.target === undefined) {
      throw new TypeError("Failed to construct 'BroadcastChannel': Please use the 'new' operator");
    }
    var key = name === undefined ? '' : String(name);
    Object.defineProperty(this, '__zipChannelName', {
      value: key,
      writable: false,
      enumerable: false,
      configurable: false,
    });
    Object.defineProperty(this, '__zipChannelClosed', {
      value: false,
      writable: true,
      enumerable: false,
      configurable: false,
    });
    var id = Number(host.__zipBroadcastOpen?.(key));
    Object.defineProperty(this, '__zipChannelId', {
      value: id,
      writable: false,
      enumerable: false,
      configurable: false,
    });
    CHANNELS.set(id, this);
  };
  var channelPrototype = BroadcastChannel.prototype as BroadcastChannelInstance;
  Object.setPrototypeOf(channelPrototype, EventTarget.prototype);
  Object.defineProperty(channelPrototype, 'constructor', {
    value: BroadcastChannel,
    writable: true,
    configurable: true,
  });
  Object.defineProperty(channelPrototype, Symbol.toStringTag, {
    value: 'BroadcastChannel',
    configurable: true,
  });
  Object.defineProperty(channelPrototype, 'name', {
    get: function (this: BroadcastChannelInstance) {
      return this.__zipChannelName;
    },
    configurable: true,
  });
  Object.defineProperty(channelPrototype, 'onmessage', {
    get: function (this: BroadcastChannelInstance) {
      var handler = this.__zipChannelHandler;
      return handler === undefined ? null : handler;
    },
    set: function (this: BroadcastChannelInstance, value: unknown) {
      var previous = this.__zipChannelHandler;
      if (previous !== undefined && previous !== null) {
        this.removeEventListener('message', previous);
      }
      var next = typeof value === 'function' ? value : null;
      Object.defineProperty(this, '__zipChannelHandler', {
        value: next === null ? undefined : next,
        writable: true,
        enumerable: false,
        configurable: true,
      });
      if (next !== null) {
        this.addEventListener('message', next);
      }
    },
    enumerable: true,
    configurable: true,
  });
  Object.defineProperty(channelPrototype, 'onmessageerror', {
    get: function () {
      return null;
    },
    set: function (value: unknown) {
      void value;
    },
    enumerable: true,
    configurable: true,
  });
  Object.defineProperty(channelPrototype, 'postMessage', {
    value: function postMessage(this: BroadcastChannelInstance, data: unknown) {
      if (this.__zipChannelClosed === true) {
        throw new DOMException('The channel is closed', 'InvalidStateError');
      }
      try {
        host.__zipBroadcastPost?.(this.__zipChannelId, data);
      } catch (error) {
        throw new DOMException('The object could not be cloned.', 'DataCloneError');
      }
    },
    writable: true,
    configurable: true,
  });
  Object.defineProperty(channelPrototype, 'close', {
    value: function close(this: BroadcastChannelInstance) {
      if (this.__zipChannelClosed === true) {
        return;
      }
      this.__zipChannelClosed = true;
      CHANNELS.delete(this.__zipChannelId as number);
      host.__zipBroadcastClose?.(this.__zipChannelId);
    },
    writable: true,
    configurable: true,
  });
  (globalThis as unknown as Record<string, unknown>)['__zipBroadcastDeliverEvent'] = function (
    id: unknown,
    data: unknown,
  ) {
    var channel = CHANNELS.get(Number(id));
    if (channel === undefined || channel.__zipChannelClosed === true) {
      return;
    }
    var event = new MessageEvent('message', { data: data });
    channel.dispatchEvent(event);
  };
  (globalThis as unknown as Record<string, unknown>)['BroadcastChannel'] = BroadcastChannel;

  // `window.status` is a string the page reads and writes; nothing paints it.
  if (typeof globalThis.window === 'object' && globalThis.window === globalThis) {
    var statusText = '';
    Object.defineProperty(globalThis, 'status', {
      get: function () {
        return statusText;
      },
      set: function (value: unknown) {
        statusText = String(value);
      },
      enumerable: true,
      configurable: true,
    });
  }

  // User activation belongs to one fenced tree: the page and its ordinary
  // frames share one tree, and each fenced frame starts a new one.
  function zipWindowState(): Record<string, unknown> {
    var key = Symbol.for('zip.window.state');
    var state = (globalThis as unknown as Record<PropertyKey, unknown>)[key];
    if (state === undefined || state === null || typeof state !== 'object') {
      state = {};
      try {
        Object.defineProperty(globalThis, key, {
          value: state,
          writable: true,
          configurable: true,
        });
      } catch (error) {}
    }
    return state as Record<string, unknown>;
  }
  function activationTree(): ActivationTree {
    var state = zipWindowState();
    var tree = state['activationTree'];
    if (tree === undefined || tree === null || typeof tree !== 'object') {
      var created: ActivationTree = { isActive: false, hasBeenActive: false };
      state['activationTree'] = created;
      return created;
    }
    return tree as ActivationTree;
  }
  activationTree();
  if (globalThis.navigator !== undefined && globalThis.navigator !== null) {
    var activationObject = {
      get isActive() {
        return activationTree().isActive === true;
      },
      get hasBeenActive() {
        return activationTree().hasBeenActive === true;
      },
    };
    Object.defineProperty(globalThis.navigator, 'userActivation', {
      get: function () {
        return activationObject;
      },
      enumerable: true,
      configurable: true,
    });
  }
})();
