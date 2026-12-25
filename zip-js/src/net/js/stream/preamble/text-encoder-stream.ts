// `TextEncoderStream`: encodes written strings into UTF-8 bytes.
//
// The readable side holds `Uint8Array` chunks. An input chunk is converted to
// a string the way `TextEncoder.encode` does (a lone surrogate becomes
// U+FFFD), then emitted as the bytes of that string.

import type {
  StreamController,
  TextEncoderStreamInstance,
  UnderlyingSource,
  WritableSink,
} from './types';
import { ReadableStream } from './readable';
import { WritableStream } from './writable';

export function TextEncoderStream(this: TextEncoderStreamInstance) {
  if (!new.target) {
    throw new TypeError("Failed to construct 'TextEncoderStream': use 'new'");
  }
  var encoder = new (globalThis.TextEncoder as unknown as new () => {
    encode: (text: string) => Uint8Array;
  })();
  var controller: StreamController | null = null;
  var readable = new (ReadableStream as unknown as new (
    source?: UnderlyingSource,
    strategy?: unknown,
  ) => object)({
    start: function (value) {
      controller = value;
    },
  });
  var writable = new (WritableStream as unknown as new (
    sink?: WritableSink,
    strategy?: unknown,
  ) => object)({
    write: function (chunk: unknown) {
      if (typeof chunk === 'symbol') {
        throw new TypeError('Cannot convert a Symbol value to a string');
      }
      var text = String(chunk);
      var bytes = encoder.encode(text);
      if (bytes.length > 0) {
        controller!.enqueue(bytes);
      }
    },
    close: function () {
      controller!.close();
    },
    abort: function (reason: unknown) {
      controller!.error(reason);
    },
  });
  this.readable = readable;
  this.writable = writable;
  this.encoding = 'utf-8';
}
Object.defineProperty(TextEncoderStream.prototype, Symbol.toStringTag, {
  value: 'TextEncoderStream',
  configurable: true,
});
