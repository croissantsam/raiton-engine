import { host as zipHost } from 'zip:host';
import { setupPopupViewport } from './popup-viewport';
import type { WindowProxyState } from './window-events-types';
import { listenersOf, dispatchWindowEvent, dispatchMessage } from './window-events-listeners';
import { popupDocument, windowDocument } from './window-events-documents';
import { processAutofocus } from './window-events-autofocus';

var view = globalThis;

export function WindowProxy(
  this: WindowProxyState,
  id: number,
  href: unknown,
  name: unknown,
  opener: unknown,
  referrer?: unknown,
  policy?: unknown,
) {
  Object.defineProperty(this, '__zipWindowId', { value: id, configurable: true });
  if (typeof referrer === 'string') {
    Object.defineProperty(this, '__zipPopupReferrer', { value: referrer, configurable: true });
  }
  if (typeof policy === 'string') {
    Object.defineProperty(this, '__zipPopupPolicy', { value: policy, configurable: true });
  }
  Object.defineProperty(this, '__zipWindowName', { value: name, configurable: true });
  Object.defineProperty(this, '__zipWindowOpener', { value: opener, configurable: true });
  Object.defineProperty(this, 'location', {
    value: {
      href: href,
      toString: function () {
        return href;
      },
    },
    writable: false,
    configurable: true,
  });
  // The `opener` of a window proxy is an own accessor, and the first write
  // replaces it with a data property, as the WindowProxy object does.
  Object.defineProperty(this, 'opener', {
    get: function (this: WindowProxyState) {
      return this.__zipWindowOpener;
    },
    enumerable: true,
    configurable: true,
  });

  // The document of an empty window or of a `data:` address lives in this
  // realm, and the first read builds it. Another address has no document.
  var proxy: WindowProxyState = this;
  Object.defineProperty(this, 'document', {
    get: function () {
      if (proxy.__zipDocument === undefined) {
        var made = popupDocument(href, proxy.__zipPopupReferrer, proxy.__zipPopupPolicy);
        if (made === null || made === undefined) {
          made = windowDocument(href);
          if (made !== null && made !== undefined) {
            try {
              (made as unknown as { __zipDefaultView?: unknown }).__zipDefaultView = proxy;
            } catch (error) {}
          }
        }
        proxy.__zipDocument = made;
      }
      return proxy.__zipDocument;
    },
    configurable: true,
  });

  setupPopupViewport(proxy as unknown as Record<string, unknown>, function (type: string) {
    return listenersOf(proxy, type);
  });

  // A proxy delivers `message` to its own listeners: the page that holds it
  // is the only realm it has.
  Object.defineProperty(this, 'postMessage', {
    value: function postMessage(data: unknown, targetOrigin: unknown) {
      var init = {
        data: data,
        origin: targetOrigin === undefined || targetOrigin === null ? '' : String(targetOrigin),
        source: view,
      };
      var deliver = function () {
        var event = new MessageEvent('message', init as unknown as MessageEventInit);
        dispatchMessage(proxy, event);
      };
      if (typeof setTimeout === 'function') setTimeout(deliver, 0);
      else deliver();
    },
    writable: true,
    configurable: true,
  });
  Object.defineProperty(this, 'addEventListener', {
    value: function addEventListener(type: string, listener: unknown) {
      if (listener === null || listener === undefined) return;
      var list = listenersOf(proxy, type);
      if (list.indexOf(listener) < 0) list.push(listener);
    },
    writable: true,
    configurable: true,
  });
  Object.defineProperty(this, 'removeEventListener', {
    value: function removeEventListener(type: string, listener: unknown) {
      var list = listenersOf(proxy, type);
      var index = list.indexOf(listener);
      if (index >= 0) list.splice(index, 1);
    },
    writable: true,
    configurable: true,
  });
  Object.defineProperty(this, 'onmessage', {
    get: function () {
      return proxy.__zipOnMessage;
    },
    set: function (value: unknown) {
      proxy.__zipOnMessage = value;
    },
    enumerable: true,
    configurable: true,
  });
  Object.defineProperty(this, 'onload', {
    get: function () {
      return proxy.__zipOnload;
    },
    set: function (value: unknown) {
      proxy.__zipOnload = value;
    },
    enumerable: true,
    configurable: true,
  });
  // The document of an opened window finishes loading in a later task.
  if (typeof setTimeout === 'function') {
    setTimeout(function () {
      if (proxy.__zipClosed === true) return;
      var event: Event | { type: string; target: WindowProxyState };
      try {
        event = new Event('load');
      } catch (error) {
        event = { type: 'load', target: proxy };
      }
      try {
        Object.defineProperty(event, 'target', { value: proxy });
      } catch (error) {}
      dispatchWindowEvent(proxy, 'load', event);
    }, 0);
  }
}

