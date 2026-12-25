import { __audioInternal, audioDomError, audioTypeError } from './base';
import { wakeAllAudioContexts } from './render';
import { windowState } from '../../../shared/window-state';
import type {
  AudioCtor,
  AudioPlaybackStatsState,
  BaseAudioContextInternal,
  MediaStreamState,
  MediaStreamTrackState,
} from './types';

export function AudioPlaybackStats(
  this: AudioPlaybackStatsState,
  context: BaseAudioContextInternal | null,
  token: unknown,
) {
  if (token !== __audioInternal) {
    throw audioTypeError('Illegal constructor');
  }
  this._context = context || null;
  this._totalDuration = 0;
  this._underrunDuration = 0;
  this._underrunEvents = 0;
  this._averageLatency = 0;
  this._minimumLatency = 0;
  this._maximumLatency = 0;
  this._startStamp = null;
  this._dirty = true;
}
AudioPlaybackStats.prototype._now = function (this: AudioPlaybackStatsState) {
  if (
    typeof performance !== 'undefined' &&
    performance !== null &&
    typeof performance.now === 'function'
  ) {
    return performance.now();
  }
  return Date.now();
};
AudioPlaybackStats.prototype._onContextRunning = function (this: AudioPlaybackStatsState) {
  this._startStamp = this._now();
  this._dirty = true;
  var self = this;
  void Promise.resolve().then(function () {
    self._dirty = true;
  });
};
AudioPlaybackStats.prototype._onContextStopped = function (this: AudioPlaybackStatsState) {
  if (this._startStamp !== null) {
    var elapsed = (this._now() - this._startStamp) / 1000;
    if (elapsed > 0) {
      this._totalDuration += elapsed;
    }
    this._startStamp = null;
  }
  this._dirty = true;
  var self = this;
  void Promise.resolve().then(function () {
    self._dirty = true;
  });
};
AudioPlaybackStats.prototype._sync = function (this: AudioPlaybackStatsState) {
  if (!this._dirty) {
    return;
  }
  this._dirty = false;
  var context = this._context;
  if (context && context._state === 'running' && !context._closing) {
    if (this._startStamp === null) {
      this._startStamp = this._now();
    }
    var now = this._now();
    var elapsed = (now - this._startStamp) / 1000;
    if (elapsed > 0) {
      this._totalDuration += elapsed;
      this._startStamp = now;
    }
  }
  var self = this;
  void Promise.resolve().then(function () {
    self._dirty = true;
  });
};
[
  'underrunDuration',
  'underrunEvents',
  'totalDuration',
  'averageLatency',
  'minimumLatency',
  'maximumLatency',
].forEach(function (name) {
  Object.defineProperty(AudioPlaybackStats.prototype, name, {
    get: function (this: AudioPlaybackStatsState) {
      this._sync();
      return this[('_' + name) as keyof AudioPlaybackStatsState];
    },
    enumerable: true,
    configurable: true,
  });
});
AudioPlaybackStats.prototype.resetLatency = function (this: AudioPlaybackStatsState) {
  this._sync();
  this._averageLatency = this._averageLatency;
  this._minimumLatency = this._averageLatency;
  this._maximumLatency = this._averageLatency;
};
AudioPlaybackStats.prototype.toJSON = function (this: AudioPlaybackStatsState) {
  return {
    underrunDuration: this.underrunDuration,
    underrunEvents: this.underrunEvents,
    totalDuration: this.totalDuration,
    averageLatency: this.averageLatency,
    minimumLatency: this.minimumLatency,
    maximumLatency: this.maximumLatency,
  };
};
Object.defineProperty(AudioPlaybackStats.prototype, Symbol.toStringTag, {
  value: 'AudioPlaybackStats',
  configurable: true,
});

// AudioWorklet, its global scope and ports live in worklet.js.

