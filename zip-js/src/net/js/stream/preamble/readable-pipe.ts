import { host as zipHost } from 'zip:host';
import type { PipeDestination, PipeOptions, ReadableStreamLike } from './types';
import { ReadableStream } from './readable';
import { stateOf } from './readable-state';
import { WritableStream } from './writable';

ReadableStream.prototype.pipeTo = function pipeTo(
  this: ReadableStreamLike,
  destination: PipeDestination,
  options?: PipeOptions,
) {
  var sourceState = stateOf(this);
  if (sourceState.reader !== null) {
    return Promise.reject(new TypeError('The stream is locked'));
  }
  if (!(destination instanceof WritableStream)) {
    return Promise.reject(new TypeError('The destination is not a WritableStream'));
  }
  if (destination.locked) {
    return Promise.reject(new TypeError('The destination is locked'));
  }
  var signal = options !== undefined && options !== null ? options.signal : undefined;
  var preventAbort = options !== undefined && options !== null && options.preventAbort === true;
  var preventCancel = options !== undefined && options !== null && options.preventCancel === true;
  var preventClose = options !== undefined && options !== null && options.preventClose === true;
  var reader = this.getReader();
  var writer = destination.getWriter();
  var aborted = false;
  var unlisten: (() => void) | null = null;
  if (signal !== undefined) {
    if (signal.aborted) {
      reader.releaseLock();
      writer.releaseLock();
      return Promise.reject(signal.reason);
    }
    unlisten = zipHost.__zipAddAbortAlgorithm(
      signal,
      function (this: ReadableStreamLike) {
        aborted = true;
        if (!preventAbort) {
          destination.abort(signal!.reason).catch(function () {});
        }
        if (!preventCancel) {
          this.cancel(signal!.reason).catch(function () {});
        }
      }.bind(this),
    ) as () => void;
  }
  function cleanup() {
    if (unlisten !== null) {
      unlisten();
      unlisten = null;
    }
  }
  function step(): Promise<unknown> {
    return reader.read().then(
      function (result) {
        if (result.done) {
          if (preventClose) {
            writer.releaseLock();
            cleanup();
            return undefined;
          }
          return writer.close().then(function () {
            writer.releaseLock();
            cleanup();
            return undefined;
          });
        }
        return writer.write(result.value).then(step, function (error: unknown) {
          cleanup();
          if (!preventCancel) {
            reader.cancel(error).catch(function () {});
          }
          throw error;
        });
      },
      function (error: unknown) {
        cleanup();
        if (!preventAbort) {
          return writer.abort(error).then(
            function () {
              writer.releaseLock();
              throw error;
            },
            function () {
              writer.releaseLock();
              throw error;
            },
          );
        }
        writer.releaseLock();
        throw error;
      },
    );
  }
  return step().then(function () {
    if (aborted) {
      throw signal!.reason;
    }
  });
};

ReadableStream.prototype.pipeThrough = function pipeThrough(
  this: ReadableStreamLike,
  transform: unknown,
  options?: PipeOptions,
) {
  if (
    transform === null ||
    typeof transform !== 'object' ||
    (transform as { readable?: unknown }).readable === undefined ||
    (transform as { writable?: unknown }).writable === undefined
  ) {
    throw new TypeError('The transform is not a TransformStream');
  }
  var source = this;
  var pipe = source.pipeTo((transform as { writable: PipeDestination }).writable, options);
  pipe.catch(function (error: unknown) {
    try {
      if (
        (transform as { readable?: { cancel?: (reason: unknown) => unknown } }).readable &&
        typeof (transform as { readable?: { cancel?: unknown } }).readable!.cancel === 'function'
      ) {
        (transform as { readable: { cancel: (reason: unknown) => unknown } }).readable.cancel(
          error,
        );
      }
    } catch (ignored) {}
  });
  return (transform as { readable: unknown }).readable;
};
