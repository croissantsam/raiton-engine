import { bytesToLatin1, toBytes } from './webtransport-state-helpers';
import { sendCommand } from './webtransport-state-values';
import { ensureClasses } from './webtransport-state-classes';
import type { ListenerController, StreamEntry, TransportState } from './webtransport-types';

export function ensureEntry(state: TransportState, id: number): StreamEntry {
  var entry = state.streams[id];
  if (entry === undefined) {
    entry = {
      id,
      reader: null,
      writer: null,
      readableDone: false,
      pending: [],
      bytesWritten: 0,
      bytesReceived: 0,
      bytesRead: 0,
      sendOrder: 0,
      sendGroup: null,
    };
    state.streams[id] = entry;
  }
  return entry;
}

export function makeReader(state: TransportState, id: number): unknown {
  var entry = ensureEntry(state, id);
  var ReadableStreamCtor = (
    globalThis as unknown as {
      ReadableStream: new (source: unknown) => unknown;
    }
  ).ReadableStream;
  var stream = new ReadableStreamCtor({
    start: function (controller: ListenerController<Uint8Array>) {
      entry.reader = controller;
      var queued = entry.pending;
      entry.pending = [];
      for (var index = 0; index < queued.length; index += 1) {
        controller.enqueue(queued[index]!);
      }
    },
    cancel: function () {
      entry.readableDone = true;
      sendCommand(state, 5, id, 0, '');
    },
    onRead: function (bytes: number) {
      entry.bytesRead += bytes;
    },
  });
  Object.defineProperty(stream, '__zipEntry', { value: entry, configurable: true });
  Object.defineProperty(stream, '__zipStream', {
    value: { entry: entry, state: state },
    configurable: true,
  });
  Object.setPrototypeOf(stream, ensureClasses().receive.prototype);
  return stream;
}

export function makeWriter(state: TransportState, id: number): unknown {
  var entry = ensureEntry(state, id);
  var WritableStreamCtor = (
    globalThis as unknown as {
      WritableStream: new (sink: unknown) => unknown;
    }
  ).WritableStream;
  var stream = new WritableStreamCtor({
    start: function (controller: { error: (value: unknown) => void }) {
      entry.writer = controller;
    },
    write: function (chunk: unknown) {
      var bytes = toBytes(chunk);
      entry.bytesWritten += bytes.length;
      sendCommand(state, 2, id, bytes.length, bytesToLatin1(bytes));
    },
    close: function () {
      sendCommand(state, 3, id, 0, '');
      return Promise.resolve(undefined);
    },
    abort: function (reason: unknown) {
      var code = 0;
      if (
        reason !== null &&
        reason !== undefined &&
        typeof reason === 'object' &&
        (reason as Record<string, unknown>)['streamErrorCode'] !== null &&
        (reason as Record<string, unknown>)['streamErrorCode'] !== undefined
      ) {
        code = Number((reason as Record<string, unknown>)['streamErrorCode']) >>> 0;
      }
      sendCommand(state, 4, id, code, '');
    },
  });
  Object.defineProperty(stream, '__zipEntry', { value: entry, configurable: true });
  Object.defineProperty(stream, '__zipStream', {
    value: { entry: entry, state: state },
    configurable: true,
  });
  Object.setPrototypeOf(stream, ensureClasses().send.prototype);
  return stream;
}

export function makeBidi(state: TransportState, id: number): unknown {
  var classes = ensureClasses();
  var stream = Object.create(classes.bidi.prototype) as object;
  Object.defineProperty(stream, '__zipBidi', {
    value: { readable: makeReader(state, id), writable: makeWriter(state, id) },
    configurable: true,
  });
  return stream;
}

export function makeSendGroup(state: TransportState): unknown {
  var group = Object.create(ensureClasses().group.prototype) as Record<string, unknown>;
  Object.defineProperty(group, '__zipTransport', { value: state, configurable: true });
  Object.defineProperty(group, '__zipStreams', {
    value: [] as StreamEntry[],
    configurable: true,
  });
  return group;
}

export function deliverIncomingBi(state: TransportState, stream: unknown): void {
  if (state.incomingBi !== null) {
    state.incomingBi.enqueue(stream);
  } else {
    state.incomingBiQueue.push(stream);
  }
}

export function deliverIncomingUni(state: TransportState, stream: unknown): void {
  if (state.incomingUni !== null) {
    state.incomingUni.enqueue(stream);
  } else {
    state.incomingUniQueue.push(stream);
  }
}
