// The `EyeDropper` interface of the EyeDropper API. The host owns the screen
// sampler: this module builds the page surface, checks transient user
// activation, stays pending while the picker is open and settles on the host
// result or on the signal's abort. A host with no picker never completes the
// request, so the promise stays pending until the signal aborts. The rest of
// the API beyond `open()` does not exist (see `docs/conformance/gaps.md`).
import { host as zipHost } from 'zip:host';
import { windowState } from './shared/window-state';

(function () {
  'use strict';

  interface EyeDropperHost {
    __zipEyeDropperOpen?: () => number;
    __zipEyeDropperCancel?: (id: number) => void;
  }

  var host = zipHost as unknown as EyeDropperHost;

  interface Pending {
    owner: object;
    id: number;
    settled: boolean;
    signal: AbortSignal | undefined;
    onAbort: (() => void) | null;
    resolve: (result: { sRGBHex: string }) => void;
    reject: (reason: unknown) => void;
  }

  // One pending operation per EyeDropper object, and the ones with a host
  // request keyed by its identifier for the completion callback.
  var PENDING = new WeakMap<object, Pending | null>();
  var BY_ID = new Map<number, Pending>();

  function abortError(message: string): unknown {
    return new globalThis.DOMException(message, 'AbortError');
  }

  function isObject(value: unknown): value is Record<string, unknown> {
    return value !== null && (typeof value === 'object' || typeof value === 'function');
  }

  function settle(operation: Pending, error: unknown | null, hex?: string): void {
    if (operation.settled) return;
    operation.settled = true;
    if (operation.signal !== undefined && operation.onAbort !== null) {
      operation.signal.removeEventListener('abort', operation.onAbort);
    }
    operation.onAbort = null;
    if (PENDING.get(operation.owner) === operation) PENDING.set(operation.owner, null);
    if (operation.id > 0) BY_ID.delete(operation.id);
    if (error !== null) operation.reject(error);
    else operation.resolve({ sRGBHex: hex === undefined ? '' : hex });
  }

  function openPicker(owner: object, options: unknown): Promise<{ sRGBHex: string }> {
    var signal: AbortSignal | undefined = undefined;
    if (isObject(options)) {
      var raw = options['signal'];
      if (raw !== undefined) {
        if (
          typeof globalThis.AbortSignal !== 'function' ||
          !(raw instanceof globalThis.AbortSignal)
        ) {
          throw new TypeError(
            "Failed to execute 'open' on 'EyeDropper': the signal member is not an AbortSignal.",
          );
        }
        signal = raw as AbortSignal;
      }
    } else if (options !== undefined && options !== null) {
      throw new TypeError("Failed to execute 'open' on 'EyeDropper': options is not an object.");
    }
    return new Promise<{ sRGBHex: string }>(function (resolve, reject) {
      if (signal !== undefined && signal.aborted === true) {
        var reason = signal.reason;
        reject(reason !== undefined ? reason : abortError('The operation was aborted.'));
        return;
      }
      var state = windowState(globalThis);
      if (state['frameActive'] === false) {
        reject(new globalThis.DOMException('The document is not fully active', 'NotAllowedError'));
        return;
      }
      if (state['userActivationActive'] !== true) {
        reject(new globalThis.DOMException('The picker needs a user gesture', 'NotAllowedError'));
        return;
      }
      if (PENDING.get(owner) !== null && PENDING.get(owner) !== undefined) {
        reject(new globalThis.DOMException('An eye dropper is already open', 'InvalidStateError'));
        return;
      }
      // Opening the picker consumes the transient user activation.
      state['userActivationActive'] = false;
      var operation: Pending = {
        owner: owner,
        id: 0,
        settled: false,
        signal: signal,
        onAbort: null,
        resolve: resolve,
        reject: reject,
      };
      PENDING.set(owner, operation);
      if (signal !== undefined) {
        operation.onAbort = function () {
          if (operation.settled) return;
          if (operation.id > 0 && typeof host.__zipEyeDropperCancel === 'function') {
            host.__zipEyeDropperCancel(operation.id);
          }
          var signalReason = signal!.reason;
          settle(
            operation,
            signalReason !== undefined ? signalReason : abortError('The operation was aborted.'),
          );
        };
        signal.addEventListener('abort', operation.onAbort);
      }
      var id = 0;
      if (typeof host.__zipEyeDropperOpen === 'function') {
        var opened = Number(host.__zipEyeDropperOpen());
        if (isFinite(opened) && opened > 0) id = opened;
      }
      operation.id = id;
      if (id > 0) BY_ID.set(id, operation);
    });
  }

  // Called by the realm pump when the host picked a color (`hex` is a string)
  // or dismissed the picker (`hex` is null).
  (zipHost as unknown as { __zipEyeDropperResult?: unknown }).__zipEyeDropperResult = function (
    id: unknown,
    hex: unknown,
  ) {
    var key = Number(id);
    var operation = BY_ID.get(key);
    if (operation === undefined) return;
    if (typeof hex === 'string') settle(operation, null, hex);
    else settle(operation, abortError('The eye dropper was dismissed.'));
  };

  function EyeDropper(this: object) {
    if (!new.target) {
      throw new TypeError("Failed to construct 'EyeDropper': Please use the 'new' operator.");
    }
  }

  Object.defineProperty(EyeDropper, 'prototype', {
    writable: false,
    enumerable: false,
    configurable: false,
  });
  Object.defineProperty(EyeDropper.prototype, Symbol.toStringTag, {
    value: 'EyeDropper',
    configurable: true,
  });

  // `open(optional ColorSelectionOptions options = {})` has a length of 0
  // because the only argument is optional.
  Object.defineProperty(EyeDropper.prototype, 'open', {
    value: function open(this: object) {
      if (!(this instanceof EyeDropper)) {
        // A promise-returning operation rejects with the TypeError rather than
        // throwing it synchronously, as idlharness checks.
        return Promise.reject(new TypeError('Illegal invocation'));
      }
      return openPicker(this, arguments[0]);
    },
    writable: true,
    enumerable: true,
    configurable: true,
  });

  // `[Exposed=Window, SecureContext]`: the interface is absent outside a secure
  // context, and it is never installed in a worker realm.
  var record = globalThis as unknown as { isSecureContext?: unknown };
  if (record.isSecureContext === true) {
    Object.defineProperty(globalThis, 'EyeDropper', {
      value: EyeDropper,
      writable: true,
      enumerable: false,
      configurable: true,
    });
  }
})();
