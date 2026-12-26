import { host as zipHost } from 'zip:host';
import { audioDomError, audioTypeError, f32 } from './base';
import {
  MEDIA_ELEMENT_RECORD_LIST,
  mediaElementEnsure,
  mediaElementIs,
  mediaElementPause,
  mediaElementPlay,
  mediaElementResolvePlay,
  mediaElementSchedulePlay,
  mediaElementStartLoad,
} from './media-element-a';
import type { MediaElementLike, MediaElementSourceState, MediaTrackLike } from './types';

export function mediaElementSetSrc(element: MediaElementLike, value: unknown) {
  var record = mediaElementEnsure(element);
  var text = value === null || value === undefined ? '' : String(value);
  record.src = text;
  record.srcObject = null;
  record.paused = true;
  record.playRequested = false;
  record.ended = false;
  try {
    if (typeof element.setAttribute === 'function') {
      element.setAttribute('src', text);
    }
  } catch (error) {}
  mediaElementStartLoad(element, record);
}

export function mediaElementSetSrcObject(element: MediaElementLike, value: unknown) {
  var record = mediaElementEnsure(element);
  record.srcObject = value === undefined ? null : value;
  if (record.srcObject !== null) {
    record.loadToken += 1;
    record.loading = false;
    record.loaded = true;
    record.networkState = 1;
    record.readyState = 4;
    record.data = null;
    record.channels = 2;
    record.sampleRate = 0;
    record.position = 0;
    record.ended = false;
    for (var index = 0; index < record.sources.length; ++index) {
      record.sources[index]!._outputChannels = 2;
    }
    if (!record.paused || record.autoplay) {
      record.paused = false;
      record.playRequested = true;
      mediaElementSchedulePlay(element, record);
    }
    mediaElementResolvePlay(record, true);
    // A stream with a live track loads its metadata on a task, after the
    // page has had a chance to set its event handler.
    var token = record.loadToken;
    setTimeout(function () {
      if (token !== record.loadToken || record.srcObject === null) {
        return;
      }
      var timeline = [
        'loadedmetadata',
        'durationchange',
        'loadeddata',
        'canplay',
        'canplaythrough',
      ];
      for (var index = 0; index < timeline.length; ++index) {
        try {
          element.dispatchEvent(new Event(timeline[index]!));
        } catch (error) {}
      }
    }, 0);
  } else {
    record.loaded = false;
    record.channels = 0;
    record.data = null;
  }
}

export function mediaElementSetSinkId(element: MediaElementLike, value: unknown) {
  var record = mediaElementEnsure(element);
  if (arguments.length < 2) {
    return Promise.reject(
      audioTypeError("Failed to execute 'setSinkId': 1 argument required, but only 0 present"),
    );
  }
  var next: unknown;
  try {
    if (typeof value === 'object' && value !== null) {
      if ((value as { type?: unknown }).type !== 'none') {
        throw audioTypeError(
          "Failed to execute 'setSinkId': The provided value is not a valid AudioSinkOptions type",
        );
      }
      next = value;
    } else {
      var text = String(value);
      if (text !== '' && text !== 'default' && text !== 'device-1' && text !== 'device-2') {
        return Promise.reject(
          audioDomError('NotFoundError', 'The audio output device was not found'),
        );
      }
      next = text;
    }
  } catch (error) {
    return Promise.reject(error);
  }
  return Promise.resolve().then(function () {
    record.sinkId = next;
    try {
      element.dispatchEvent(new Event('sinkchange'));
    } catch (error) {}
  });
}

export function mediaElementPlaybackPending() {
  for (var index = 0; index < MEDIA_ELEMENT_RECORD_LIST.length; ++index) {
    var record = MEDIA_ELEMENT_RECORD_LIST[index]!;
    if (record.loading && (record.playRequested || record.autoplay)) {
      return true;
    }
  }
  return false;
}

