import {
  MAX_SAMPLE_RATE,
  MIN_SAMPLE_RATE,
  __audioInternal,
  audioDomError,
  audioTypeError,
  dictMember,
  isObject,
  toULong,
} from './base';
import { BaseAudioContext } from './base-context';
import { createAudioSinkInfo } from './events';
import { mediaElementPlaybackPending } from './media-element-b';
import {
  MediaElementAudioSourceNode,
  MediaStreamAudioDestinationNode,
  MediaStreamAudioSourceNode,
  MediaStreamTrackAudioSourceNode,
} from './media-nodes';
import {
  audioRealmIsFullyActive,
  audioRealmPlaybackBlocked,
  noteAudioVisibilityContext,
  renderQuantum,
  wakeAllAudioContexts,
} from './render';
import { AudioPlaybackStats } from './streams';
import type {
  AudioContextInternal,
  AudioCtor,
  AudioPendingReject,
  AudioPlaybackStatsState,
  AudioSinkDeferred,
  BaseAudioContextInternal,
} from './types';

export function AudioContext(this: AudioContextInternal, options?: unknown) {
  var realmGlobal =
    (new.target && (new.target as unknown as { __zipRealmGlobal?: unknown }).__zipRealmGlobal) ||
    globalThis;
  if (!audioRealmIsFullyActive(realmGlobal)) {
    throw audioDomError('InvalidStateError', 'The document is not fully active');
  }
  if (options !== undefined && options !== null && !isObject(options)) {
    throw audioTypeError(
      "Failed to construct 'AudioContext': the provided value is not of type 'AudioContextOptions'",
    );
  }
  (BaseAudioContext as unknown as (this: BaseAudioContextInternal) => void).call(this);
  this._interfaceName = 'AudioContext';
  var latency = dictMember(options, 'latencyHint');
  if (latency !== undefined) {
    if (typeof latency === 'string') {
      if (latency !== 'interactive' && latency !== 'balanced' && latency !== 'playback') {
        throw audioTypeError("The provided value '" + latency + "' is not a valid latency hint");
      }
    } else {
      var hint = Number(latency);
      if (!isFinite(hint) || hint < 0) {
        throw audioTypeError('The provided latency hint is not valid');
      }
    }
  }
  var rate = dictMember(options, 'sampleRate');
  if (rate !== undefined) {
    var value = Number(rate);
    if (!(value >= MIN_SAMPLE_RATE && value <= MAX_SAMPLE_RATE)) {
      throw audioDomError('NotSupportedError', 'The sample rate is not supported');
    }
    this._sampleRate = value;
  }
  var renderHint = dictMember(options, 'renderSizeHint');
  if (
    renderHint !== undefined &&
    renderHint !== null &&
    renderHint !== 'default' &&
    renderHint !== 'hardware'
  ) {
    var renderSize = toULong(renderHint);
    if (renderSize < 1 || renderSize > Math.floor(6 * this._sampleRate)) {
      throw audioDomError('NotSupportedError', 'The render size hint is invalid');
    }
    this._quantum = renderSize;
  }
  var sinkOption = dictMember(options, 'sinkId');
  var initialSink: unknown = '';
  var sinkRejected = false;
  if (sinkOption !== undefined) {
    if (typeof sinkOption === 'object' && sinkOption !== null) {
      if ((sinkOption as { type?: unknown }).type !== 'none') {
        throw audioTypeError(
          "Failed to construct 'AudioContext': The provided value is not a valid AudioSinkOptions type",
        );
      }
      initialSink = createAudioSinkInfo('none');
    } else {
      var sinkText = String(sinkOption);
      if (
        sinkText === '' ||
        sinkText === 'default' ||
        sinkText === 'device-1' ||
        sinkText === 'device-2'
      ) {
        initialSink = sinkText;
      } else {
        sinkRejected = true;
      }
    }
  }
  this._sinkId = initialSink;
  this._pendingSinks = [];
  noteAudioVisibilityContext(this);
  this._playbackStats = new (AudioPlaybackStats as unknown as AudioCtor<AudioPlaybackStatsState>)(
    this,
    __audioInternal,
  );
  this._stateQueue = [];
  this._stateBusy = false;
  this._closing = false;
  this._pumpTimer = null;
  this._pumping = false;
  var context = this;
  setTimeout(function () {
    if (context._state === 'suspended' && !context._closing && context._stateQueue.length === 0) {
      if (audioRealmPlaybackBlocked()) {
        context._enterInterrupted();
      } else {
        context._requestState('running').catch(function () {});
      }
    }
  }, 0);
  if (sinkRejected) {
    void Promise.resolve().then(function () {
      context.dispatchEvent(new Event('error'));
    });
  }
}
AudioContext.prototype = Object.create(BaseAudioContext.prototype);
AudioContext.prototype.constructor = AudioContext;

