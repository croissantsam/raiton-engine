import type { XhrUpload, ZipXhrRequest } from './types';
import { STATE } from './state';
import { makeEvent, reportListenerError } from './events';

// The upload object of a request: one listener list, and the handlers that
// the upload cases attach. It is made on the first read of `upload`, so a
// request that never reads it does no work for it. Its prototype is the
// interface, because the event-order helper tests `instanceof`.
export function XMLHttpRequestUpload() {
  if (!new.target) {
    throw new TypeError("Failed to construct 'XMLHttpRequestUpload': use 'new'");
  }
}

export function makeUpload(owner: ZipXhrRequest): XhrUpload {
  var listeners = new Map<string, ((this: unknown, event: unknown) => void)[]>();
  var handlers: Record<string, unknown> = {};
  var upload = Object.create(XMLHttpRequestUpload.prototype) as XhrUpload;
  upload.__listeners = listeners;
  ['loadstart', 'progress', 'abort', 'error', 'load', 'timeout', 'loadend'].forEach(function (
    type: string,
  ) {
    Object.defineProperty(upload, 'on' + type, {
      get: function () {
        return handlers[type] || null;
      },
      set: function (value: unknown) {
        if (typeof value === 'function') {
          handlers[type] = value;
          var ownerState = STATE.get(owner);
          if (ownerState !== undefined) {
            ownerState.upload_listeners = true;
          }
        } else {
          handlers[type] = null;
        }
      },
      configurable: true,
    });
  });
  upload.addEventListener = function (
    type: string,
    listener: (this: unknown, event: unknown) => void,
  ) {
    if (typeof listener !== 'function') return;
    var ownerState = STATE.get(owner);
    if (ownerState !== undefined) {
      ownerState.upload_listeners = true;
    }
    var key = String(type);
    var list = listeners.get(key);
    if (list === undefined) {
      list = [] as ((this: unknown, event: unknown) => void)[];
      listeners.set(key, list);
    }
    list.push(listener);
  };
  upload.removeEventListener = function (
    type: string,
    listener: (this: unknown, event: unknown) => void,
  ) {
    var list = listeners.get(String(type));
    if (list === undefined) return;
    var index = list.indexOf(listener);
    if (index !== -1) list.splice(index, 1);
  };
  return upload;
}

export function fireUpload(
  request: ZipXhrRequest,
  type: string,
  total?: number,
  loaded?: number,
): void {
  var upload = request.__upload;
  if (upload === undefined) {
    return;
  }
  var moved = loaded === undefined ? 0 : loaded;
  var event = makeEvent(type, upload, moved, total === undefined ? 0 : total);
  var list = upload.__listeners.get(type);
  if (list !== undefined) {
    list.slice().forEach(function (listener: (this: unknown, event: unknown) => void) {
      try {
        listener.call(upload, event);
      } catch (error) {
        // A listener that throws has no effect on the rest of the dispatch.
      }
    });
  }
  var handler = upload['on' + type];
  if (typeof handler === 'function') {
    try {
      (handler as (this: unknown, event: unknown) => void).call(upload, event);
    } catch (error) {
      // Same rule as above.
      reportListenerError(error);
    }
  }
}