export function mediaElementProcess(
  node: MediaElementSourceState,
  outputs: Float32Array[][],
  start: number,
  count: number,
) {
  var out = outputs[0]!;
  if (!out) {
    return;
  }
  var element = node._mediaElement as MediaElementLike;
  var record = mediaElementEnsure(element);
  var gain = record.muted ? 0 : record.volume;
  if (!(gain > 0)) {
    gain = 0;
  }
  function silence() {
    for (var channel = 0; channel < out.length; ++channel) {
      out[channel]!.fill(0);
    }
  }
  if (record.paused || !record.loaded) {
    silence();
    return;
  }
  if (record.srcObject !== null) {
    var stream = record.srcObject as { getAudioTracks?: () => MediaTrackLike[] } | null;
    var tracks =
      stream && typeof stream.getAudioTracks === 'function' ? stream.getAudioTracks() : [];
    var track = tracks[0];
    if (
      !track ||
      track.readyState === 'ended' ||
      track.enabled === false ||
      track.muted === true ||
      !track._source
    ) {
      silence();
      return;
    }
    var destination = track._source;
    var destContext = destination._context;
    if (
      !destContext ||
      destContext._state !== 'running' ||
      destContext._closing ||
      !destination._ring
    ) {
      silence();
      return;
    }
    var written = destination._writtenUntil || 0;
    if (written <= 0) {
      silence();
      return;
    }
    var ring = destination._ring!;
    var ring2 = destination._ring2;
    var ringSize = destination._ringSize;
    var sameContext = node._context === destContext;
    for (var channel = 0; channel < out.length; ++channel) {
      var target = out[channel]!;
      var sourceRing = channel > 0 && ring2 ? ring2 : ring;
      for (var index = 0; index < count; ++index) {
        var destFrame;
        if (sameContext) {
          destFrame = start + index;
          if (destFrame >= written) {
            destFrame -= count;
          }
        } else {
          destFrame = written - count + index;
        }
        if (destFrame < 0 || destFrame < written - ringSize) {
          continue;
        }
        var slot = destFrame % ringSize;
        target[index] = f32(target[index]! + sourceRing[slot]! * gain);
      }
    }
    return;
  }
  var data = record.data;
  if (data === null || data.channels.length === 0) {
    silence();
    return;
  }
  var channels = data.channels;
  var length = channels[0]!.length;
  if (length === 0) {
    silence();
    return;
  }
  var step = data.sampleRate / node._context._sampleRate;
  var position = record.position;
  var endedNow = false;
  for (var channel = 0; channel < out.length; ++channel) {
    var source = channels[Math.min(channel, channels.length - 1)]!;
    var target = out[channel]!;
    for (var index = 0; index < count; ++index) {
      var p = position + index * step;
      if (p >= length) {
        if (record.loop) {
          p = p % length;
        } else {
          target[index] = 0;
          endedNow = true;
          continue;
        }
      }
      var lower = Math.floor(p);
      var upper = Math.min(lower + 1, length - 1);
      var fraction = p - lower;
      var sample = source[lower]! + (source[upper]! - source[lower]!) * fraction;
      target[index] = f32(target[index]! + sample * gain);
    }
  }
  if (record.loop) {
    record.position = (position + count * step) % length;
  } else {
    record.position = position + count * step;
    if (record.position >= length || endedNow) {
      record.position = length;
      record.paused = true;
      record.ended = true;
      if (!record.endedScheduled) {
        record.endedScheduled = true;
        setTimeout(function () {
          record.endedScheduled = false;
          if (record.ended) {
            try {
              element.dispatchEvent(new Event('ended'));
            } catch (error) {}
          }
        }, 0);
      }
    }
  }
}

