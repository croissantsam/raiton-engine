import { ensureClasses } from './webtransport-state-classes';
import type { ListenerController, TransportState } from './webtransport-types';

function makeDatagramReadable(state: TransportState): unknown {
  var ReadableStreamCtor = (
    globalThis as unknown as {
      ReadableStream: new (source: unknown) => unknown;
    }
  ).ReadableStream;
  return new ReadableStreamCtor({
    start: function (controller: ListenerController<Uint8Array>) {
      state.datagramReader = controller;
      var queued = state.datagramQueue;
      state.datagramQueue = [];
      for (var index = 0; index < queued.length; index += 1) {
        controller.enqueue(queued[index]!);
      }
    },
    byob: state.datagramsReadableType === 'bytes',
    byobErrorOnOverflow: state.datagramsReadableType === 'bytes',
  });
}

export function makeDatagramDuplex(state: TransportState): unknown {
  var duplex = Object.create(ensureClasses().datagrams.prototype) as object;
  Object.defineProperty(duplex, '__zipDatagrams', {
    value: { state: state, readable: makeDatagramReadable(state) },
    configurable: true,
  });
  state.datagrams = duplex;
  return duplex;
}

export function closeDatagrams(state: TransportState): void {
  if (state.datagramReader !== null) {
    try {
      state.datagramReader.close();
    } catch (ignored) {}
    state.datagramReader = null;
  }
}

export function errorDatagrams(state: TransportState, error: unknown): void {
  if (state.datagramReader !== null) {
    try {
      state.datagramReader.error(error);
    } catch (ignored) {}
    state.datagramReader = null;
  }
}
