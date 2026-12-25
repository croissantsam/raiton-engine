// `WebTransport` and `WebTransportError`.
//
// The host task of `zip-net` opens the QUIC session and reports events through
// `zipHost.__zipWebTransportEvent`. Commands go back through
// `zipHost.__zipWebTransportCommand`. Streams are the `ReadableStream` and
// `WritableStream` classes of the stream preamble.

import { host as zipHost } from 'zip:host';
import { EventTarget, dispatchEvent } from './dispatch';
import { Event } from './event';
import { installHandler } from './handlers';
import type { EventLike } from './types';
import type { CloseInfo, ListenerController, TransportState } from './webtransport-types';
import {
  STATES,
  assignSendGroup,
  bytesToLatin1,
  closeDatagrams,
  closeIncoming,
  defineAccessor,
  defineOperation,
  domSyntaxError,
  ensureClasses,
  ensureEntry,
  failSession,
  headersToText,
  hostFunction,
  makeBidi,
  makeDatagramDuplex,
  makeSendGroup,
  makeWriter,
  maybeState,
  parseHeaderList,
  parseStreamCount,
  parseStreamOptions,
  sendCommand,
  sessionError,
  stateOf,
  toBytes,
} from './webtransport-state';
import { installEventHook } from './webtransport-events';

export { WebTransportError } from './webtransport-state';

function rejectedTypeError(): Promise<never> {
  return Promise.reject(new TypeError('Illegal invocation'));
}

function rejectedInvalidState(): Promise<never> {
  return Promise.reject(new DOMException('The transport is closed', 'InvalidStateError'));
}

function parseProtocols(options: Record<string, unknown>): string[] {
  var protocols: string[] = [];
  var list = options['protocols'];
  if (list === undefined) return protocols;
  if (!Array.isArray(list)) {
    throw new TypeError("Failed to construct 'WebTransport': 'protocols' must be a sequence");
  }
  for (var index = 0; index < list.length; index += 1) {
    var protocol = String(list[index]);
    if (
      protocol.length === 0 ||
      protocol.length > 512 ||
      !/^[\x21-\x7e]+$/.test(protocol) ||
      protocols.indexOf(protocol) !== -1
    ) {
      throw domSyntaxError("Failed to construct 'WebTransport': invalid protocol");
    }
    protocols.push(protocol);
  }
  return protocols;
}

function parseHashes(options: Record<string, unknown>): Uint8Array[] {
  var hashes: Uint8Array[] = [];
  var list = options['serverCertificateHashes'];
  if (list === undefined) return hashes;
  if (!Array.isArray(list)) {
    throw new TypeError(
      "Failed to construct 'WebTransport': 'serverCertificateHashes' must be a sequence",
    );
  }
  for (var index = 0; index < list.length; index += 1) {
    var item = list[index];
    if (item === null || item === undefined || typeof item !== 'object') {
      throw new TypeError('The server certificate hash must be a dictionary');
    }
    var record = item as Record<string, unknown>;
    var algorithm = record['algorithm'];
    if (String(algorithm) !== 'sha-256') {
      throw new TypeError("The server certificate hash 'algorithm' must be 'sha-256'");
    }
    var value = record['value'];
    var shared = (globalThis as unknown as { SharedArrayBuffer?: new () => object })
      .SharedArrayBuffer;
    var isShared = function (buffer: unknown): boolean {
      return typeof shared === 'function' && buffer instanceof shared;
    };
    if (value instanceof ArrayBuffer) {
      if (isShared(value)) {
        throw new TypeError('The server certificate hash value must not be shared');
      }
      hashes.push(new Uint8Array(value));
    } else if (ArrayBuffer.isView(value)) {
      var view = value as ArrayBufferView;
      if (isShared(view.buffer)) {
        throw new TypeError('The server certificate hash value must not be shared');
      }
      hashes.push(new Uint8Array(view.buffer, view.byteOffset, view.byteLength).slice());
    } else {
      throw new TypeError('The server certificate hash value must be a BufferSource');
    }
  }
  return hashes;
}

