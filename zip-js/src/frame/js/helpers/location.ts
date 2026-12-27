import { windowState } from '../../../shared/window-state';
import { host as zipHost } from 'zip:host';
import { navigateFrame, parseLocation } from './history';
import type { FrameElement, FrameWindow, LocationObject, UrlLike } from './types';
import { javascriptUrlAllowed } from './url-policy';

export function installLocation(
  window_: FrameWindow,
  frame: FrameElement,
  initial: UrlLike,
  base: unknown,
): LocationObject {
  var here = initial;
  var hashValue = here.hash;
  var searchValue = here.search;
  var object: LocationObject = {
    origin: here.origin,
    protocol: here.protocol,
    host: here.host,
    hostname: here.hostname,
    port: here.port,
    pathname: here.pathname,
  };
  try {
    Object.defineProperty(window_, 'origin', {
      get: function () {
        return windowState(window_)['opaqueOrigin'] === true ? 'null' : object.origin;
      },
      set: function (value: unknown) {
        Object.defineProperty(window_, 'origin', {
          value: value,
          writable: true,
          enumerable: true,
          configurable: true,
        });
      },
      enumerable: true,
      configurable: true,
    });
  } catch (error) {}
  function sync(url: UrlLike) {
    object.origin = url.origin;
    object.protocol = url.protocol;
    object.host = url.host;
    object.hostname = url.hostname;
    object.port = url.port;
    object.pathname = url.pathname;
    searchValue = url.search;
    hashValue = url.hash;
  }
  function sameDocument(next: UrlLike) {
    return next.href.split('#')[0] === here.href.split('#')[0];
  }
  function fragmentChange(next: UrlLike) {
    var allowed = true;
    if (typeof windowState(window_)['navigationHashChange'] === 'function') {
      allowed =
        (windowState(window_)['navigationHashChange'] as (...args: unknown[]) => unknown)(
          next.href,
          'push',
          false,
          {
            noHashChangeEvent: true,
            carryState: true,
          },
        ) !== false;
    }
    if (!allowed) return;
    var oldURL = here.href;
    here = next;
    sync(next);
    windowState(window_)['realmDocumentUrl'] = next.href;
    var fireHashChange = function () {
      try {
        var event = new window_.Event('hashchange');
        try {
          Object.defineProperty(event, 'oldURL', { value: oldURL, configurable: true });
          Object.defineProperty(event, 'newURL', { value: next.href, configurable: true });
        } catch (error) {}
        window_.dispatchEvent(event);
      } catch (error) {}
    };
    // `hashchange` is a task, so a listener added after the assignment of
    // `location.hash` still hears it.
    if (typeof setTimeout === 'function') setTimeout(fireHashChange, 0);
    else fireHashChange();
  }
  function go(value: unknown, kind: string) {
    var base = here.href;
    try {
      var text = String(value).trim();
      if (
        text !== '' &&
        !/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(text) &&
        text.slice(0, 2) !== '//' &&
        window_.parent &&
        window_.parent !== window_ &&
        window_.parent.location &&
        typeof window_.parent.location.href === 'string' &&
        window_.parent.location.href !== ''
      ) {
        var hereOrigin = new globalThis.URL(here.href).origin;
        var parentOrigin = new globalThis.URL(window_.parent.location.href).origin;
        if (hereOrigin !== parentOrigin) base = window_.parent.location.href;
      }
    } catch (error) {}
    var next = parseLocation(value, base);
    if (next.protocol === 'javascript:') {
      if (typeof windowState(window_)['navigationStop'] === 'function') {
        (windowState(window_)['navigationStop'] as (...args: unknown[]) => unknown)();
      }
      try {
        window_.dispatchEvent(new window_.Event('pagehide'));
      } catch (error) {}
      var source = next.href.slice('javascript:'.length);
      try {
        source = decodeURIComponent(source);
      } catch (error) {}
      var navigationDocument = window_.document || null;
      if (!javascriptUrlAllowed(navigationDocument, null, String(value))) {
        return;
      }
      try {
        var trusted = windowState(window_)['evalTrusted'];
        var result = typeof trusted === 'function' ? trusted(source) : (0, window_.eval)(source);
        if (typeof result === 'string') {
          try {
            window_.document.open();
            window_.document.write(result);
            window_.document.close();
          } catch (error) {}
        }
      } catch (error) {}
      var frameRef = frame;
      var fireLoad = function () {
        try {
          var loadEvent = new window_.Event('load');
          frameRef.dispatchEvent(loadEvent);
          if (typeof frameRef.onload === 'function') {
            frameRef.onload(loadEvent);
          }
        } catch (error) {}
      };
      if (typeof setTimeout === 'function') {
        setTimeout(fireLoad, 0);
      } else {
        fireLoad();
      }
      return;
    }
    if (sameDocument(next)) {
      fragmentChange(next);
      return;
    }
    if (typeof windowState(window_)['navigationNavigate'] === 'function') {
      (windowState(window_)['navigationNavigate'] as (...args: unknown[]) => unknown)(next.href, {
        type: kind,
        userInitiated: false,
      });
      return;
    }
    if (typeof windowState(window_)['navigationMarkCrossDocument'] === 'function') {
      (windowState(window_)['navigationMarkCrossDocument'] as (...args: unknown[]) => unknown)();
    }
    here = next;
    sync(next);
    navigateFrame(frame, next.href);
  }
  Object.defineProperty(object, 'href', {
    get: function () {
      return here.href;
    },
    set: function (value: unknown) {
      go(value, 'push');
    },
    enumerable: true,
    configurable: true,
  });
  Object.defineProperty(object, 'hash', {
    get: function () {
      return hashValue;
    },
    set: function (value: unknown) {
      var text = String(value);
      if (text !== '' && text.charAt(0) !== '#') text = '#' + text;
      var base = here.href.split('#')[0];
      if (base + text === here.href) return;
      object.href = base + text;
    },
    enumerable: true,
    configurable: true,
  });
  Object.defineProperty(object, 'search', {
    get: function () {
      return searchValue;
    },
    set: function (value: unknown) {
      var text = String(value);
      if (text !== '' && text.charAt(0) !== '?') text = '?' + text;
      var url: URL | null = null;
      try {
        url = new globalThis.URL(here.href);
        url.search = text;
      } catch (error) {
        return;
      }
      go(url!.href, 'push');
    },
    enumerable: true,
    configurable: true,
  });
  Object.defineProperty(object, '__zipSetCommittedURL', {
    value: function (value: unknown) {
      var next = parseLocation(value, here.href);
      here = next;
      sync(next);
    },
    configurable: true,
  });
  object.assign = function (value) {
    go(value, 'push');
  };
  object.replace = function (value) {
    go(value, 'replace');
  };
  object.reload = function () {
    var nav = window_.navigation;
    if (nav && typeof nav.reload === 'function') {
      nav.reload();
      return;
    }
    var entry = nav && nav.currentEntry;
    if (entry) {
      try {
        frame.__zipReloadKey = entry.key;
        frame.__zipReloadId = entry.id;
      } catch (error) {}
    }
    navigateFrame(frame, here.href, { mode: 'reload' });
  };
  object.toString = function () {
    return object.href;
  };
  window_.location = object as unknown as Location;
  return object;
}

