import {
  MAX_CHANNELS,
  MAX_SAMPLE_RATE,
  MIN_SAMPLE_RATE,
  QUANTUM,
  audioDomError,
  audioRangeError,
  audioTypeError,
  dictMember,
  hasMember,
  toFiniteNumber,
  toULong,
} from './base';
import { BaseAudioContext } from './base-context';
import { AudioBuffer } from './buffer';
import { OfflineAudioCompletionEvent } from './events';
import { audioRealmIsFullyActive, renderQuantum } from './render';
import type {
  BaseAudioContextInternal,
  OfflineContext,
  RenderRequest,
  SuspendEntry,
} from './types';

export function OfflineAudioContext(
  this: OfflineContext,
  options: unknown,
  length?: unknown,
  sampleRate?: unknown,
) {
  var realmGlobal =
    (new.target && (new.target as unknown as { __zipRealmGlobal?: unknown }).__zipRealmGlobal) ||
    globalThis;
  if (!audioRealmIsFullyActive(realmGlobal)) {
    throw audioDomError('InvalidStateError', 'The document is not fully active');
  }
  var channels;
  var frames;
  var rate;
  if (typeof options === 'object' && options !== null) {
    if (!hasMember(options, 'sampleRate')) {
      throw audioTypeError(
        "Failed to construct 'OfflineAudioContext': required member 'sampleRate' is not present",
      );
    }
    channels = toULong(
      dictMember(options, 'numberOfChannels') === undefined
        ? 1
        : dictMember(options, 'numberOfChannels'),
    );
    frames =
      dictMember(options, 'length') === undefined || dictMember(options, 'length') === null
        ? null
        : toULong((options as { length?: unknown }).length);
    rate = Number((options as { sampleRate?: unknown }).sampleRate);
    if (
      channels < 1 ||
      channels > MAX_CHANNELS ||
      (frames !== null && frames < 1) ||
      !(rate >= MIN_SAMPLE_RATE && rate <= MAX_SAMPLE_RATE)
    ) {
      throw audioDomError('NotSupportedError', 'The context options are not supported');
    }
    var hint = dictMember(options, 'renderSizeHint');
    var quantum = QUANTUM;
    if (hint !== undefined && hint !== null && hint !== 'default' && hint !== 'hardware') {
      var size = toULong(hint);
      if (size < 1 || size > Math.floor(6 * rate)) {
        throw audioDomError('NotSupportedError', 'The render size hint is invalid');
      }
      quantum = size;
    }
    this._requestedQuantum = quantum;
  } else if (length === undefined || sampleRate === undefined) {
    // The dictionary form takes one argument and the legacy form takes three,
    // so two arguments are a type error.
    throw audioTypeError(
      "Failed to construct 'OfflineAudioContext': the provided value is not of type 'OfflineAudioContextOptions'",
    );
  } else {
    channels = toULong(options);
    frames = toULong(length);
    rate = Number(sampleRate);
    if (
      channels < 1 ||
      channels > MAX_CHANNELS ||
      frames < 1 ||
      !(rate >= MIN_SAMPLE_RATE && rate <= MAX_SAMPLE_RATE)
    ) {
      throw audioDomError('NotSupportedError', 'The context arguments are not supported');
    }
  }
  BaseAudioContext.call(
    this as unknown as BaseAudioContextInternal,
    channels === null ? 1 : channels,
  );
  this._sampleRate = rate;
  if (this._requestedQuantum !== undefined) {
    this._quantum = this._requestedQuantum;
  }
  this._channels = channels === null ? 1 : channels;
  this._length = frames as number;
  this._lengthWasNull = frames === null;
  this._reserved = 0;
  this._renderQueue = [];
  this._renderProcessing = false;
  this._activeRender = null;
  this._buffer = null;
  this._interfaceName = 'OfflineAudioContext';
}
OfflineAudioContext.prototype = Object.create(BaseAudioContext.prototype);
OfflineAudioContext.prototype.constructor = OfflineAudioContext;
Object.defineProperty(OfflineAudioContext.prototype, 'length', {
  get: function (this: OfflineContext) {
    if (this._lengthWasNull) {
      return null;
    }
    return this._length;
  },
  configurable: true,
});