function hashesToHex(hashes: Uint8Array[]): string {
  var parts: string[] = [];
  for (var index = 0; index < hashes.length; index += 1) {
    var bytes = hashes[index]!;
    var text = '';
    for (var byte = 0; byte < bytes.length; byte += 1) {
      text += bytes[byte]!.toString(16).padStart(2, '0');
    }
    parts.push(text);
  }
  return parts.join(',');
}

function truncateReason(reason: string): string {
  var encoder = new (
    globalThis as unknown as { TextEncoder: new () => { encode: (text: string) => Uint8Array } }
  ).TextEncoder();
  var decoder = new (
    globalThis as unknown as { TextDecoder: new () => { decode: (bytes: Uint8Array) => string } }
  ).TextDecoder();
  var bytes = encoder.encode(reason);
  if (bytes.length <= 1024) return reason;
  var cut = 1024;
  while (cut > 0 && (bytes[cut]! & 0xc0) === 0x80) cut -= 1;
  return decoder.decode(bytes.subarray(0, cut));
}

export function WebTransport(this: Record<string, unknown>, url: unknown, options?: unknown) {
  if (!new.target) {
    throw new TypeError("Failed to construct 'WebTransport': Please use the 'new' operator.");
  }
  if (url === null || url === undefined) {
    throw domSyntaxError("Failed to construct 'WebTransport': The URL is not valid");
  }
  var raw = String(url).trim();
  if (raw === '' || !/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(raw)) {
    throw domSyntaxError("Failed to construct 'WebTransport': The URL is not valid");
  }
  var href = raw;
  var parsed: URL;
  try {
    parsed = new URL(raw);
    href = parsed.href;
  } catch (error) {
    throw domSyntaxError("Failed to construct 'WebTransport': The URL is not valid");
  }
  if (parsed.protocol !== 'https:' || parsed.href.indexOf('#') !== -1) {
    throw domSyntaxError("Failed to construct 'WebTransport': The URL is not valid");
  }
  var init: Record<string, unknown> = {};
  if (options !== undefined && options !== null) {
    if (typeof options !== 'object') {
      throw new TypeError("Failed to construct 'WebTransport': The options must be a dictionary");
    }
    init = options as Record<string, unknown>;
  }
  var protocols = parseProtocols(init);
  var hashes = parseHashes(init);
  var requestHeaders = parseHeaderList(init['headers']);
  var anticipatedUni = parseStreamCount(
    init['anticipatedConcurrentIncomingUnidirectionalStreams'],
    'anticipatedConcurrentIncomingUnidirectionalStreams',
  );
  var anticipatedBidi = parseStreamCount(
    init['anticipatedConcurrentIncomingBidirectionalStreams'],
    'anticipatedConcurrentIncomingBidirectionalStreams',
  );
  var congestion = 'default';
  if (init['congestionControl'] !== undefined) {
    var requested = String(init['congestionControl']);
    if (requested !== 'default' && requested !== 'throughput' && requested !== 'low-latency') {
      throw new TypeError("Failed to construct 'WebTransport': unknown congestionControl");
    }
    congestion = requested;
  }
  var blockedByCsp = false;
  var doc =
    typeof document !== 'undefined' && document !== null
      ? document
      : (zipHost as unknown as Record<string, unknown>)['__zipCSPWorkerDocument'];
  var extra: { effective: string; requireWebTransportHashes?: boolean } = {
    effective: 'connect-src',
  };
  if (hashes.length > 0 || init['serverCertificateHashes'] !== undefined) {
    extra.requireWebTransportHashes = true;
  }
  if (
    doc &&
    typeof hostFunction('__zipCSPAllowFetch') === 'function' &&
    (hostFunction('__zipCSPAllowFetch') as (...args: unknown[]) => unknown).call(
      zipHost,
      doc,
      'connect-src',
      href,
      extra,
    ) === false
  ) {
    blockedByCsp = true;
  }
  var origin = typeof location !== 'undefined' && location.origin ? location.origin : parsed.origin;
  var state: TransportState = {
    hostId: -1,
    state: 'connecting',
    protocol: '',
    readyResolve: function () {},
    readyReject: function () {},
    closedResolve: function () {},
    closedReject: function () {},
    readyPromise: Promise.resolve(),
    closedPromise: Promise.resolve({ closeCode: 0, reason: '' }),
    readySettled: false,
    closedSettled: false,
    sessionError: null,
    streams: {},
    pendingOpens: {},
    nextStreamId: 1,
    nextRequestId: 1,
    keying: {},
    incomingBi: null,
    incomingUni: null,
    incomingBiQueue: [],
    incomingUniQueue: [],
    datagramReader: null,
    datagramQueue: [],
    datagrams: null,
    draining: false,
    drainingResolve: function () {},
    drainingPromise: Promise.resolve(),
    reliability: 'pending',
    anticipatedUni: anticipatedUni,
    anticipatedBidi: anticipatedBidi,
    congestionControl: congestion,
    responseHeaders: null,
    incomingClosed: false,
    datagramsReadableType: init['datagramsReadableType'] === 'bytes' ? 'bytes' : null,
    incomingMaxBufferedDatagrams: 16,
    outgoingMaxBufferedDatagrams: 16,
    incomingMaxAge: null,
    outgoingMaxAge: null,
    datagramInFlight: 0,
    datagramDropped: 0,
    everReady: false,
    maxDatagramSize: 0,
    self: this,
  };
  state.drainingPromise = new Promise(function (resolve) {
    state.drainingResolve = resolve as () => void;
  });
  state.readyPromise = new Promise(function (resolve, reject) {
    state.readyResolve = resolve;
    state.readyReject = reject;
  });
  state.closedPromise = new Promise(function (resolve, reject) {
    state.closedResolve = resolve as (value: CloseInfo) => void;
    state.closedReject = reject;
  });
  Object.defineProperty(this, '__zipWebTransport', {
    value: state,
    configurable: true,
  });
  if (blockedByCsp) {
    void Promise.resolve().then(function () {
      failSession(state, sessionError('WebTransport connection blocked'));
    });
    return;
  }
  var start = hostFunction('__zipWebTransportStart');
  var hostId = -1;
  if (typeof start === 'function') {
    try {
      hostId = Number(
        (start as (...args: unknown[]) => unknown).call(
          zipHost,
          href,
          protocols.join('\u0001'),
          origin,
          hashesToHex(hashes),
          headersToText(requestHeaders),
          anticipatedUni === null ? 0 : anticipatedUni,
          anticipatedBidi === null ? 0 : anticipatedBidi,
        ),
      );
    } catch (error) {
      hostId = -1;
    }
  }
  state.hostId = hostId;
  if (hostId < 0) {
    void Promise.resolve().then(function () {
      failSession(state, sessionError('The connection could not be started'));
    });
    return;
  }
  STATES.set(hostId, state);
}

