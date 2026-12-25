import {
  bufferedDatagrams,
  datagramMaxAge,
  defineAccessor,
  defineOperation,
  rejectedInvocation,
  requireRecord,
} from './webtransport-state-helpers';
import { sendOrderValue, validateSendGroup, assignSendGroup } from './webtransport-state-values';
import type { StreamClasses, StreamEntry, TransportState } from './webtransport-types';

interface StreamRecord {
  entry: StreamEntry;
  state: TransportState;
}

interface DatagramWriterRecord {
  state: TransportState;
  sendOrder: number;
  sendGroup: unknown;
}

interface DatagramsRecord {
  state: TransportState;
  readable: unknown;
}

interface WriterRecord {
  state: TransportState;
  entry: StreamEntry;
}

export function defineSendStreamPrototype(classes: StreamClasses): void {
  var proto = classes.send.prototype;
  defineAccessor(
    proto,
    'sendOrder',
    function (this: unknown) {
      return requireRecord<StreamRecord>(this, '__zipStream').entry.sendOrder;
    },
    function (this: unknown, value: unknown) {
      requireRecord<StreamRecord>(this, '__zipStream').entry.sendOrder = sendOrderValue(value);
    },
  );
  defineAccessor(
    proto,
    'sendGroup',
    function (this: unknown) {
      return requireRecord<StreamRecord>(this, '__zipStream').entry.sendGroup;
    },
    function (this: unknown, value: unknown) {
      var record = requireRecord<StreamRecord>(this, '__zipStream');
      assignSendGroup(record.entry, validateSendGroup(record.state, value, 'InvalidStateError'));
    },
  );
  defineOperation(
    proto,
    'getStats',
    function (this: unknown) {
      var record: StreamRecord;
      try {
        record = requireRecord<StreamRecord>(this, '__zipStream');
      } catch (_) {
        return rejectedInvocation();
      }
      var written = record.entry.bytesWritten;
      return Promise.resolve({
        bytesWritten: written,
        bytesSent: written,
        bytesAcknowledged: written,
      });
    },
    0,
  );
  defineOperation(
    proto,
    'getWriter',
    function (this: unknown) {
      var record = requireRecord<StreamRecord>(this, '__zipStream');
      var ctor = (
        globalThis as unknown as {
          WritableStream: { prototype: { getWriter: (this: unknown) => unknown } };
        }
      ).WritableStream;
      var writer = ctor.prototype.getWriter.call(this) as object;
      Object.setPrototypeOf(writer, classes.writer.prototype);
      Object.defineProperty(writer, '__zipWriter', {
        value: { state: record.state, entry: record.entry, stream: this },
        configurable: true,
      });
      return writer;
    },
    0,
  );
}

export function defineWriterPrototype(classes: StreamClasses): void {
  var proto = classes.writer.prototype;
  defineOperation(
    proto,
    'atomicWrite',
    function (this: unknown, chunk?: unknown) {
      var record: WriterRecord;
      try {
        record = requireRecord<WriterRecord>(this, '__zipWriter');
      } catch (_) {
        return rejectedInvocation();
      }
      void record;
      var write = (this as { write?: (value: unknown) => unknown }).write;
      if (typeof write !== 'function') return Promise.resolve(undefined);
      if (arguments.length === 0) return Promise.resolve(undefined);
      return Promise.resolve(write.call(this, chunk)).then(function () {
        return undefined;
      });
    },
    0,
  );
  defineOperation(
    proto,
    'commit',
    function (this: unknown) {
      requireRecord<WriterRecord>(this, '__zipWriter');
      return undefined;
    },
    0,
  );
}

export function defineReceiveStreamPrototype(classes: StreamClasses): void {
  defineOperation(
    classes.receive.prototype,
    'getStats',
    function (this: unknown) {
      var record: StreamRecord;
      try {
        record = requireRecord<StreamRecord>(this, '__zipStream');
      } catch (_) {
        return rejectedInvocation();
      }
      return Promise.resolve({
        bytesReceived: record.entry.bytesReceived,
        bytesRead: record.entry.bytesRead,
      });
    },
    0,
  );
}