// A minimal `MediaStream` and `MediaStreamTrack`. An audio track remembers the
// MediaStreamAudioDestinationNode of the stream that made it, and a clone
// shares that source while keeping its own enabled and ended state.
export var NEXT_TRACK_ID = 0;
export function MediaStreamTrack(this: MediaStreamTrackState, kind: string, source: unknown) {
  NEXT_TRACK_ID += 1;
  this.id = 'zip-track-' + NEXT_TRACK_ID;
  this.kind = kind || 'audio';
  this._enabled = true;
  this._contentHint = '';
  this.muted = false;
  this.readyState = 'live';
  this._source = source || null;
}
Object.defineProperty(MediaStreamTrack.prototype, 'enabled', {
  get: function (this: MediaStreamTrackState) {
    return this._enabled;
  },
  set: function (this: MediaStreamTrackState, value: unknown) {
    this._enabled = Boolean(value);
    wakeAllAudioContexts();
  },
  enumerable: true,
  configurable: true,
});
MediaStreamTrack.prototype.stop = function (this: MediaStreamTrackState) {
  this.readyState = 'ended';
  wakeAllAudioContexts();
};
MediaStreamTrack.prototype.clone = function (this: MediaStreamTrackState) {
  var copy = new (MediaStreamTrack as unknown as AudioCtor<MediaStreamTrackState>)(
    this.kind,
    this._source,
  );
  copy._contentHint = this._contentHint;
  return copy;
};

// Content Hints: each track kind has its own set of allowed hints. Setting an
// unknown value, or a hint of the other kind, leaves the stored hint unchanged.
var CONTENT_HINTS: Record<string, string[]> = {
  audio: ['', 'speech', 'music'],
  video: ['', 'motion', 'detail', 'text'],
};
var contentHintGetter = function (this: MediaStreamTrackState) {
  requireTrack(this);
  return this._contentHint;
};
Object.defineProperty(contentHintGetter, 'name', {
  value: 'get contentHint',
  configurable: true,
});
var contentHintSetter = function (this: MediaStreamTrackState, value: unknown) {
  requireTrack(this);
  var text = String(value);
  var allowed = CONTENT_HINTS[this.kind];
  if (allowed !== undefined && allowed.indexOf(text) !== -1) {
    this._contentHint = text;
  }
};
Object.defineProperty(contentHintSetter, 'name', {
  value: 'set contentHint',
  configurable: true,
});
Object.defineProperty(MediaStreamTrack.prototype, 'contentHint', {
  get: contentHintGetter,
  set: contentHintSetter,
  enumerable: true,
  configurable: true,
});

// Identity for WebRTC 1.0 adds `isolated` and `onisolationchange` to
// `MediaStreamTrack`. Zip has no isolated tracks, so `isolated` is false.
var ISOLATION_HANDLERS = new WeakMap<object, unknown>();
var ISOLATION_LISTENERS = new WeakMap<object, EventListener>();
function requireTrack(receiver: object): void {
  if (!(receiver instanceof MediaStreamTrack)) {
    throw new TypeError("Failed to execute 'MediaStreamTrack': Illegal invocation");
  }
}
var isolatedGetter = function (this: object) {
  requireTrack(this);
  return false;
};
Object.defineProperty(isolatedGetter, 'name', { value: 'get isolated', configurable: true });
Object.defineProperty(MediaStreamTrack.prototype, 'isolated', {
  get: isolatedGetter,
  enumerable: true,
  configurable: true,
});
var onIsolationGetter = function (this: object) {
  requireTrack(this);
  return ISOLATION_HANDLERS.get(this) ?? null;
};
Object.defineProperty(onIsolationGetter, 'name', {
  value: 'get onisolationchange',
  configurable: true,
});
var onIsolationSetter = function (this: object, value: unknown) {
  requireTrack(this);
  var previous = ISOLATION_LISTENERS.get(this);
  if (previous !== undefined) {
    (this as unknown as EventTarget).removeEventListener('isolationchange', previous);
  }
  if (typeof value === 'function') {
    var listener = value as EventListener;
    ISOLATION_HANDLERS.set(this, value);
    ISOLATION_LISTENERS.set(this, listener);
    (this as unknown as EventTarget).addEventListener('isolationchange', listener);
  } else {
    ISOLATION_HANDLERS.delete(this);
    ISOLATION_LISTENERS.delete(this);
  }
};
Object.defineProperty(onIsolationSetter, 'name', {
  value: 'set onisolationchange',
  configurable: true,
});
Object.defineProperty(MediaStreamTrack.prototype, 'onisolationchange', {
  get: onIsolationGetter,
  set: onIsolationSetter,
  enumerable: true,
  configurable: true,
});
Object.defineProperty(MediaStreamTrack.prototype, Symbol.toStringTag, {
  value: 'MediaStreamTrack',
  configurable: true,
});