// `WebTransport` extends `EventTarget` in the API the page uses, but the
// pinned WebIDL declares no inheritance, so the prototype chain is plain and
// the event methods are copied onto it.
Object.defineProperty(WebTransport, 'prototype', {
  value: Object.create(Object.prototype),
  writable: false,
  configurable: false,
});
Object.defineProperty(WebTransport, 'length', { value: 1, configurable: true });

(function installWebTransportPrototype() {
  var proto = WebTransport.prototype as Record<string, unknown>;
  var eventProto = EventTarget.prototype as unknown as Record<string, unknown>;
  Object.defineProperty(proto, 'constructor', {
    value: WebTransport,
    writable: true,
    enumerable: false,
    configurable: true,
  });
  Object.defineProperty(proto, Symbol.toStringTag, {
    value: 'WebTransport',
    writable: false,
    enumerable: false,
    configurable: true,
  });
  defineOperation(
    proto as object,
    'addEventListener',
    eventProto['addEventListener'] as (...args: never[]) => unknown,
    2,
  );
  defineOperation(
    proto as object,
    'removeEventListener',
    eventProto['removeEventListener'] as (...args: never[]) => unknown,
    2,
  );
  defineOperation(
    proto as object,
    'dispatchEvent',
    eventProto['dispatchEvent'] as (...args: never[]) => unknown,
    1,
  );

  defineAccessor(proto as object, 'ready', function (this: unknown) {
    var state = maybeState(this);
    if (state === undefined) return rejectedTypeError();
    return state.readyPromise;
  });
  defineAccessor(proto as object, 'closed', function (this: unknown) {
    var state = maybeState(this);
    if (state === undefined) return rejectedTypeError();
    return state.closedPromise;
  });
  defineAccessor(proto as object, 'draining', function (this: unknown) {
    var state = maybeState(this);
    if (state === undefined) return rejectedTypeError();
    return state.drainingPromise;
  });
  defineAccessor(proto as object, 'reliability', function (this: unknown) {
    return stateOf(this).reliability;
  });
  defineAccessor(proto as object, 'congestionControl', function (this: unknown) {
    return stateOf(this).congestionControl;
  });
  defineAccessor(
    proto as object,
    'anticipatedConcurrentIncomingUnidirectionalStreams',
    function (this: unknown) {
      return stateOf(this).anticipatedUni;
    },
    function (this: unknown, value: unknown) {
      stateOf(this).anticipatedUni = parseStreamCount(
        value,
        'anticipatedConcurrentIncomingUnidirectionalStreams',
      );
    },
  );
  defineAccessor(
    proto as object,
    'anticipatedConcurrentIncomingBidirectionalStreams',
    function (this: unknown) {
      return stateOf(this).anticipatedBidi;
    },
    function (this: unknown, value: unknown) {
      stateOf(this).anticipatedBidi = parseStreamCount(
        value,
        'anticipatedConcurrentIncomingBidirectionalStreams',
      );
    },
  );
  defineAccessor(proto as object, 'responseHeaders', function (this: unknown) {
    return stateOf(this).responseHeaders;
  });
  defineAccessor(proto as object, 'protocol', function (this: unknown) {
    return stateOf(this).protocol;
  });
  defineAccessor(proto as object, 'datagrams', function (this: unknown) {
    var state = stateOf(this);
    if (state.datagrams === null) {
      return makeDatagramDuplex(state);
    }
    return state.datagrams;
  });
  defineAccessor(proto as object, 'incomingBidirectionalStreams', function (this: unknown) {
    var state = stateOf(this);
    var holder = state as unknown as { incomingBiStream?: unknown };
    if (holder.incomingBiStream === undefined) {
      var ReadableStreamCtor = (
        globalThis as unknown as {
          ReadableStream: new (source: unknown) => unknown;
        }
      ).ReadableStream;
      var stream = new ReadableStreamCtor({
        start: function (controller: ListenerController<unknown>) {
          state.incomingBi = controller;
          if (state.incomingClosed) {
            controller.close();
            return;
          }
          var queued = state.incomingBiQueue;
          state.incomingBiQueue = [];
          for (var index = 0; index < queued.length; index += 1) {
            controller.enqueue(queued[index]);
          }
        },
      });
      holder.incomingBiStream = stream;
    }
    return holder.incomingBiStream;
  });
  defineAccessor(proto as object, 'incomingUnidirectionalStreams', function (this: unknown) {
    var state = stateOf(this);
    var holder = state as unknown as { incomingUniStream?: unknown };
    if (holder.incomingUniStream === undefined) {
      var ReadableStreamCtor = (
        globalThis as unknown as {
          ReadableStream: new (source: unknown) => unknown;
        }
      ).ReadableStream;
      var stream = new ReadableStreamCtor({
        start: function (controller: ListenerController<unknown>) {
          state.incomingUni = controller;
          if (state.incomingClosed) {
            controller.close();
            return;
          }
          var queued = state.incomingUniQueue;
          state.incomingUniQueue = [];
          for (var index = 0; index < queued.length; index += 1) {
            controller.enqueue(queued[index]);
          }
        },
      });
      holder.incomingUniStream = stream;
    }
    return holder.incomingUniStream;
  });

  defineOperation(
    proto as object,
    'close',
    function (this: unknown, closeInfo?: unknown) {
      var state = stateOf(this);
      if (state.state === 'closed' || state.state === 'closing') return undefined;
      var info: Record<string, unknown> = {};
      if (closeInfo !== undefined && closeInfo !== null) {
        if (typeof closeInfo !== 'object') {
          throw new TypeError('The close options must be a dictionary');
        }
        info = closeInfo as Record<string, unknown>;
      }
      var closeCode = 0;
      if (info['closeCode'] !== undefined && info['closeCode'] !== null) {
        closeCode = Number(info['closeCode']) >>> 0;
      }
      var reason = info['reason'] === undefined ? '' : String(info['reason']);
      if (state.state !== 'connected') {
        var error = sessionError('The session was closed before it was ready');
        failSession(state, error);
        sendCommand(state, 7, closeCode, 0, truncateReason(reason));
        state.state = 'closed';
        dispatchEvent.call(
          state.self,
          new (Event as unknown as new (type: string) => EventLike)('close'),
        );
        return undefined;
      }
      state.state = 'closing';
      closeIncoming(state);
      closeDatagrams(state);
      sendCommand(state, 7, closeCode, 0, truncateReason(reason));
      state.state = 'closed';
      if (!state.closedSettled) {
        state.closedSettled = true;
        state.closedResolve({ closeCode: closeCode, reason: reason });
      }
      if (!state.readySettled) {
        state.readySettled = true;
        state.readyResolve(undefined);
      }
      dispatchEvent.call(
        state.self,
        new (Event as unknown as new (type: string) => EventLike)('close'),
      );
      return undefined;
    },
    0,
  );

  defineOperation(
    proto as object,
    'getStats',
    function (this: unknown) {
      var maybe = maybeState(this);
      if (maybe === undefined) return rejectedTypeError();
      const state = maybe;
      var snapshot = function () {
        return {
          datagrams: {
            expiredOutgoing: 0,
            droppedIncoming: state.datagramDropped,
            expiredIncoming: 0,
            lostOutgoing: 0,
          },
          estimatedSendRate: null,
          minRtt: 1,
          smoothedRtt: 1,
          rttVariation: 0,
        };
      };
      if (state.everReady) return Promise.resolve(snapshot());
      if (state.state === 'closed') return rejectedInvalidState();
      return state.readyPromise.then(
        function () {
          return snapshot();
        },
        function () {
          throw new DOMException('The transport is closed', 'InvalidStateError');
        },
      );
    },
    0,
  );

  defineOperation(
    proto as object,
    'exportKeyingMaterial',
    function (this: unknown, label: unknown, context: unknown, outputLength: unknown) {
      var maybe = maybeState(this);
      if (maybe === undefined) return rejectedTypeError();
      const state = maybe;
      if (arguments.length < 3) {
        return Promise.reject(new TypeError('exportKeyingMaterial requires 3 arguments'));
      }
      var labelBytes: Uint8Array;
      var contextBytes: Uint8Array;
      try {
        labelBytes = toBytes(label);
        contextBytes = toBytes(context);
      } catch (error) {
        return Promise.reject(error);
      }
      if (labelBytes.length > 255 || contextBytes.length > 255) {
        return Promise.reject(
          new RangeError('The label and context must not be longer than 255 bytes'),
        );
      }
      var length = Number(outputLength) >>> 0;
      if (length === 0 || length > 4096) {
        return Promise.reject(new RangeError('The output length must be between 1 and 4096'));
      }
      if (state.state === 'closed' || state.state === 'closing') return rejectedInvalidState();
      var request = state.nextRequestId;
      state.nextRequestId += 1;
      return new Promise(function (resolve, reject) {
        state.keying[request] = {
          resolve: resolve as (data: Uint8Array) => void,
          reject: reject,
        };
        sendCommand(
          state,
          8,
          request,
          length,
          bytesToLatin1(labelBytes),
          bytesToLatin1(contextBytes),
        );
      });
    },
    3,
  );

  defineOperation(
    proto as object,
    'createBidirectionalStream',
    function (this: unknown, options?: unknown) {
      var maybe = maybeState(this);
      if (maybe === undefined) return rejectedTypeError();
      const state = maybe;
      var parsed: { sendOrder: number; sendGroup: unknown };
      try {
        parsed = parseStreamOptions(state, options);
      } catch (error) {
        return Promise.reject(error);
      }
      return state.readyPromise.then(
        function () {
          return new Promise(function (resolve, reject) {
            try {
              if (state.state !== 'connected') {
                throw new DOMException('The session is closed', 'InvalidStateError');
              }
              var id = state.nextStreamId;
              state.nextStreamId += 1;
              var stream = makeBidi(state, id);
              var entry = ensureEntry(state, id);
              entry.sendOrder = parsed.sendOrder;
              assignSendGroup(entry, parsed.sendGroup);
              state.pendingOpens[id] = {
                stream: stream,
                resolve: resolve as (stream: unknown) => void,
                reject: reject,
              };
              sendCommand(state, 0, id, 0, '');
            } catch (error) {
              reject(error);
            }
          });
        },
        function (error) {
          if (state.state === 'closed') {
            throw new DOMException('The session is closed', 'InvalidStateError');
          }
          throw error;
        },
      );
    },
    0,
  );

  defineOperation(
    proto as object,
    'createUnidirectionalStream',
    function (this: unknown, options?: unknown) {
      var maybe = maybeState(this);
      if (maybe === undefined) return rejectedTypeError();
      const state = maybe;
      var parsed: { sendOrder: number; sendGroup: unknown };
      try {
        parsed = parseStreamOptions(state, options);
      } catch (error) {
        return Promise.reject(error);
      }
      return state.readyPromise.then(
        function () {
          return new Promise(function (resolve, reject) {
            try {
              if (state.state !== 'connected') {
                throw new DOMException('The session is closed', 'InvalidStateError');
              }
              var id = state.nextStreamId;
              state.nextStreamId += 1;
              var writable = makeWriter(state, id);
              var entry = ensureEntry(state, id);
              entry.sendOrder = parsed.sendOrder;
              assignSendGroup(entry, parsed.sendGroup);
              state.pendingOpens[id] = {
                stream: writable,
                resolve: resolve as (stream: unknown) => void,
                reject: reject,
              };
              sendCommand(state, 1, id, 0, '');
            } catch (error) {
              reject(error);
            }
          });
        },
        function (error) {
          if (state.state === 'closed') {
            throw new DOMException('The session is closed', 'InvalidStateError');
          }
          throw error;
        },
      );
    },
    0,
  );

  defineOperation(
    proto as object,
    'createSendGroup',
    function (this: unknown) {
      var state = stateOf(this);
      if (state.state === 'closed' || state.state === 'closing') {
        throw new DOMException('The transport is closed', 'InvalidStateError');
      }
      return makeSendGroup(state);
    },
    0,
  );

  defineAccessor(WebTransport as unknown as object, 'supportsReliableOnly', function () {
    return false;
  });
  installHandler(WebTransport.prototype, 'onerror');
  installHandler(WebTransport.prototype, 'onclose');
})();

Object.defineProperty(globalThis, 'WebTransport', {
  value: WebTransport,
  writable: true,
  configurable: true,
});
installEventHook();
(zipHost as unknown as Record<string, unknown>)['__zipEnsureWebTransportClasses'] = ensureClasses;
if (typeof (globalThis as unknown as { WritableStream?: unknown }).WritableStream === 'function') {
  ensureClasses();
}
