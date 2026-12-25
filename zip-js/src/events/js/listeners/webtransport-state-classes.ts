import { bytesToLatin1, defineAccessor, defineClass, toBytes } from './webtransport-state-helpers';
import { sendCommand, sendOrderValue, validateSendGroup } from './webtransport-state-values';
import {
  defineBidiPrototype,
  defineDatagramDuplexPrototype,
  defineDatagramWriterPrototype,
  defineGroupPrototype,
  defineReceiveStreamPrototype,
  defineSendStreamPrototype,
  defineWriterPrototype,
} from './webtransport-state-prototypes';
import type { StreamClasses, TransportState } from './webtransport-types';

var CLASSES: StreamClasses | null = null;

export function ensureClasses(): StreamClasses {
  if (CLASSES !== null) return CLASSES;
  var g = globalThis as unknown as Record<string, { prototype?: object } | undefined>;
  var writable = g['WritableStream'];
  var readable = g['ReadableStream'];
  var defaultWriter = g['WritableStreamDefaultWriter'];
  var classes: StreamClasses = {
    bidi: defineClass('WebTransportBidirectionalStream', undefined),
    send: defineClass('WebTransportSendStream', writable),
    receive: defineClass('WebTransportReceiveStream', readable),
    datagramWriter: defineClass('WebTransportDatagramsWritable', writable),
    group: defineClass('WebTransportSendGroup', undefined),
    writer: defineClass('WebTransportWriter', defaultWriter),
    datagrams: defineClass('WebTransportDatagramDuplexStream', undefined),
  };
  CLASSES = classes;
  defineBidiPrototype(classes);
  defineSendStreamPrototype(classes);
  defineWriterPrototype(classes);
  defineReceiveStreamPrototype(classes);
  defineGroupPrototype(classes);
  defineDatagramWriterPrototype(classes);
  defineDatagramDuplexPrototype(classes, makeDatagramWriter);
  return CLASSES;
}

// `WebTransportError` is a `DOMException` whose `source` and `streamErrorCode`
// live in a WeakMap, so the prototype carries only getters as WebIDL requires.
const ERROR_STATE = new WeakMap<object, { source: string; streamErrorCode: number | null }>();

export function WebTransportError(this: unknown, message?: unknown, options?: unknown): Error {
  if (!new.target) {
    throw new TypeError("Failed to construct 'WebTransportError': Please use the 'new' operator.");
  }
  var text = message === undefined ? '' : String(message);
  var init: Record<string, unknown> = {};
  if (options !== undefined && options !== null) {
    if (typeof options !== 'object') {
      throw new TypeError('The options argument must be a dictionary');
    }
    init = options as Record<string, unknown>;
  }
  var source = 'stream';
  if (init['source'] !== undefined) {
    var rawSource = String(init['source']);
    if (rawSource === 'session') source = 'session';
  }
  var code: number | null = null;
  if (init['streamErrorCode'] !== undefined && init['streamErrorCode'] !== null) {
    code = Number(init['streamErrorCode']) >>> 0;
  }
  var domException = (
    globalThis as unknown as { DOMException: new (message?: unknown, name?: unknown) => Error }
  ).DOMException;
  var error = Reflect.construct(domException, [text, 'WebTransportError'], new.target) as object;
  ERROR_STATE.set(error, { source: source, streamErrorCode: code });
  return error as Error;
}

function errorStateOf(value: unknown): { source: string; streamErrorCode: number | null } {
  if (value === null || value === undefined || typeof value !== 'object') {
    throw new TypeError('Illegal invocation');
  }
  var state = ERROR_STATE.get(value as object);
  if (state === undefined) {
    throw new TypeError('Illegal invocation');
  }
  return state;
}