export function MediaStream(this: MediaStreamState, tracks?: ArrayLike<unknown>) {
  this._tracks = [];
  this.id = 'zip-stream';
  if (tracks !== undefined && tracks !== null && typeof tracks.length === 'number') {
    for (var index = 0; index < tracks.length; ++index) {
      this._tracks.push(tracks[index] as { kind?: string });
    }
  }
}
MediaStream.prototype.getTracks = function (this: MediaStreamState) {
  return this._tracks.slice();
};
MediaStream.prototype.getAudioTracks = function (this: MediaStreamState) {
  return this._tracks.filter(function (track) {
    return track && track.kind === 'audio';
  });
};
MediaStream.prototype.getVideoTracks = function (this: MediaStreamState) {
  return this._tracks.filter(function (track) {
    return track && track.kind === 'video';
  });
};
MediaStream.prototype.addTrack = function (this: MediaStreamState, track: { kind?: string }) {
  this._tracks.push(track);
  wakeAllAudioContexts();
};
MediaStream.prototype.removeTrack = function (this: MediaStreamState, track: unknown) {
  this._tracks = this._tracks.filter(function (item) {
    return item !== track;
  });
  wakeAllAudioContexts();
};
Object.defineProperty(MediaStream.prototype, Symbol.toStringTag, {
  value: 'MediaStream',
  configurable: true,
});

// A small MediaDevices surface for the audio output tests: a default output,
// two named outputs, and a microphone capture that resolves to a live track.
export function installMediaDevices() {
  if (typeof globalThis.navigator === 'undefined' || globalThis.navigator === null) {
    try {
      (globalThis as unknown as { navigator: unknown }).navigator = {
        userAgent: 'Zip/0.1',
        platform: '',
        language: 'en',
        languages: ['en'],
      };
    } catch (error) {
      return;
    }
  }
  if (globalThis.navigator.mediaDevices !== undefined) {
    return;
  }
  var devices = {
    getUserMedia: function (constraints: unknown) {
      void constraints;
      var stream = new (MediaStream as unknown as AudioCtor<MediaStreamState>)();
      stream.addTrack(
        new (MediaStreamTrack as unknown as AudioCtor<{ kind?: string }>)('audio', null),
      );
      return Promise.resolve(stream);
    },
    enumerateDevices: function () {
      return Promise.resolve([
        {
          deviceId: 'default',
          kind: 'audioinput',
          label: 'Default microphone',
          groupId: 'default',
        },
        { deviceId: '', kind: 'audiooutput', label: 'Default output', groupId: 'default' },
        { deviceId: 'device-1', kind: 'audiooutput', label: 'Speaker 1', groupId: 'group-1' },
        { deviceId: 'device-2', kind: 'audiooutput', label: 'Speaker 2', groupId: 'group-2' },
      ]);
    },
    selectAudioOutput: function () {
      return Promise.resolve({
        deviceId: 'device-1',
        kind: 'audiooutput',
        label: 'Speaker 1',
        groupId: 'group-1',
      });
    },
    // The host owns the captured surface and its mouse coordinates. Without a
    // host capture the promise rejects with NotSupportedError; the WPT
    // harness supplies a headless capture only for its driven manual page.
    getDisplayMedia: function (options?: unknown) {
      try {
        var init =
          options === undefined || options === null ? {} : (options as Record<string, unknown>);
        if (typeof init !== 'object') {
          throw audioTypeError(
            "Failed to execute 'getDisplayMedia' on 'MediaDevices': The provided value is not of type 'DisplayMediaStreamOptions'.",
          );
        }
        var controller = init['controller'];
        if (controller !== undefined) {
          var Controller = (globalThis as unknown as { CaptureController?: new () => object })
            .CaptureController;
          if (typeof Controller !== 'function' || !(controller instanceof Controller)) {
            throw audioTypeError(
              "Failed to execute 'getDisplayMedia' on 'MediaDevices': The provided value is not of type 'CaptureController'.",
            );
          }
        }
        var state = windowState(globalThis);
        if (state['frameActive'] === false || state['userActivationActive'] !== true) {
          return Promise.reject(
            audioDomError('NotAllowedError', 'The display capture needs a user gesture'),
          );
        }
        state['userActivationActive'] = false;
        var start = state['displayCaptureStart'];
        if (typeof start !== 'function') {
          return Promise.reject(
            audioDomError('NotSupportedError', 'The display capture is not supported'),
          );
        }
        return Promise.resolve((start as (controller: unknown) => unknown)(controller));
      } catch (error) {
        return Promise.reject(error);
      }
    },
  };
  Object.defineProperty(globalThis.navigator, 'mediaDevices', {
    value: devices,
    configurable: true,
  });
}
installMediaDevices();