OfflineAudioContext.prototype._destinationView = function (
  this: OfflineContext,
  start: number,
  count: number,
): Float32Array[] | null {
  var active = this._activeRender;
  if (active === null || active === undefined || active.buffer === null) {
    return null;
  }
  var offset = start - active.start;
  var channels: Float32Array[] = [];
  for (var channel = 0; channel < active.buffer.numberOfChannels; ++channel) {
    var data = active.buffer.getChannelData(channel);
    channels.push(data.subarray(offset, offset + count));
  }
  return channels;
};

OfflineAudioContext.prototype._rejectSuspends = function (this: OfflineContext) {
  var list = this._suspends;
  this._suspends = [];
  for (var index = 0; index < list.length; ++index) {
    if (!list[index]!.done) {
      list[index]!.done = true;
      list[index]!.reject(audioDomError('InvalidStateError', 'The suspend request was canceled'));
    }
  }
};

OfflineAudioContext.prototype.startRendering = function (
  this: OfflineContext,
  chunkSize?: unknown,
) {
  var context: OfflineContext = this;
  if (context._documentDetached || context._state === 'closed' || !audioRealmIsFullyActive()) {
    if (!context._documentDetached) {
      context._closeForDocumentUnload();
    }
    return Promise.reject(audioDomError('InvalidStateError', 'The context is closed'));
  }
  var quantum = context._quantum;
  var requested = null;
  if (arguments.length > 0 && chunkSize !== undefined) {
    var sizeValue = Number(chunkSize);
    if (!(sizeValue > 0) || !isFinite(sizeValue)) {
      return Promise.reject(audioDomError('NotSupportedError', 'The chunk size is not valid'));
    }
    requested = Math.ceil(sizeValue / quantum) * quantum;
  }
  var remaining = context._lengthWasNull ? Infinity : context._length! - context._reserved;
  if (!context._lengthWasNull && remaining <= 0) {
    return Promise.reject(audioDomError('InvalidStateError', 'All frames are committed'));
  }
  var size;
  if (context._lengthWasNull) {
    size = requested === null ? quantum : requested;
  } else {
    size = requested === null ? remaining : Math.min(requested, remaining);
  }
  if (!(size > 0)) {
    return Promise.reject(audioDomError('InvalidStateError', 'All frames are committed'));
  }
  var request: RenderRequest = {
    start: context._reserved,
    end: context._reserved + size,
    size: size,
    resolve: null,
    reject: null,
    settled: false,
    buffer: null,
  };
  context._reserved += size;
  var promise = new Promise<AudioBuffer>(function (resolve, reject) {
    request.resolve = resolve;
    request.reject = reject;
  });
  context._renderQueue.push(request);
  context._rendering = true;
  if (context._state !== 'running') {
    context._setState('running');
  }
  context._processRenderQueue();
  return promise;
};

OfflineAudioContext.prototype._processRenderQueue = function (this: OfflineContext) {
  var context: OfflineContext = this;
  if (context._renderProcessing) {
    return;
  }
  if (
    context._state !== 'running' ||
    context._documentDetached ||
    (context._state as string) === 'closed'
  ) {
    return;
  }
  if (context._renderQueue.length === 0) {
    return;
  }
  context._renderProcessing = true;
  void Promise.resolve().then(function () {
    context._drainRenderQueue();
  });
};

OfflineAudioContext.prototype._dueSuspend = function (this: OfflineContext): SuspendEntry | null {
  for (var index = 0; index < this._suspends.length; ++index) {
    var entry = this._suspends[index]!;
    if (!entry.done && entry.frame <= this._frame) {
      return entry;
    }
  }
  return null;
};