Object.defineProperty(AudioContext.prototype, 'baseLatency', {
  get: function (this: AudioContextInternal) {
    return this._quantum / this._sampleRate;
  },
  configurable: true,
});
Object.defineProperty(AudioContext.prototype, 'outputLatency', {
  get: function () {
    return 0;
  },
  configurable: true,
});
Object.defineProperty(AudioContext.prototype, 'sinkId', {
  get: function (this: AudioContextInternal) {
    return this._sinkId;
  },
  configurable: true,
});
Object.defineProperty(AudioContext.prototype, 'playbackStats', {
  get: function (this: AudioContextInternal) {
    return this._playbackStats;
  },
  configurable: true,
});

AudioContext.prototype._destinationView = function (this: AudioContextInternal) {
  return null;
};

// The realtime context changes state in request order. Each transition runs
// from a timer, resolves its promise and then dispatches `statechange`, so a
// script that awaits `resume()` or `suspend()` sees the state of that step.
AudioContext.prototype._requestState = function (
  this: AudioContextInternal,
  target: string,
): Promise<void> {
  var context = this;
  return new Promise(function (resolve, reject) {
    context._stateQueue.push({ target: target, resolve: resolve, reject: reject });
    context._pumpStateQueue();
  });
};

AudioContext.prototype._pumpStateQueue = function (this: AudioContextInternal) {
  var context = this;
  if (context._stateBusy) {
    return;
  }
  context._stateBusy = true;
  function next() {
    if (context._stateQueue.length === 0) {
      context._stateBusy = false;
      return;
    }
    var item = context._stateQueue.shift()!;
    if (context._state === 'closed' || (context._closing && item.target !== 'closed')) {
      item.reject(audioDomError('InvalidStateError', 'The context is closed'));
    } else if (context._state === item.target) {
      item.resolve();
    } else {
      context._state = item.target;
      if (item.target === 'running') {
        if (
          context._playbackStats &&
          typeof context._playbackStats._onContextRunning === 'function'
        ) {
          context._playbackStats._onContextRunning();
        }
        context._startRealtimePump();
      } else {
        if (
          context._playbackStats &&
          typeof context._playbackStats._onContextStopped === 'function'
        ) {
          context._playbackStats._onContextStopped();
        }
        context._stopRealtimePump();
      }
      item.resolve();
      wakeAllAudioContexts();
      void Promise.resolve().then(function () {
        context.dispatchEvent(new Event('statechange'));
      });
    }
    setTimeout(next, 0);
  }
  setTimeout(next, 0);
};

// Renders one quantum per task while the context is running, so worklet
// processors, sources and events advance on the context's virtual clock.
AudioContext.prototype._startRealtimePump = function (this: AudioContextInternal) {
  var context = this;
  if (context._pumping || context._pumpTimer !== null) {
    return;
  }
  context._pumping = true;
  function burst() {
    var rendered = 0;
    function quantum() {
      if (context._state !== 'running' || context._closing) {
        context._pumping = false;
        return;
      }
      if (typeof mediaElementPlaybackPending === 'function' && mediaElementPlaybackPending()) {
        context._pumping = false;
        if (context._pumpTimer === null) {
          context._pumpTimer = setTimeout(function () {
            context._pumpTimer = null;
            if (context._state === 'running' && !context._closing) {
              context._startRealtimePump();
            }
          }, 0);
        }
        return;
      }
      renderQuantum(context as unknown as BaseAudioContextInternal);
      rendered += 1;
      if (rendered < 512 && context._state === 'running' && !context._closing) {
        void Promise.resolve().then(quantum);
        return;
      }
      context._pumping = false;
    }
    void Promise.resolve().then(quantum);
  }
  context._pumpTimer = setTimeout(function () {
    context._pumpTimer = null;
    burst();
  }, 0);
};
AudioContext.prototype._stopRealtimePump = function (this: AudioContextInternal) {
  if (this._pumpTimer !== null) {
    clearTimeout(this._pumpTimer);
    this._pumpTimer = null;
  }
  this._pumping = false;
};
AudioContext.prototype._wakeRealtimePump = function (this: AudioContextInternal) {
  if (this._state === 'running' && !this._closing) {
    this._startRealtimePump();
  }
  wakeAllAudioContexts();
};
AudioContext.prototype._advanceRealtimeForRead = function (this: AudioContextInternal) {
  if (this._state === 'running' && !this._closing && !this._pumping && !this._inRender) {
    renderQuantum(this as unknown as BaseAudioContextInternal);
  }
};

AudioContext.prototype.resume = function (this: AudioContextInternal) {
  if (this._state === 'closed' || this._closing) {
    return Promise.reject(audioDomError('InvalidStateError', 'The context is closed'));
  }
  if (audioRealmPlaybackBlocked()) {
    if (this._state === 'suspended' || this._state === 'running') {
      this._enterInterrupted();
    }
    return Promise.reject(
      audioDomError(
        'InvalidStateError',
        'The AudioContext is not allowed to play while its frame is hidden',
      ),
    );
  }
  return this._requestState('running');
};

AudioContext.prototype.suspend = function (this: AudioContextInternal) {
  if (this._state === 'closed' || this._closing) {
    return Promise.reject(audioDomError('InvalidStateError', 'The context is closed'));
  }
  return this._requestState('suspended');
};