// The window proxy semantics a plain object cannot carry: a write of `opener`
// replaces the accessor of the object with the value.
export function windowProxy(object: object): WindowProxyState {
  return new Proxy(object, {
    set: function (target: WindowProxyState, key: string | symbol, value: unknown) {
      if (key === 'opener') {
        Object.defineProperty(target, 'opener', {
          value: value,
          writable: true,
          enumerable: true,
          configurable: true,
        });
        return true;
      }
      (target as unknown as Record<string | symbol, unknown>)[key] = value;
      return true;
    },
    // The WindowProxy keeps its prototype: a new prototype is refused, and
    // the same prototype is accepted.
    setPrototypeOf: function (target: object, prototype: object | null) {
      return Reflect.getPrototypeOf(target) === prototype;
    },
  }) as WindowProxyState;
}

export function installWindowProxy(): void {
  ['window', 'self', 'top', 'parent'].forEach(function (name: string) {
    Object.defineProperty(WindowProxy.prototype, name, {
      get: function (this: WindowProxyState) {
        return this;
      },
      configurable: true,
    });
  });

  Object.defineProperty(WindowProxy.prototype, 'closed', {
    get: function (this: WindowProxyState) {
      if (this.__zipClosed === true) return true;
      return zipHost.__zipWindowClosed(this.__zipWindowId) === true;
    },
    configurable: true,
  });

  ['localStorage', 'sessionStorage'].forEach(function (name: string) {
    Object.defineProperty(WindowProxy.prototype, name, {
      get: function (this: WindowProxyState) {
        var documentObject = this.document;
        var defaultValue =
          documentObject && (documentObject as { defaultView?: unknown }).defaultView;
        if (defaultValue === null || defaultValue === undefined) return undefined;
        return (defaultValue as Record<string, unknown>)[name];
      },
      enumerable: true,
      configurable: true,
    });
  });

  Object.defineProperty(WindowProxy.prototype, 'onresize', {
    get: function (this: WindowProxyState) {
      return this['__zipOnresize'];
    },
    set: function (this: WindowProxyState, value: unknown) {
      this['__zipOnresize'] = typeof value === 'function' ? value : null;
    },
    enumerable: true,
    configurable: true,
  });

  Object.defineProperty(WindowProxy.prototype, 'name', {
    get: function (this: WindowProxyState) {
      return this.__zipWindowName;
    },
    set: function (this: WindowProxyState, value: unknown) {
      this.__zipWindowName = String(value);
    },
    configurable: true,
  });

  Object.defineProperty(WindowProxy.prototype, 'opener', {
    get: function (this: WindowProxyState) {
      return this.__zipWindowOpener;
    },
    configurable: true,
  });

  Object.defineProperty(WindowProxy.prototype, 'length', {
    get: function () {
      return 0;
    },
    configurable: true,
  });

  Object.defineProperty(WindowProxy.prototype, 'open', {
    value: function open(url: string | URL, target?: string, features?: string) {
      return globalThis.open(url, target, features);
    },
    writable: true,
    configurable: true,
  });

  Object.defineProperty(WindowProxy.prototype, 'close', {
    value: function close(this: WindowProxyState) {
      this.__zipClosed = true;
      zipHost.__zipWindowClose(this.__zipWindowId);
    },
    writable: true,
    configurable: true,
  });

  Object.defineProperty(WindowProxy.prototype, 'focus', {
    value: function focus() {},
    writable: true,
    configurable: true,
  });
  Object.defineProperty(WindowProxy.prototype, 'fetch', {
    value: function fetch(input: unknown, init?: unknown) {
      if (typeof globalThis.fetch !== 'function') {
        return Promise.reject(new TypeError('fetch is not supported'));
      }
      return (globalThis.fetch as unknown as (input: unknown, init?: unknown) => Promise<unknown>)(
        input,
        init,
      );
    },
    writable: true,
    configurable: true,
  });
  Object.defineProperty(WindowProxy.prototype, 'blur', {
    value: function blur() {},
    writable: true,
    configurable: true,
  });
  Object.defineProperty(view, 'focus', {
    value: function focus() {},
    writable: true,
    configurable: true,
  });
  Object.defineProperty(view, 'blur', {
    value: function blur() {},
    writable: true,
    configurable: true,
  });

  Object.defineProperty(WindowProxy.prototype, 'requestAnimationFrame', {
    value: function requestAnimationFrame(
      this: WindowProxyState,
      callback: ((time: number) => void) | null,
    ) {
      var target: WindowProxyState = this;
      var run = function (time: number) {
        try {
          processAutofocus(target.document);
        } catch (error) {}
        if (typeof callback === 'function') callback.call(globalThis, time);
      };
      if (typeof globalThis.requestAnimationFrame === 'function') {
        return globalThis.requestAnimationFrame(run);
      }
      if (typeof setTimeout === 'function') {
        return setTimeout(function () {
          run(Date.now());
        }, 0);
      }
      run(Date.now());
      return 0;
    },
    writable: true,
    configurable: true,
  });

  Object.defineProperty(WindowProxy.prototype, 'cancelAnimationFrame', {
    value: function cancelAnimationFrame(id: number) {
      if (typeof globalThis.cancelAnimationFrame === 'function') {
        globalThis.cancelAnimationFrame(id);
      }
    },
    writable: true,
    configurable: true,
  });
}
