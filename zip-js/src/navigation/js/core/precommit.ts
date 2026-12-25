import { windowState } from '../../../shared/window-state';
import { host as zipHost } from 'zip:host';
import { address, copyState, resolveTarget, sameOrigin } from './url';
import { rejectedResult } from './history';
import type { NavigateEvent } from './navigate-event';
import type { NavigateController } from './types';

export function detachedNavigationWindow() {
  var frameElement = globalThis.frameElement;
  return (
    frameElement !== undefined &&
    frameElement !== null &&
    typeof frameElement === 'object' &&
    frameElement.isConnected === false
  );
}

export function opaqueOriginDocument() {
  if (windowState(globalThis)['opaqueOrigin'] === true) return true;
  try {
    var location = globalThis.location;
    var href = location && typeof location.href === 'string' ? location.href : address();
    if (/^data:/i.test(href)) return true;
    if (/^(about|blob):/i.test(href)) return false;
    if (location && location.origin === 'null') return true;
    if (globalThis.origin === 'null') return true;
  } catch (error) {}
  return false;
}

export function navigationBaseURL() {
  try {
    var document_ = globalThis.document;
    if (
      document_ &&
      typeof document_.baseURI === 'string' &&
      document_.baseURI !== '' &&
      document_.baseURI !== 'about:blank'
    ) {
      return document_.baseURI;
    }
  } catch (error) {}
  return address();
}

export function navigationBlocked() {
  if (detachedNavigationWindow()) return true;
  try {
    return typeof zipHost.__zipUnloading === 'function' && zipHost.__zipUnloading() === true;
  } catch (error) {
    return false;
  }
}

export function blockedResult() {
  return rejectedResult(new DOMException('The document is not fully active', 'InvalidStateError'));
}

export function applyPrecommitHandlers(event: NavigateEvent) {
  if (event.__hasPrecommit !== true) return;
  event.__precommitOpen = true;
  event.__precommitPromises = [];
  var closed = false;
  var controller: NavigateController = {
    redirect: function (url: unknown, options?: unknown) {
      if (event.__precommitOpen !== true) {
        throw new DOMException(
          'The navigation is no longer waiting to commit',
          'InvalidStateError',
        );
      }
      if (detachedNavigationWindow()) {
        throw new DOMException('The frame of the navigation is detached', 'InvalidStateError');
      }
      if (event.__navigationType === 'traverse' || event.__navigationType === 'reload') {
        throw new DOMException('This navigation cannot be redirected', 'InvalidStateError');
      }
      var resolved = resolveTarget(url, navigationBaseURL());
      if (resolved === null) {
        throw new DOMException('The URL is not valid', 'SyntaxError');
      }
      if (!sameOrigin(resolved.href, address())) {
        throw new DOMException('The URL is not same origin with the document', 'SecurityError');
      }
      var record = event.__destination.__record;
      var newInfo = undefined;
      var hasNewInfo = false;
      var newState = undefined;
      var hasNewState = false;
      var newHistory = undefined;
      if (options && typeof options === 'object') {
        if ('info' in options && options.info !== undefined) {
          newInfo = options.info;
          hasNewInfo = true;
        }
        if ('state' in options && options.state !== undefined) {
          if (
            (typeof WritableStream === 'function' && options.state instanceof WritableStream) ||
            (typeof SharedArrayBuffer === 'function' && options.state instanceof SharedArrayBuffer)
          ) {
            throw new DOMException('The state could not be cloned', 'DataCloneError');
          }
          if (typeof structuredClone === 'function') {
            try {
              newState = structuredClone(options.state);
            } catch (error) {
              throw new DOMException('The state could not be cloned', 'DataCloneError');
            }
          } else {
            newState = copyState(options.state);
          }
          hasNewState = true;
        }
        if (
          (options as { history?: unknown }).history === 'push' ||
          (options as { history?: unknown }).history === 'replace'
        ) {
          newHistory = (options as { history?: unknown }).history;
        } else if ((options as { history?: unknown }).history !== undefined) {
          throw new TypeError('Invalid history value');
        }
      }
      if (resolved.href === address()) {
        throw new DOMException('The URL is the same as the current URL', 'InvalidStateError');
      }
      record.url = resolved.href;
      if (hasNewInfo) {
        event.__info = newInfo;
      }
      if (hasNewState) {
        record.state = newState;
        if (event.__fromAPI === true) {
          (event as unknown as { __redirectState?: unknown }).__redirectState = newState;
        }
      }
      if (newHistory !== undefined) {
        event.__redirectHistory = newHistory;
      }
    },
    addHandler: function (handler: unknown) {
      if (event.__precommitOpen !== true) {
        throw new DOMException(
          'The navigation is no longer waiting to commit',
          'InvalidStateError',
        );
      }
      if (detachedNavigationWindow()) {
        throw new DOMException('The frame of the navigation is detached', 'InvalidStateError');
      }
      if (typeof handler !== 'function') {
        throw new TypeError('The handler must be a function');
      }
      event.__handlers.push(handler as (...args: unknown[]) => unknown);
      return Promise.resolve();
    },
  };
  var list = event.__precommitHandlers.slice();
  for (var index = 0; index < list.length; index++) {
    var detachedPrecommit = detachedRealmError(list[index] || detachedNavigationWindow());
    if (detachedPrecommit !== null) {
      event.__precommitPromises.push(Promise.reject(detachedPrecommit));
      continue;
    }
    try {
      var result = (
        list[index]!.call as unknown as (
          thisArg: undefined,
          controller: NavigateController,
        ) => unknown
      )(undefined, controller);
      if (result !== undefined) {
        event.__precommitPromises.push(Promise.resolve(result));
      }
    } catch (error) {
      event.__precommitPromises.push(Promise.reject(error));
    }
  }
}

export function detachedRealmError(handler: unknown) {
  if (handler === true) {
    return new Error('The navigation window is detached');
  }
  if (typeof handler !== 'function') return null;
  if (detachedNavigationWindow()) {
    return new Error('The navigation window is detached');
  }
  try {
    var list = zipHost.__zipDetachedWindows;
    if (!Array.isArray(list)) return null;
    for (var index = 0; index < list.length; index++) {
      var view = list[index];
      if (view === null || view === undefined) continue;
      var detached = windowState(view)['frameActive'] === false;
      if (!detached) {
        try {
          detached =
            view.frameElement !== null &&
            view.frameElement !== undefined &&
            view.frameElement.isConnected === false;
        } catch (error) {
          detached = true;
        }
      }
      if (!detached) continue;
      try {
        if (typeof view.Function === 'function' && handler instanceof view.Function) {
          return new Error('The handler belongs to a detached window');
        }
      } catch (error) {}
    }
  } catch (error) {}
  return null;
}

export function runHandlers(handlers: Array<() => unknown>): Promise<unknown> {
  if (handlers.length === 0) return Promise.resolve();
  var index = 0;
  function next(): Promise<unknown> {
    while (index < handlers.length) {
      var handler = handlers[index++]!;
      var detached = detachedRealmError(handler);
      if (detached !== null) {
        return Promise.reject(detached);
      }
      var result;
      try {
        result = (handler.call as unknown as (thisArg: undefined) => unknown)(undefined);
      } catch (error) {
        return Promise.reject(error);
      }
      if (
        result !== undefined &&
        result !== null &&
        (typeof result === 'object' || typeof result === 'function') &&
        typeof (result as { then?: unknown }).then === 'function'
      ) {
        return Promise.resolve(result).then(next);
      }
    }
    return Promise.resolve();
  }
  return next();
}