AudioContext.prototype.close = function (this: AudioContextInternal) {
  if (this._state === 'closed' || this._closing) {
    return Promise.reject(audioDomError('InvalidStateError', 'The context is closed'));
  }
  this._closing = true;
  var pendingSinks = this._pendingSinks || [];
  this._pendingSinks = [];
  for (var index = 0; index < pendingSinks.length; ++index) {
    if (!pendingSinks[index]!.settled) {
      pendingSinks[index]!.settled = true;
      pendingSinks[index]!.reject(audioDomError('InvalidStateError', 'The context is closed'));
    }
  }
  return this._requestState('closed');
};

AudioContext.prototype.getOutputTimestamp = function (this: AudioContextInternal) {
  return { contextTime: this._renderTime, performanceTime: Date.now() };
};

AudioContext.prototype.setSinkId = function (this: AudioContextInternal, sinkId: unknown) {
  var context = this;
  if (arguments.length < 1) {
    return Promise.reject(
      audioTypeError("Failed to execute 'setSinkId': 1 argument required, but only 0 present"),
    );
  }
  if (
    context._documentDetached ||
    context._state === 'closed' ||
    context._closing ||
    !audioRealmIsFullyActive()
  ) {
    if (!context._documentDetached) {
      context._closeForDocumentUnload();
    }
    return Promise.reject(audioDomError('InvalidStateError', 'The context is closed'));
  }
  var nextSink: unknown;
  try {
    if (typeof sinkId === 'object' && sinkId !== null) {
      if ((sinkId as { type?: unknown }).type !== 'none') {
        throw audioTypeError(
          "Failed to execute 'setSinkId': The provided value is not a valid AudioSinkOptions type",
        );
      }
      nextSink = createAudioSinkInfo('none');
    } else {
      var text = String(sinkId);
      if (text === '' || text === 'default' || text === 'device-1' || text === 'device-2') {
        nextSink = text;
      } else {
        throw audioDomError('NotFoundError', 'The audio output device was not found');
      }
    }
  } catch (error) {
    return Promise.reject(error);
  }
  var same = false;
  if (typeof nextSink === 'object' && nextSink !== null) {
    same =
      typeof context._sinkId === 'object' &&
      context._sinkId !== null &&
      (context._sinkId as { type?: unknown }).type === (nextSink as { type?: unknown }).type;
  } else {
    same = typeof context._sinkId === 'string' && context._sinkId === nextSink;
  }
  if (same) {
    return Promise.resolve();
  }
  var deferred: AudioSinkDeferred = { resolve: null, reject: null, settled: false };
  var promise = new Promise<void>(function (resolve, reject) {
    deferred.resolve = resolve;
    deferred.reject = reject;
  });
  var wasRunning = context._state === 'running';
  if (wasRunning) {
    void Promise.resolve().then(function () {
      if (context._state === 'running') {
        context._setState('suspended');
        if (typeof context._stopRealtimePump === 'function') {
          context._stopRealtimePump();
        }
      }
    });
  }
  context._pendingSinks.push(deferred as unknown as AudioPendingReject);
  var complete = function () {
    if (deferred.settled) {
      return;
    }
    deferred.settled = true;
    context._sinkId = nextSink;
    context._pendingSinks = context._pendingSinks!.filter(function (item) {
      return item !== (deferred as unknown as AudioPendingReject);
    });
    deferred.resolve!();
    void Promise.resolve().then(function () {
      if (context._state === 'closed' || context._documentDetached) {
        return;
      }
      context.dispatchEvent(new Event('sinkchange'));
      if (wasRunning && context._state !== 'closed') {
        context._setState('running');
        if (typeof context._startRealtimePump === 'function' && !context._closing) {
          context._startRealtimePump();
        }
      }
    });
  };
  void Promise.resolve().then(complete);
  return promise;
};

AudioContext.prototype.createMediaElementSource = function (
  this: AudioContextInternal,
  element: unknown,
) {
  return new (MediaElementAudioSourceNode as unknown as AudioCtor<unknown>)(this, {
    mediaElement: element,
  });
};
AudioContext.prototype.createMediaStreamSource = function (
  this: AudioContextInternal,
  stream: unknown,
) {
  return new (MediaStreamAudioSourceNode as unknown as AudioCtor<unknown>)(this, {
    mediaStream: stream,
  });
};
AudioContext.prototype.createMediaStreamDestination = function (this: AudioContextInternal) {
  return new (MediaStreamAudioDestinationNode as unknown as AudioCtor<unknown>)(this);
};
AudioContext.prototype.createMediaStreamTrackSource = function (
  this: AudioContextInternal,
  track: unknown,
) {
  return new (MediaStreamTrackAudioSourceNode as unknown as AudioCtor<unknown>)(this, {
    mediaStreamTrack: track,
  });
};

Object.defineProperty(AudioContext.prototype, Symbol.toStringTag, {
  value: 'AudioContext',
  configurable: true,
});