function installWebTransportError(): void {
  var domException = (globalThis as unknown as { DOMException: { prototype: object } })
    .DOMException;
  Object.setPrototypeOf(WebTransportError, domException);
  var target = WebTransportError as unknown as { prototype: unknown };
  target.prototype = Object.create(domException.prototype);
  Object.defineProperty(WebTransportError, 'prototype', { writable: false, configurable: false });
  Object.defineProperty(WebTransportError, 'length', { value: 0, configurable: true });
  Object.defineProperty(WebTransportError, 'name', {
    value: 'WebTransportError',
    writable: false,
    enumerable: false,
    configurable: true,
  });
  Object.defineProperty(target.prototype, 'constructor', {
    value: WebTransportError,
    writable: true,
    enumerable: false,
    configurable: true,
  });
  Object.defineProperty(target.prototype, Symbol.toStringTag, {
    value: 'WebTransportError',
    writable: false,
    enumerable: false,
    configurable: true,
  });
  var errorProto = target.prototype as object;
  defineAccessor(errorProto, 'source', function (this: unknown) {
    return errorStateOf(this).source;
  });
  defineAccessor(errorProto, 'streamErrorCode', function (this: unknown) {
    return errorStateOf(this).streamErrorCode;
  });
  Object.defineProperty(globalThis, 'WebTransportError', {
    value: WebTransportError,
    writable: true,
    configurable: true,
  });
}

installWebTransportError();

export function sessionError(message: string): unknown {
  return new (WebTransportError as unknown as new (
    message: string,
    options: Record<string, unknown>,
  ) => object)(message, { source: 'session', streamErrorCode: null });
}

export function streamError(message: string, code: number | null): unknown {
  return new (WebTransportError as unknown as new (
    message: string,
    options: Record<string, unknown>,
  ) => object)(message, { source: 'stream', streamErrorCode: code });
}

function makeDatagramWriter(state: TransportState, options: unknown): unknown {
  var init: Record<string, unknown> = {};
  if (options !== undefined && options !== null) {
    if (typeof options !== 'object') throw new TypeError('The options must be a dictionary');
    init = options as Record<string, unknown>;
  }
  var sendGroup: unknown = null;
  if (init['sendGroup'] !== undefined && init['sendGroup'] !== null) {
    sendGroup = validateSendGroup(state, init['sendGroup'], 'TypeError');
  }
  if (state.state === 'closed' || state.state === 'closing') {
    throw new DOMException('The transport is closed', 'InvalidStateError');
  }
  var sendOrder = 0;
  if (init['sendOrder'] !== undefined && init['sendOrder'] !== null) {
    sendOrder = sendOrderValue(init['sendOrder']);
  }
  var WritableStreamCtor = (
    globalThis as unknown as {
      WritableStream: new (sink: unknown) => unknown;
    }
  ).WritableStream;
  var sink = {
    write: function (chunk: unknown) {
      var bytes = toBytes(chunk);
      if (state.maxDatagramSize > 0 && bytes.length > state.maxDatagramSize) {
        // A datagram larger than the reported maximum is dropped, as the
        // network would drop it; the write itself still settles.
        return Promise.resolve(undefined);
      }
      sendCommand(state, 6, 0, 0, bytesToLatin1(bytes));
      state.datagramInFlight += 1;
      var pending = state.datagramInFlight >= state.outgoingMaxBufferedDatagrams;
      return new Promise(function (resolve) {
        if (pending) {
          setTimeout(function () {
            state.datagramInFlight -= 1;
            resolve(undefined);
          }, 0);
        } else {
          resolve(undefined);
          setTimeout(function () {
            state.datagramInFlight -= 1;
          }, 0);
        }
      });
    },
  };
  var writer = new WritableStreamCtor(sink) as object;
  Object.setPrototypeOf(writer, ensureClasses().datagramWriter.prototype);
  Object.defineProperty(writer, '__zipDatagramWriter', {
    value: { state: state, sendOrder: sendOrder, sendGroup: sendGroup },
    configurable: true,
  });
  return writer;
}
