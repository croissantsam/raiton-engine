// Entry point of the minimal `ReadableStream` bundle.
//
// Installed once per realm by `zip_js::net::install`, before the network
// classes. It covers what a page does with a body: an underlying source with
// `start`, `pull` and `cancel`, the controller with `enqueue`, `close` and
// `error`, a default reader and a BYOB reader, each with `read`, `cancel`,
// `releaseLock` and `closed`. A chunk is a `Uint8Array`; a value of another
// type is passed to the page as it was enqueued, as the standard says.

import { host as zipHost } from 'zip:host';
import { ReadableStream, ReadableStreamBYOBReader, ReadableStreamDefaultReader } from './readable';
import './readable-tee';
import './readable-pipe';
import './readable-values';
import { WritableStream, WritableStreamDefaultWriter } from './writable';
import { TextDecoderStream } from './text-decoder-stream';
import { TextEncoderStream } from './text-encoder-stream';

export function install(): void {
  if ((zipHost.__zipStreamClasses as unknown) === true) {
    return;
  }
  (zipHost as unknown as { __zipStreamClasses: boolean }).__zipStreamClasses = true;

  (globalThis as unknown as { ReadableStream: unknown }).ReadableStream = ReadableStream;
  (globalThis as unknown as { ReadableStreamDefaultReader: unknown }).ReadableStreamDefaultReader =
    ReadableStreamDefaultReader;
  (globalThis as unknown as { ReadableStreamBYOBReader: unknown }).ReadableStreamBYOBReader =
    ReadableStreamBYOBReader;
  (globalThis as unknown as { WritableStream: unknown }).WritableStream = WritableStream;
  (globalThis as unknown as { WritableStreamDefaultWriter: unknown }).WritableStreamDefaultWriter =
    WritableStreamDefaultWriter;
  (globalThis as unknown as { TextDecoderStream: unknown }).TextDecoderStream = TextDecoderStream;
  (globalThis as unknown as { TextEncoderStream: unknown }).TextEncoderStream = TextEncoderStream;
  var ensure = (zipHost as unknown as { __zipEnsureWebTransportClasses?: () => void })
    .__zipEnsureWebTransportClasses;
  if (typeof ensure === 'function') {
    ensure();
  }
}

install();