export function mediaDefineAccessor(
  name: string,
  getter: (this: MediaElementLike) => unknown,
  setter: (this: MediaElementLike, value: unknown) => void,
) {
  function install(prototype: object) {
    var existing = Object.getOwnPropertyDescriptor(prototype, name);
    Object.defineProperty(prototype, name, {
      get: function (this: MediaElementLike) {
        if (mediaElementIs(this)) {
          return getter.call(this);
        }
        if (existing && existing.get) {
          return existing.get.call(this);
        }
        return undefined;
      },
      set: function (this: MediaElementLike, value: unknown) {
        if (mediaElementIs(this)) {
          setter.call(this, value);
          return;
        }
        if (existing && existing.set) {
          existing.set.call(this, value);
        }
      },
      enumerable: true,
      configurable: true,
    });
  }
  if (typeof globalThis.HTMLMediaElement === 'function' && globalThis.HTMLMediaElement.prototype) {
    install(globalThis.HTMLMediaElement.prototype);
  }
  if (typeof globalThis.Element === 'function' && globalThis.Element.prototype) {
    install(globalThis.Element.prototype);
  }
}

export function mediaDefineMethod(name: string, method: (...args: never[]) => unknown) {
  function install(prototype: object) {
    var existing = Object.getOwnPropertyDescriptor(prototype, name);
    Object.defineProperty(prototype, name, {
      value: function (this: MediaElementLike) {
        if (mediaElementIs(this)) {
          var args: unknown[] = [this];
          for (var index = 0; index < arguments.length; ++index) {
            args.push(arguments[index]);
          }
          return (method as unknown as (...args: unknown[]) => unknown).apply(this, args);
        }
        if (existing && typeof existing.value === 'function') {
          return existing.value.apply(this, arguments);
        }
        throw audioTypeError('Illegal invocation');
      },
      writable: true,
      configurable: true,
    });
  }
  if (typeof globalThis.HTMLMediaElement === 'function' && globalThis.HTMLMediaElement.prototype) {
    install(globalThis.HTMLMediaElement.prototype);
  }
  if (typeof globalThis.Element === 'function' && globalThis.Element.prototype) {
    install(globalThis.Element.prototype);
  }
}

