import type { ReadableStreamLike, StreamController, UnderlyingSource } from './types';
import { ReadableStream } from './readable';
import { stateOf } from './readable-state';

// Copies a chunk the way structured clone does for the second branch of a
// tee: buffers and views get fresh storage with the same type and offset.
export function cloneChunk(chunk: unknown): unknown {
  if (chunk instanceof ArrayBuffer) {
    return chunk.slice(0);
  }
  if (ArrayBuffer.isView(chunk)) {
    var copy = chunk.buffer.slice(0);
    if (chunk instanceof DataView) {
      return new DataView(copy, chunk.byteOffset, chunk.byteLength);
    }
    return new (
      chunk as unknown as {
        constructor: new (
          buffer: ArrayBufferLike,
          byteOffset: number,
          length: number,
        ) => ArrayBufferView;
      }
    ).constructor(copy, chunk.byteOffset, (chunk as unknown as { length: number }).length);
  }
  return chunk;
}

// Splits the stream into two branches that receive the same chunks.
ReadableStream.prototype.tee = function tee(this: ReadableStreamLike) {
  var state = stateOf(this);
  if (state.reader !== null) {
    throw new TypeError('The stream is locked');
  }
  var controllers: (StreamController | null)[] = [null, null];
  var cancelled = [false, false];
  var reader = this.getReader();
  function branch(index: number) {
    return new (ReadableStream as unknown as new (
      source?: UnderlyingSource,
      strategy?: unknown,
    ) => object)({
      start: function (controller) {
        controllers[index] = controller;
      },
      cancel: function (reason: unknown) {
        cancelled[index] = true;
        if (cancelled[0] && cancelled[1]) {
          return reader.cancel(reason);
        }
        return undefined;
      },
    });
  }
  var first = branch(0);
  var second = branch(1);
  function pump() {
    reader.read().then(
      function (result) {
        if (result.done) {
          controllers[0]!.close();
          controllers[1]!.close();
          return;
        }
        if (!cancelled[0]) {
          try {
            controllers[0]!.enqueue(result.value);
          } catch (error) {}
        }
        if (!cancelled[1]) {
          try {
            controllers[1]!.enqueue(cloneChunk(result.value));
          } catch (error) {}
        }
        if (cancelled[0] && cancelled[1]) {
          return;
        }
        pump();
      },
      function (error: unknown) {
        controllers[0]!.error(error);
        controllers[1]!.error(error);
      },
    );
  }
  pump();
  return [first, second];
};
