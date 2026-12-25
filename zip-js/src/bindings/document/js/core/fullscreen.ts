import { Document } from './document-class';
import { windowState } from '../../../../shared/window-state';
import {
  enterFullscreen,
  exitFullscreen,
  screenIdOf,
  screensFor,
} from '../../../../shared/window-management';

// The fullscreen element of each document object; an absent key is `null`.
var FULLSCREEN = new WeakMap<object, Element>();
// A document with a request or an exit still pending.
var PENDING = new WeakMap<object, boolean>();

function fullscreenOf(document_: unknown): Element | null {
  if (document_ === null || typeof document_ !== 'object') return null;
  return FULLSCREEN.get(document_) ?? null;
}

function notify(target: EventTarget) {
  // `fullscreenchange` fires at the fullscreen element and bubbles to the
  // document, as a trusted event with `composed`.
  var event = new Event('fullscreenchange', {
    bubbles: true,
    cancelable: false,
    composed: true,
  });
  var trustEvent = windowState(globalThis)['trustEvent'];
  if (typeof trustEvent === 'function') {
    try {
      trustEvent(event);
    } catch (error) {}
  }
  target.dispatchEvent(event);
}

// Zip has no window manager, so a fullscreen element changes only the state of
// its document: `fullscreenElement` names it and `fullscreenchange` fires when
// the request settles. A request consumes the transient user activation, as a
// browser does.
export function installFullscreen(): void {
  Object.defineProperty(Document.prototype, 'fullscreenElement', {
    get: function (this: Document) {
      return fullscreenOf(this);
    },
    configurable: true,
  });
  Object.defineProperty(Document.prototype, 'fullscreenEnabled', {
    get: function (this: Document) {
      if (this === null || this === undefined || typeof this !== 'object' || this.nodeType !== 9) {
        throw new TypeError(
          "Failed to execute 'fullscreenEnabled' on 'Document': Illegal invocation",
        );
      }
      // A document without a browsing context can never be fullscreen.
      return this.defaultView !== null && this.defaultView !== undefined;
    },
    // `[LegacyLenientSetter]`: a write does nothing, on any receiver.
    set: function () {},
    enumerable: true,
    configurable: true,
  });
  Object.defineProperty(Document.prototype, 'exitFullscreen', {
    value: function (this: Document) {
      if (this === null || typeof this !== 'object') {
        return Promise.reject(new TypeError('Illegal invocation'));
      }
      var document_ = this;
      var element = fullscreenOf(document_);
      if (element === null) {
        return Promise.reject(new TypeError('The document is not fullscreen'));
      }
      var target = element as Element;
      var key = document_ as unknown as object;
      if (PENDING.get(key) === true) {
        return Promise.reject(new TypeError('A fullscreen request is pending'));
      }
      PENDING.set(key, true);
      return new Promise(function (resolve) {
        void Promise.resolve().then(function () {
          PENDING.set(key, false);
          FULLSCREEN.delete(key);
          exitFullscreen(globalThis);
          notify(target);
          resolve(undefined);
        });
      });
    },
    writable: true,
    configurable: true,
  });
  Object.defineProperty(Element.prototype, 'requestFullscreen', {
    value: function (this: Element, options?: unknown) {
      var element = this;
      if (element === null || typeof element !== 'object' || element.nodeType !== 1) {
        return Promise.reject(new TypeError('Illegal invocation'));
      }
      var document_ = element.ownerDocument as Document | null | undefined;
      if (document_ === null || document_ === undefined) {
        return Promise.reject(new TypeError('The element has no document'));
      }
      if (element.isConnected === false) {
        return Promise.reject(new TypeError('The element is not connected'));
      }
      var doc = document_;
      var key = doc as unknown as object;
      if (PENDING.get(key) === true) {
        return Promise.reject(new TypeError('A fullscreen request is pending'));
      }
      if (windowState(globalThis)['userActivationActive'] !== true) {
        return Promise.reject(
          new DOMException('The request needs a user gesture', 'NotAllowedError'),
        );
      }
      // `FullscreenOptions.screen` moves the window to that screen for the
      // fullscreen lifetime. A screen outside the host list is a TypeError.
      var targetScreenId: number | null = null;
      if (options !== null && options !== undefined && typeof options === 'object') {
        var requested = (options as { screen?: unknown }).screen;
        if (requested !== undefined && requested !== null) {
          var requestedId = screenIdOf(requested);
          var screens = screensFor(globalThis);
          var known = false;
          for (var screenIndex = 0; screenIndex < screens.length; screenIndex += 1) {
            if (screens[screenIndex]!.id === requestedId) known = true;
          }
          if (requestedId === null || !known) {
            return Promise.reject(new TypeError('The screen is not a screen of this device'));
          }
          targetScreenId = requestedId;
        }
      }
      windowState(globalThis)['userActivationActive'] = false;
      PENDING.set(key, true);
      return new Promise(function (resolve) {
        void Promise.resolve().then(function () {
          PENDING.set(key, false);
          FULLSCREEN.set(key, element);
          if (targetScreenId !== null) {
            enterFullscreen(globalThis, targetScreenId);
          }
          notify(element);
          resolve(undefined);
        });
      });
    },
    writable: true,
    configurable: true,
  });
}