// A timer of a frame that left the document never runs: a browser discards
// the timers of a detached frame, so a callback of its realm does nothing.
export function timerFor(name: string, window_: FrameWindow) {
  var original = (globalThis as unknown as Record<string, unknown>)[name];
  if (typeof original !== 'function') {
    return original;
  }
  // The timer members of `Window` accept the window of this realm as `this`
  // or a nullish receiver, and throw the `TypeError` of this realm otherwise.
  function frameTimerTypeError(): Error {
    var Ctor = (window_ as unknown as { TypeError?: unknown }).TypeError;
    if (typeof Ctor === 'function') {
      return new (Ctor as new (message: string) => Error)(
        "Failed to execute '" + name + "': Illegal invocation",
      );
    }
    return new TypeError("Failed to execute '" + name + "': Illegal invocation");
  }
  // Any window is a valid receiver of a timer member, including the window of
  // another frame: a nested frame forwards its call through the wrapper of its
  // parent, and a `postMessage` of a grandchild frame reaches the timers of the
  // page through that chain. A window carries its own `window` property that
  // names itself, as the harness timer check requires.
  function isWindowLike(value: object): boolean {
    if (Object.prototype.hasOwnProperty.call(value, '__zipWindowId')) return true;
    var candidate = value as { window?: unknown };
    return (
      Object.prototype.hasOwnProperty.call(candidate, 'window') && candidate.window === candidate
    );
  }
  function receiverOf(value: unknown): FrameWindow {
    var target = value === null || value === undefined ? window_ : value;
    if (
      target !== window_ &&
      (target === null || typeof target !== 'object' || !isWindowLike(target))
    ) {
      throw frameTimerTypeError();
    }
    return target as FrameWindow;
  }
  if (name !== 'setTimeout' && name !== 'setInterval') {
    return function (this: unknown): unknown {
      var receiver = receiverOf(this);
      return (original as (...args: unknown[]) => unknown).apply(
        receiver,
        Array.prototype.slice.call(arguments) as unknown[],
      );
    };
  }
  return function (this: unknown, handler: unknown) {
    var receiver: FrameWindow = receiverOf(this);
    var rest: unknown[] = Array.prototype.slice.call(arguments);
    var blocked = false;
    if (typeof handler !== 'function') {
      var text = String(handler);
      var allowEval = windowState(receiver)['cspAllowEval'] as
        | ((doc: unknown, source: string) => boolean)
        | undefined;
      if (
        receiver.document &&
        typeof allowEval === 'function' &&
        allowEval(receiver.document, text) === false
      ) {
        blocked = true;
      }
      handler = function () {
        var runner = windowState(receiver)['evalTrusted'];
        if (typeof runner === 'function') runner.call(receiver, text);
        else (0, receiver.eval)(text);
      };
    }
    if (blocked) return 0;
    var callbackRealm: unknown = window_;
    if (typeof handler === 'function') {
      try {
        var realmHost = zipHost as unknown as {
          __zipRealmGlobalOf?: (value: unknown) => unknown;
        };
        if (typeof realmHost.__zipRealmGlobalOf === 'function') {
          var realm = realmHost.__zipRealmGlobalOf(handler);
          if (realm !== null && realm !== undefined && typeof realm === 'object') {
            callbackRealm = realm;
          }
        }
      } catch (error) {}
    }
    rest[0] = function () {
      var frame = window_.frameElement;
      if (frame !== null && frame !== undefined && frame.isConnected === false) {
        return;
      }
      // The callback belongs to the realm that made the handler, so a
      // `postMessage` made from it reports that window as the event source.
      var host = zipHost as unknown as {
        __zipPushRealmGlobal?: (realm: unknown) => void;
        __zipPopRealmGlobal?: () => void;
      };
      if (typeof host.__zipPushRealmGlobal === 'function') {
        host.__zipPushRealmGlobal(callbackRealm, true);
      }
      try {
        if (typeof handler === 'function') {
          handler.apply(receiver, Array.prototype.slice.call(arguments));
        } else {
          (0, receiver.eval)(String(handler));
        }
      } finally {
        if (typeof host.__zipPopRealmGlobal === 'function') {
          host.__zipPopRealmGlobal();
        }
      }
    };
    return (original as (...args: unknown[]) => unknown).apply(receiver, rest);
  };
}