export function defineGroupPrototype(classes: StreamClasses): void {
  defineOperation(
    classes.group.prototype,
    'getStats',
    function (this: unknown) {
      var group = this as { __zipStreams?: StreamEntry[] };
      if (group === null || group === undefined || !Array.isArray(group.__zipStreams)) {
        return rejectedInvocation();
      }
      var written = 0;
      for (var index = 0; index < group.__zipStreams.length; index += 1) {
        written += group.__zipStreams[index]!.bytesWritten;
      }
      return Promise.resolve({
        bytesWritten: written,
        bytesSent: written,
        bytesAcknowledged: written,
      });
    },
    0,
  );
}

export function defineDatagramWriterPrototype(classes: StreamClasses): void {
  var proto = classes.datagramWriter.prototype;
  defineAccessor(
    proto,
    'sendOrder',
    function (this: unknown) {
      return requireRecord<DatagramWriterRecord>(this, '__zipDatagramWriter').sendOrder;
    },
    function (this: unknown, value: unknown) {
      requireRecord<DatagramWriterRecord>(this, '__zipDatagramWriter').sendOrder =
        sendOrderValue(value);
    },
  );
  defineAccessor(
    proto,
    'sendGroup',
    function (this: unknown) {
      return requireRecord<DatagramWriterRecord>(this, '__zipDatagramWriter').sendGroup;
    },
    function (this: unknown, value: unknown) {
      var record = requireRecord<DatagramWriterRecord>(this, '__zipDatagramWriter');
      record.sendGroup = validateSendGroup(record.state, value, 'InvalidStateError');
    },
  );
}

export function defineDatagramDuplexPrototype(
  classes: StreamClasses,
  makeDatagramWriter: (state: TransportState, options: unknown) => unknown,
): void {
  var proto = classes.datagrams.prototype;
  defineAccessor(proto, 'readable', function (this: unknown) {
    return requireRecord<DatagramsRecord>(this, '__zipDatagrams').readable;
  });
  defineAccessor(proto, 'maxDatagramSize', function (this: unknown) {
    return requireRecord<DatagramsRecord>(this, '__zipDatagrams').state.maxDatagramSize >>> 0;
  });
  defineAccessor(
    proto,
    'incomingMaxAge',
    function (this: unknown) {
      return requireRecord<DatagramsRecord>(this, '__zipDatagrams').state.incomingMaxAge;
    },
    function (this: unknown, value: unknown) {
      requireRecord<DatagramsRecord>(this, '__zipDatagrams').state.incomingMaxAge = datagramMaxAge(
        value as number,
      );
    },
  );
  defineAccessor(
    proto,
    'outgoingMaxAge',
    function (this: unknown) {
      return requireRecord<DatagramsRecord>(this, '__zipDatagrams').state.outgoingMaxAge;
    },
    function (this: unknown, value: unknown) {
      requireRecord<DatagramsRecord>(this, '__zipDatagrams').state.outgoingMaxAge = datagramMaxAge(
        value as number,
      );
    },
  );
  defineAccessor(
    proto,
    'incomingMaxBufferedDatagrams',
    function (this: unknown) {
      return requireRecord<DatagramsRecord>(this, '__zipDatagrams').state
        .incomingMaxBufferedDatagrams;
    },
    function (this: unknown, value: unknown) {
      requireRecord<DatagramsRecord>(this, '__zipDatagrams').state.incomingMaxBufferedDatagrams =
        bufferedDatagrams(value as number);
    },
  );
  defineAccessor(
    proto,
    'outgoingMaxBufferedDatagrams',
    function (this: unknown) {
      return requireRecord<DatagramsRecord>(this, '__zipDatagrams').state
        .outgoingMaxBufferedDatagrams;
    },
    function (this: unknown, value: unknown) {
      requireRecord<DatagramsRecord>(this, '__zipDatagrams').state.outgoingMaxBufferedDatagrams =
        bufferedDatagrams(value as number);
    },
  );
  defineOperation(
    proto,
    'createWritable',
    function (this: unknown, options?: unknown) {
      var record = requireRecord<DatagramsRecord>(this, '__zipDatagrams');
      return makeDatagramWriter(record.state, options);
    },
    0,
  );
}

export function defineBidiPrototype(classes: StreamClasses): void {
  var proto = classes.bidi.prototype;
  defineAccessor(proto, 'readable', function (this: unknown) {
    return requireRecord<{ readable: unknown }>(this, '__zipBidi').readable;
  });
  defineAccessor(proto, 'writable', function (this: unknown) {
    return requireRecord<{ writable: unknown }>(this, '__zipBidi').writable;
  });
}