if (typeof globalThis.HTMLMediaElement === 'function' && globalThis.HTMLMediaElement.prototype) {
  mediaDefineAccessor(
    'src',
    function () {
      var raw = mediaElementEnsure(this).src || '';
      if (raw === '') return '';
      // `src` returns an absolute URL resolved against the document base.
      var doc = (this as unknown as { ownerDocument?: Document }).ownerDocument;
      if (doc === null || doc === undefined) doc = globalThis.document;
      var base = '';
      try {
        if (doc && typeof doc.baseURI === 'string' && doc.baseURI !== '') base = doc.baseURI;
      } catch (error) {}
      if (base === '') {
        try {
          if (doc && typeof doc.URL === 'string' && doc.URL !== '') base = doc.URL;
        } catch (error) {}
      }
      if (base === '') {
        try {
          if (typeof globalThis.location.href === 'string') base = globalThis.location.href;
        } catch (error) {}
      }
      if (base === '') return raw;
      try {
        return new globalThis.URL(raw, base).href;
      } catch (error) {
        return raw;
      }
    },
    function (value) {
      mediaElementSetSrc(this, value);
    },
  );
  mediaDefineAccessor(
    'crossOrigin',
    function () {
      return mediaElementEnsure(this).crossOrigin;
    },
    function (value) {
      var record = mediaElementEnsure(this);
      record.crossOrigin = value === null || value === undefined ? null : String(value);
      if (record.src !== undefined && record.src !== '') {
        mediaElementStartLoad(this, record);
      }
    },
  );
  mediaDefineAccessor(
    'volume',
    function () {
      return mediaElementEnsure(this).volume;
    },
    function (value) {
      var number = Number(value);
      if (!isFinite(number)) {
        throw audioTypeError('The volume is not a finite number');
      }
      var record = mediaElementEnsure(this);
      record.volume = Math.min(1, Math.max(0, number));
    },
  );
  mediaDefineAccessor(
    'muted',
    function () {
      return mediaElementEnsure(this).muted;
    },
    function (value) {
      mediaElementEnsure(this).muted = Boolean(value);
    },
  );
  mediaDefineAccessor(
    'loop',
    function () {
      return mediaElementEnsure(this).loop;
    },
    function (value) {
      mediaElementEnsure(this).loop = Boolean(value);
    },
  );
  mediaDefineAccessor(
    'autoplay',
    function () {
      return mediaElementEnsure(this).autoplay;
    },
    function (value) {
      var record = mediaElementEnsure(this);
      record.autoplay = Boolean(value);
      if (
        record.autoplay &&
        record.src !== undefined &&
        record.src !== '' &&
        record.loaded &&
        record.paused
      ) {
        record.paused = false;
        record.playRequested = true;
        mediaElementSchedulePlay(this, record);
      }
    },
  );
  mediaDefineAccessor(
    'paused',
    function () {
      return mediaElementEnsure(this).paused;
    },
    function () {},
  );
  mediaDefineAccessor(
    'ended',
    function () {
      return mediaElementEnsure(this).ended;
    },
    function () {},
  );
  mediaDefineAccessor(
    'readyState',
    function () {
      return mediaElementEnsure(this).readyState;
    },
    function () {},
  );
  mediaDefineAccessor(
    'duration',
    function () {
      return mediaElementEnsure(this).duration;
    },
    function () {},
  );
  mediaDefineAccessor(
    'currentTime',
    function () {
      var record = mediaElementEnsure(this);
      return record.sampleRate > 0 ? record.position / record.sampleRate : record.currentTime;
    },
    function (value) {
      var record = mediaElementEnsure(this);
      var seconds = Number(value);
      if (!isFinite(seconds)) {
        return;
      }
      var time = Math.max(0, seconds);
      record.currentTime = time;
      if (record.sampleRate > 0) {
        record.position = time * record.sampleRate;
      }
      record.ended = false;
      var hook = (zipHost as unknown as { __zipUpdateMediaTracks?: unknown })
        .__zipUpdateMediaTracks;
      if (typeof hook === 'function') {
        try {
          (hook as (element: unknown, time: number) => void)(this, time);
        } catch (error) {}
      }
    },
  );
  mediaDefineAccessor(
    'sinkId',
    function () {
      return mediaElementEnsure(this).sinkId;
    },
    function () {},
  );
  mediaDefineAccessor(
    'srcObject',
    function () {
      return mediaElementEnsure(this).srcObject;
    },
    function (value) {
      mediaElementSetSrcObject(this, value);
    },
  );
  // A video element whose source is a live `MediaStream` reports the size of
  // the first video track's source (the captured canvas of the loopback media
  // model). Without a source the size is 0, as for an element with no metadata.
  function mediaVideoTrackSource(element: MediaElementLike): unknown {
    var record = mediaElementEnsure(element);
    var stream = record.srcObject as { getVideoTracks?: () => unknown[] } | null;
    if (!stream || typeof stream.getVideoTracks !== 'function') return null;
    var tracks = stream.getVideoTracks();
    var track = tracks && (tracks[0] as { _source?: unknown } | undefined);
    return track && track._source !== undefined ? track._source : null;
  }
  mediaDefineAccessor(
    'videoWidth',
    function () {
      var source = mediaVideoTrackSource(this) as { width?: unknown } | null;
      var width = source === null ? 0 : Number(source.width);
      return isFinite(width) && width > 0 ? width : 0;
    },
    function () {},
  );
  mediaDefineAccessor(
    'videoHeight',
    function () {
      var source = mediaVideoTrackSource(this) as { height?: unknown } | null;
      var height = source === null ? 0 : Number(source.height);
      return isFinite(height) && height > 0 ? height : 0;
    },
    function () {},
  );
  mediaDefineMethod('play', mediaElementPlay);
  mediaDefineMethod('pause', mediaElementPause);
  mediaDefineMethod('load', function (this: MediaElementLike) {
    var record = mediaElementEnsure(this);
    mediaElementStartLoad(this, record);
  });
  mediaDefineMethod('setSinkId', mediaElementSetSinkId);
}

try {
  (zipHost as unknown as { __zipMediaElementInstalled?: boolean }).__zipMediaElementInstalled =
    true;
} catch (error) {}
