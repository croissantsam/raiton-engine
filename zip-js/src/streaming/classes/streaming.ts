import { host as zipHost } from 'zip:host';
import type { StreamCreateResult, ViewGlobals } from './types';
import { STREAM_CONTROLS } from './state';
import { trustedOptionsFor } from './trusted-types';

export function errorFor(receiver: Element | null | undefined, result: unknown): never {
  var view: ViewGlobals | null = null;
  try {
    if (
      receiver !== null &&
      receiver !== undefined &&
      receiver.ownerDocument !== null &&
      receiver.ownerDocument !== undefined
    ) {
      view = receiver.ownerDocument.defaultView as unknown as ViewGlobals;
    }
  } catch (ignored) {}
  var message = (result as { __zipErrorMessage?: string }).__zipErrorMessage || '';
  if ((result as { __zipErrorKind?: string }).__zipErrorKind === 'TypeError') {
    var Type = view && view.TypeError ? view.TypeError : TypeError;
    throw new Type(message);
  }
  var Exception = view && view.DOMException ? view.DOMException : DOMException;
  throw new Exception(
    message,
    (result as { __zipErrorName?: string }).__zipErrorName || 'InvalidStateError',
  );
}

export function check(receiver: Element, result: unknown): unknown {
  if (
    result !== null &&
    typeof result === 'object' &&
    (result as { __zipStreamError?: boolean }).__zipStreamError === true
  ) {
    errorFor(receiver, result);
  }
  return result;
}

export function makeMethod(name: string): (this: Element) => unknown {
  return function (this: Element): unknown {
    var options = arguments.length > 0 ? arguments[0] : undefined;
    var receiver = this;
    options = trustedOptionsFor(receiver, name, options).options;
    var result = check(
      receiver,
      zipHost.__zipStreamCreate(receiver, name, options),
    ) as StreamCreateResult;
    if (result.clear === true && result.clearTarget !== null && result.clearTarget !== undefined) {
      var target = result.clearTarget;
      while (target.firstChild !== null && target.firstChild !== undefined) {
        target.removeChild(target.firstChild);
      }
    }
    if (result.removeReceiver === true) {
      var parent = receiver.parentNode;
      if (parent !== null && parent !== undefined) {
        parent.removeChild(receiver);
      }
    }
    var handle = result.handle;
    var view: ViewGlobals | null = null;
    try {
      if (receiver.ownerDocument !== null && receiver.ownerDocument !== undefined) {
        view = receiver.ownerDocument.defaultView as unknown as ViewGlobals;
      }
    } catch (ignored) {}
    var Stream = view && view.WritableStream ? view.WritableStream : WritableStream;
    return new (Stream as unknown as new (source: unknown) => unknown)({
      write: function (chunk: unknown) {
        var text: string;
        try {
          if (typeof chunk === 'symbol') {
            throw new TypeError('Cannot convert a Symbol value to a string');
          }
          text = String(chunk);
        } catch (error) {
          zipHost.__zipStreamAbort(handle, error);
          throw error;
        }
        var outcome = zipHost.__zipStreamWrite(handle, text);
        check(receiver, outcome);
      },
      close: function (): Promise<unknown> | void {
        var outcome = zipHost.__zipStreamClose(handle);
        if (
          outcome !== null &&
          typeof outcome === 'object' &&
          (outcome as { __zipPending?: boolean }).__zipPending === true
        ) {
          return new Promise(function (resolve, reject) {
            STREAM_CONTROLS.set(handle, {
              resolve: resolve,
              reject: reject,
              receiver: receiver,
            });
          });
        }
        check(receiver, outcome);
      },
      abort: function (reason: unknown) {
        STREAM_CONTROLS.delete(handle);
        zipHost.__zipStreamAbort(handle, reason);
      },
    });
  };
}

export function install(target: object, names: string[]): void {
  for (var index = 0; index < names.length; index++) {
    var name = names[index]!;
    var method = makeMethod(name);
    Object.defineProperty(method, 'name', { value: name, configurable: true });
    Object.defineProperty(target, name, {
      value: method,
      writable: true,
      enumerable: true,
      configurable: true,
    });
  }
}

export var inside = [
  'streamHTML',
  'streamHTMLUnsafe',
  'streamAppendHTML',
  'streamAppendHTMLUnsafe',
  'streamPrependHTML',
  'streamPrependHTMLUnsafe',
];
export var outside = [
  'streamBeforeHTML',
  'streamBeforeHTMLUnsafe',
  'streamAfterHTML',
  'streamAfterHTMLUnsafe',
  'streamReplaceWithHTML',
  'streamReplaceWithHTMLUnsafe',
];
install(Element.prototype, inside.concat(outside));
if (globalThis.ShadowRoot !== undefined) {
  install(ShadowRoot.prototype, inside);
}
install(CharacterData.prototype, outside);