OfflineAudioContext.prototype._drainRenderQueue = function (this: OfflineContext): void {
  var context: OfflineContext = this;
  // Process the entire render queue synchronously, but yield once at the start
  // to allow the 'running' statechange handler to run before rendering completes.
  var yielded = context._drainRenderQueueYielded === true;
  if (!yielded) {
    context._drainRenderQueueYielded = true;
    void Promise.resolve().then(function () {
      context._drainRenderQueue();
    });
    return;
  }
  // After the initial yield, process the entire queue synchronously
  try {
    while (true) {
      if (context._documentDetached || (context._state as string) === 'closed') {
        return;
      }
      if (context._state !== 'running') {
        return;
      }
      if (context._renderQueue.length === 0) {
        context._renderProcessing = false;
        return;
      }
      var request = context._renderQueue[0]!;
      if (request.settled) {
        context._renderQueue.shift();
        continue;
      }
      if (request.buffer === null) {
        request.buffer = new (AudioBuffer as unknown as new (options: {
          numberOfChannels: number;
          length: number;
          sampleRate: number;
        }) => AudioBuffer)({
          numberOfChannels: context._channels,
          length: request.size,
          sampleRate: context._sampleRate,
        });
      }
      context._activeRender = request;
      // Process the entire request synchronously
      while (context._frame < request.end) {
        var due = context._dueSuspend();
        if (due !== null) {
          due.done = true;
          context._activeRender = null;
          context._setState('suspended');
          context._renderProcessing = false;
          due.resolve();
          return;
        }
        renderQuantum(context);
      }
      // Request completed
      context._activeRender = null;
      context._renderQueue.shift();
      request.settled = true;
      var buffer = request.buffer;
      request.resolve!(buffer);
      var finished =
        !context._lengthWasNull &&
        context._frame >= context._length! &&
        context._reserved >= context._length!;
      if (finished && (context._state as string) !== 'closed') {
        context._rendering = false;
        context._state = 'closed';
        context._rejectSuspends();
        // Fire 'closed' statechange in next microtask
        void Promise.resolve().then(function () {
          context.dispatchEvent(new Event('statechange'));
        });
        try {
          context.dispatchEvent(
            new (OfflineAudioCompletionEvent as unknown as {
              new (type: string, init: { renderedBuffer: unknown }): Event;
            })('complete', { renderedBuffer: buffer }),
          );
        } catch (error) {}
      }
    }
  } finally {
    if (context._state !== 'suspended') {
      context._renderProcessing = false;
    }
  }
  // Reset the yielded flag for next render
  context._drainRenderQueueYielded = false;
};

OfflineAudioContext.prototype._abortRenders = function (this: OfflineContext, name: string) {
  var queue = this._renderQueue || [];
  this._renderQueue = [];
  this._activeRender = null;
  this._renderProcessing = false;
  for (var index = 0; index < queue.length; ++index) {
    if (!queue[index]!.settled) {
      queue[index]!.settled = true;
      queue[index]!.reject!(audioDomError(name, 'The rendering was aborted'));
    }
  }
};

OfflineAudioContext.prototype.suspend = function (this: OfflineContext, when: unknown) {
  var context: OfflineContext = this;
  if (arguments.length < 1) {
    return Promise.reject(
      audioTypeError("Failed to execute 'suspend': 1 argument required, but only 0 present"),
    );
  }
  if (context._documentDetached || context._state === 'closed') {
    return Promise.reject(audioDomError('InvalidStateError', 'The context is closed'));
  }
  var time = toFiniteNumber(when, 'The provided time is not finite');
  if (time < 0) {
    return Promise.reject(audioRangeError('The provided time is negative'));
  }
  var frame = Math.ceil((time * context._sampleRate) / context._quantum) * context._quantum;
  if ((context._rendering || context._frame > 0) && frame < context._frame) {
    return Promise.reject(audioDomError('InvalidStateError', 'The suspend time is in the past'));
  }
  var resolveSuspend!: () => void;
  var rejectSuspend!: (reason?: unknown) => void;
  var promise = new Promise<void>(function (resolve, reject) {
    resolveSuspend = resolve;
    rejectSuspend = reject;
  });
  context._suspends.push({
    frame: frame,
    done: false,
    resolve: resolveSuspend,
    reject: rejectSuspend,
  });
  context._suspends.sort(function (a: SuspendEntry, b: SuspendEntry) {
    return a.frame - b.frame;
  });
  return promise;
};

OfflineAudioContext.prototype.resume = function (this: OfflineContext) {
  var context: OfflineContext = this;
  if (!context._rendering || context._state === 'closed' || context._documentDetached) {
    return Promise.reject(audioDomError('InvalidStateError', 'The context is not rendering'));
  }
  context._setState('running');
  context._processRenderQueue();
  return Promise.resolve();
};

OfflineAudioContext.prototype.close = function (this: OfflineContext) {
  var context: OfflineContext = this;
  if (context._state === 'closed') {
    return Promise.reject(audioDomError('InvalidStateError', 'The context is closed'));
  }
  context._rendering = false;
  context._state = 'closed';
  context._rejectSuspends();
  context._abortRenders('AbortError');
  return Promise.resolve();
};

Object.defineProperty(OfflineAudioContext.prototype, Symbol.toStringTag, {
  value: 'OfflineAudioContext',
  configurable: true,
});
