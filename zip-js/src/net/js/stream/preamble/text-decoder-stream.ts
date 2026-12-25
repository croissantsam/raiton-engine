import type {
  StreamController,
  TextDecoderStreamInstance,
  UnderlyingSource,
  WritableSink,
} from './types';
import { ReadableStream } from './readable';
import { WritableStream } from './writable';

export function TextDecoderStream(
  this: TextDecoderStreamInstance,
  label?: string,
  options?: TextDecoderOptions,
) {
  if (!new.target) {
    throw new TypeError("Failed to construct 'TextDecoderStream': use 'new'");
  }
  var decoder = new (globalThis.TextDecoder as unknown as new (
    label?: string,
    options?: TextDecoderOptions,
  ) => TextDecoder)(label, options);
  var controller: StreamController | null = null;
  var pending = new Uint8Array(0);
  var readable = new (ReadableStream as unknown as new (
    source?: UnderlyingSource,
    strategy?: unknown,
  ) => object)({
    start: function (value) {
      controller = value;
    },
  });
  function decodeBytes(bytes: Uint8Array, last: boolean) {
    if (decoder.encoding !== 'utf-8' || last) {
      var combined = new Uint8Array(pending.length + bytes.length);
      combined.set(pending, 0);
      combined.set(bytes, pending.length);
      pending = new Uint8Array(0);
      return decoder.decode(combined);
    }
    var combined = new Uint8Array(pending.length + bytes.length);
    combined.set(pending, 0);
    combined.set(bytes, pending.length);
    var cut = combined.length;
    // Hold an incomplete trailing UTF-8 sequence for the next chunk.
    var max = Math.min(3, combined.length);
    for (var back = 1; back <= max; back++) {
      var byte = combined[combined.length - back]!;
      if ((byte & 0xc0) === 0x80) {
        continue;
      }
      var needed = byte < 0x80 ? 1 : byte >= 0xf0 ? 4 : byte >= 0xe0 ? 3 : byte >= 0xc0 ? 2 : 1;
      if (back < needed) {
        cut = combined.length - back;
      }
      break;
    }
    pending = combined.slice(cut);
    return decoder.decode(combined.slice(0, cut));
  }
  function toBytes(chunk: unknown): Uint8Array {
    if (chunk instanceof Uint8Array) return chunk;
    if (chunk instanceof ArrayBuffer) return new Uint8Array(chunk);
    if (ArrayBuffer.isView(chunk)) {
      return new Uint8Array(chunk.buffer, chunk.byteOffset, chunk.byteLength);
    }
    return new Uint8Array(0);
  }
  var writable = new (WritableStream as unknown as new (
    sink?: WritableSink,
    strategy?: unknown,
  ) => object)({
    write: function (chunk: unknown) {
      var text = decodeBytes(toBytes(chunk), false);
      if (text !== '') {
        controller!.enqueue(text);
      }
    },
    close: function () {
      var text = new Uint8Array(pending.length);
      text.set(pending, 0);
      pending = new Uint8Array(0);
      var rest = decoder.decode(text);
      if (rest !== '') controller!.enqueue(rest);
      controller!.close();
    },
    abort: function (reason: unknown) {
      controller!.error(reason);
    },
  });
  this.readable = readable;
  this.writable = writable;
  this.encoding = decoder.encoding;
}
Object.defineProperty(TextDecoderStream.prototype, Symbol.toStringTag, {
  value: 'TextDecoderStream',
  configurable: true,
});
