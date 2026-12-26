import { host as zipHost } from 'zip:host';
(function () {
  'use strict';

  if ((zipHost.__zipMediaLoaded as unknown) === true) {
    return;
  }
  (zipHost as unknown as { __zipMediaLoaded: boolean }).__zipMediaLoaded = true;

  interface MediaElementLike {
    nodeType?: number;
    localName?: string;
    ownerDocument?: Document | null;
    _readyState?: number;
  }

  var STATE = new WeakMap();
  var DURATION = new WeakMap();
  var PLAYBACK = new WeakMap();

  interface PlaybackState {
    time: number;
    paused: boolean;
    ended: boolean;
    token: number;
  }

  function playbackOf(media: object): PlaybackState {
    var existing = PLAYBACK.get(media) as PlaybackState | undefined;
    if (existing !== undefined) {
      return existing;
    }
    var created: PlaybackState = { time: 0, paused: true, ended: false, token: 0 };
    PLAYBACK.set(media, created);
    return created;
  }

  function notifyTracks(media: object, time: number): void {
    var hook = (zipHost as unknown as { __zipUpdateMediaTracks?: unknown }).__zipUpdateMediaTracks;
    if (typeof hook === 'function') {
      try {
        (hook as (media: object, time: number) => void)(media, time);
      } catch (error) {}
    }
  }

  function firePlayback(media: object, type: string): void {
    if (
      media !== null &&
      media !== undefined &&
      typeof (media as Dispatchable).dispatchEvent === 'function'
    ) {
      try {
        (media as { dispatchEvent(event: Event): boolean }).dispatchEvent(new Event(type));
      } catch (error) {}
    }
  }

  function defineOnMedia(name: string, descriptor: PropertyDescriptor) {
    var targets = [];
    if (
      typeof globalThis.HTMLMediaElement === 'function' &&
      globalThis.HTMLMediaElement.prototype !== null &&
      globalThis.HTMLMediaElement.prototype !== undefined
    ) {
      targets.push(globalThis.HTMLMediaElement.prototype);
    }
    if (
      typeof globalThis.Element === 'function' &&
      globalThis.Element.prototype !== null &&
      globalThis.Element.prototype !== undefined
    ) {
      targets.push(globalThis.Element.prototype);
    }
    for (var index = 0; index < targets.length; index++) {
      var target = targets[index];
      if (
        typeof Object.getOwnPropertyDescriptor === 'function' &&
        Object.getOwnPropertyDescriptor(target, name) !== undefined
      ) {
        continue;
      }
      Object.defineProperty(target, name, descriptor);
    }
  }
  defineOnMedia('duration', {
    get: function (this: MediaElementLike) {
      var value = DURATION.get(this);
      return typeof value === 'number' ? value : NaN;
    },
    configurable: true,
    enumerable: true,
  });
  defineOnMedia('src', {
    get: function (this: MediaElementLike & { getAttribute?: (name: string) => string | null }) {
      var raw = typeof this.getAttribute === 'function' ? this.getAttribute('src') : null;
      if (raw === null || raw === undefined) return '';
      var text = String(raw);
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
      if (base === '') return text;
      try {
        return new globalThis.URL(text, base).href;
      } catch (error) {
        return text;
      }
    },
    set: function (
      this: MediaElementLike & { setAttribute(name: string, value: string): void },
      value: unknown,
    ) {
      if (this === null || typeof this !== 'object' || typeof this.setAttribute !== 'function') {
        return;
      }
      if (this.localName !== 'audio' && this.localName !== 'video') {
        return;
      }
      this.setAttribute('src', String(value));
      if (typeof zipHost.__zipStartMediaLoad === 'function') {
        (
          zipHost.__zipStartMediaLoad as (
            media: MediaElementLike & { setAttribute(name: string, value: string): void },
          ) => void
        )(this);
      }
    },
    configurable: true,
    enumerable: true,
  });

  defineOnMedia('currentTime', {
    get: function (this: MediaElementLike) {
      var media = this as unknown as object;
      return playbackOf(media).time;
    },
    set: function (this: MediaElementLike, value: unknown) {
      if (this === null || typeof this !== 'object') {
        return;
      }
      var media = this as unknown as object;
      var state = playbackOf(media);
      var number = Number(value);
      if (!isFinite(number)) {
        return;
      }
      state.time = Math.max(0, number);
      state.ended = false;
      notifyTracks(media, state.time);
      firePlayback(media, 'timeupdate');
      firePlayback(media, 'seeked');
    },
    configurable: true,
    enumerable: true,
  });
  defineOnMedia('paused', {
    get: function (this: MediaElementLike) {
      return playbackOf(this as unknown as object).paused;
    },
    configurable: true,
    enumerable: true,
  });
  defineOnMedia('ended', {
    get: function (this: MediaElementLike) {
      return playbackOf(this as unknown as object).ended;
    },
    configurable: true,
    enumerable: true,
  });
  defineOnMedia('readyState', {
    get: function (this: MediaElementLike) {
      return typeof this._readyState === 'number' ? this._readyState : 0;
    },
    configurable: true,
    enumerable: true,
  });
  defineOnMedia('play', {
    value: function (this: MediaElementLike) {
      if (this === null || typeof this !== 'object') {
        return Promise.resolve();
      }
      var media = this as unknown as object;
      var state = playbackOf(media);
      if (!state.paused) {
        return Promise.resolve();
      }
      state.paused = false;
      state.ended = false;
      var token = ++state.token;
      setTimeout(function () {
        firePlayback(media, 'play');
        firePlayback(media, 'playing');
      }, 0);
      function tick(): void {
        if (state.token !== token || state.paused) {
          return;
        }
        var duration = DURATION.get(media);
        var next = state.time + 0.25;
        var atEnd = false;
        if (
          typeof duration === 'number' &&
          isFinite(duration) &&
          duration > 0 &&
          next >= duration
        ) {
          next = duration;
          atEnd = true;
        }
        state.time = next;
        notifyTracks(media, next);
        firePlayback(media, 'timeupdate');
        if (atEnd) {
          state.paused = true;
          state.ended = true;
          firePlayback(media, 'ended');
          return;
        }
        if (!state.paused && state.token === token) {
          setTimeout(tick, 0);
        }
      }
      setTimeout(tick, 0);
      return Promise.resolve();
    },
    writable: true,
    configurable: true,
    enumerable: true,
  });
  defineOnMedia('pause', {
    value: function (this: MediaElementLike) {
      if (this === null || typeof this !== 'object') {
        return;
      }
      var media = this as unknown as object;
      var state = playbackOf(media);
      if (state.paused) {
        return;
      }
      state.paused = true;
      state.token += 1;
      firePlayback(media, 'pause');
    },
    writable: true,
    configurable: true,
    enumerable: true,
  });

  interface Dispatchable {
    dispatchEvent?: (event: Event) => boolean;
  }
  interface MediaChild extends MediaElementLike {
    nodeType?: number;
    localName?: string;
    getAttribute?: (name: string) => string | null;
  }
  interface MediaChildList {
    length: number;
    item?: (index: number) => unknown;
    [index: number]: unknown;
  }
  interface MediaSourceNode extends MediaElementLike {
    getAttribute?: (name: string) => string | null;
    childNodes?: MediaChildList | null;
    children?: MediaChildList | null;
  }

  function fire(target: unknown, type: string) {
    if (
      target === null ||
      target === undefined ||
      typeof (target as Dispatchable).dispatchEvent !== 'function'
    ) {
      return;
    }
    try {
      (target as { dispatchEvent(event: Event): boolean }).dispatchEvent(new Event(type));
    } catch (error) {}
  }

  function sourceFor(media: MediaSourceNode): { url: string; node: MediaChild } | null {
    var src = typeof media.getAttribute === 'function' ? media.getAttribute('src') : null;
    if (src !== null && src !== undefined && String(src).trim() !== '') {
      return { url: String(src).trim(), node: media as MediaChild };
    }
    var children = media.childNodes;
    if (children === undefined || children === null) {
      children = media.children;
    }
    if (children !== undefined && children !== null) {
      for (var index = 0; index < children.length; index++) {
        var child = (
          typeof children.item === 'function' ? children.item(index) : children[index]
        ) as MediaChild | null | undefined;
        if (
          child === null ||
          child === undefined ||
          child.nodeType !== 1 ||
          child.localName !== 'source'
        ) {
          continue;
        }
        var childSrc = typeof child.getAttribute === 'function' ? child.getAttribute('src') : null;
        if (childSrc !== null && childSrc !== undefined && String(childSrc).trim() !== '') {
          return { url: String(childSrc).trim(), node: child };
        }
      }
    }
    return null;
  }

  function u32(bytes: Uint8Array, offset: number): number {
    return (
      (bytes[offset]! |
        (bytes[offset + 1]! << 8) |
        (bytes[offset + 2]! << 16) |
        (bytes[offset + 3]! << 24)) >>>
      0
    );
  }

  function parseDuration(bytes: Uint8Array): number {
    if (
      bytes.length >= 44 &&
      bytes[0] === 0x52 &&
      bytes[1] === 0x49 &&
      bytes[2] === 0x46 &&
      bytes[3] === 0x46 &&
      bytes[8] === 0x57 &&
      bytes[9] === 0x41 &&
      bytes[10] === 0x56 &&
      bytes[11] === 0x45
    ) {
      var offset = 12;
      var byteRate = 0;
      while (offset + 8 <= bytes.length) {
        var id = String.fromCharCode(
          bytes[offset]!,
          bytes[offset + 1]!,
          bytes[offset + 2]!,
          bytes[offset + 3]!,
        );
        var size = u32(bytes, offset + 4);
        if (id === 'fmt ' && size >= 12 && offset + 16 <= bytes.length) {
          byteRate = u32(bytes, offset + 8 + 8);
        } else if (id === 'data' && byteRate > 0) {
          return size / byteRate;
        }
        offset += 8 + size + (size & 1);
      }
    }
    // WebM: find the Segment Info element and read TimecodeScale and
    // Duration from it.
    for (var index = 0; index + 4 < bytes.length; index++) {
      if (
        bytes[index] === 0x15 &&
        bytes[index + 1] === 0x49 &&
        bytes[index + 2] === 0xa9 &&
        bytes[index + 3] === 0x66
      ) {
        var limit = Math.min(bytes.length, index + 1024);
        var scale = 1000000;
        var ticks = NaN;
        for (var cursor = index + 4; cursor + 2 < limit; cursor++) {
          if (
            bytes[cursor] === 0x2a &&
            bytes[cursor + 1] === 0xd7 &&
            bytes[cursor + 2] === 0xb1 &&
            cursor + 4 < limit
          ) {
            var scaleSize = bytes[cursor + 3]! & 0x7f;
            var scaleValue = 0;
            for (var s = 0; s < scaleSize; s++) {
              scaleValue = scaleValue * 256 + bytes[cursor + 4 + s]!;
            }
            if (scaleValue > 0) scale = scaleValue;
          } else if (bytes[cursor] === 0x44 && bytes[cursor + 1] === 0x89 && cursor + 3 < limit) {
            var sizeByte = bytes[cursor + 2]!;
            var length = sizeByte & 0x7f;
            var start = cursor + 3;
            if (length === 4 && start + 4 <= limit) {
              var view = new DataView(bytes.buffer, bytes.byteOffset + start, 4);
              ticks = view.getFloat32(0);
            } else if (length === 8 && start + 8 <= limit) {
              var view64 = new DataView(bytes.buffer, bytes.byteOffset + start, 8);
              ticks = view64.getFloat64(0);
            }
          }
        }
        if (isFinite(ticks) && ticks > 0) {
          return (ticks * scale) / 1e9;
        }
        break;
      }
    }
    // MP4: find the movie header (mvhd) box inside moov and read its
    // timescale and duration.
    if (
      bytes.length >= 16 &&
      bytes[4] === 0x66 &&
      bytes[5] === 0x74 &&
      bytes[6] === 0x79 &&
      bytes[7] === 0x70
    ) {
      var view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
      function walk(start: number, end: number, depth: number): number {
        var offset = start;
        while (offset + 8 <= end && depth < 8) {
          var size = view.getUint32(offset);
          var type = view.getUint32(offset + 4);
          var header = 8;
          if (size === 1 && offset + 16 <= end) {
            var big = view.getUint32(offset + 8) * 4294967296 + view.getUint32(offset + 12);
            if (big >= 8 && big <= end - offset) size = big;
            header = 16;
          } else if (size === 0) {
            size = end - offset;
          }
          if (size < header || offset + size > end) break;
          if (type === 0x6d6f6f76) {
            var found = walk(offset + header, offset + size, depth + 1);
            if (isFinite(found)) return found;
          } else if (type === 0x6d766864 && offset + header + 24 <= end) {
            var version = bytes[offset + header]!;
            if (version === 1 && offset + header + 32 <= end) {
              var timescale64 = view.getUint32(offset + header + 20);
              var duration64 =
                view.getUint32(offset + header + 24) * 4294967296 +
                view.getUint32(offset + header + 28);
              if (timescale64 > 0 && duration64 > 0) return duration64 / timescale64;
            } else if (version === 0) {
              var timescale = view.getUint32(offset + header + 12);
              var durationValue = view.getUint32(offset + header + 16);
              if (timescale > 0 && durationValue > 0) return durationValue / timescale;
            }
          }
          offset += size;
        }
        return NaN;
      }
      var mp4Duration = walk(0, bytes.length, 0);
      if (isFinite(mp4Duration) && mp4Duration > 0) return mp4Duration;
    }
    return NaN;
  }

  (zipHost as unknown as { __zipParseMediaDuration: unknown }).__zipParseMediaDuration =
    parseDuration;

  (zipHost as unknown as { __zipStartMediaLoad: unknown }).__zipStartMediaLoad = function (
    media: MediaElementLike | null | undefined,
  ) {
    if (
      media === null ||
      media === undefined ||
      typeof media !== 'object' ||
      media.nodeType !== 1 ||
      (media.localName !== 'audio' && media.localName !== 'video')
    ) {
      return;
    }
    if (
      (zipHost as unknown as { __zipMediaElementInstalled?: boolean })
        .__zipMediaElementInstalled === true
    ) {
      // The Web Audio media element owns the load. Call `load()` so a
      // `<source>` child and a late insertion still start the request.
      var mediaLoad = (media as MediaElementLike & { load?: () => void }).load;
      if (typeof mediaLoad === 'function') {
        try {
          mediaLoad.call(media);
        } catch (error) {}
      }
      return;
    }
    var doc = media.ownerDocument;
    if (doc === null || doc === undefined) {
      return;
    }
    var selected = sourceFor(media as MediaSourceNode);
    if (selected === null) {
      return;
    }
    var base =
      typeof doc.baseURI === 'string' && doc.baseURI !== ''
        ? doc.baseURI
        : typeof location === 'object' && location !== null
          ? location.href
          : undefined;
    var url = selected.url;
    try {
      if (typeof URL === 'function' && typeof base === 'string' && base !== '') {
        url = new URL(selected.url, base).href;
      }
    } catch (error) {}
    if (STATE.get(media) === url) {
      return;
    }
    STATE.set(media, url);
    var kind = media.localName === 'video' ? 'video' : 'audio';
    var mediaNode = media as MediaSourceNode;
    var crossorigin =
      typeof mediaNode.getAttribute === 'function' ? mediaNode.getAttribute('crossorigin') : null;
    var mode = crossorigin === null || crossorigin === undefined ? 'no-cors' : 'cors';
    var fetcher: ((url: string, kind: string, mode: string) => unknown) | typeof globalThis.fetch =
      typeof zipHost.__zipFetchMedia === 'function'
        ? (zipHost.__zipFetchMedia as (url: string, kind: string, mode: string) => unknown)
        : globalThis.fetch;
    if (typeof fetcher !== 'function') {
      void Promise.resolve().then(function () {
        if (STATE.get(media) !== url) return;
        fire(selected!.node, 'error');
      });
      return;
    }
    Promise.resolve()
      .then(function () {
        return (fetcher as (url: string, kind: string, mode: string) => unknown)(
          url,
          kind,
          mode,
        ) as {
          ok?: boolean;
          arrayBuffer?: () => Promise<ArrayBufferLike>;
        };
      })
      .then(
        function (response) {
          if (STATE.get(media) !== url) {
            return;
          }
          if (response && response.ok === false) {
            fire(selected!.node, 'error');
            return;
          }
          var finish = function (duration: number) {
            if (STATE.get(media) !== url) {
              return;
            }
            if (isFinite(duration)) {
              DURATION.set(media, duration);
            }
            try {
              media._readyState = 4;
            } catch (error) {}
            fire(media, 'loadedmetadata');
            fire(media, 'durationchange');
            fire(media, 'loadeddata');
            fire(media, 'canplay');
            fire(media, 'canplaythrough');
            notifyTracks(media, playbackOf(media).time);
          };
          if (response && typeof response.arrayBuffer === 'function') {
            Promise.resolve()
              .then(function () {
                return response.arrayBuffer!();
              })
              .then(
                function (buffer) {
                  if (STATE.get(media) !== url) {
                    return;
                  }
                  var duration = NaN;
                  try {
                    duration = parseDuration(new Uint8Array(buffer));
                  } catch (error) {}
                  // A resource with no media data fails to load, so the media
                  // element fires `error` instead of its load events.
                  var head = new Uint8Array(buffer, 0, Math.min(buffer.byteLength, 1))[0];
                  if (buffer.byteLength === 0 || head === 0x3c) {
                    fire(selected!.node, 'error');
                    return;
                  }
                  finish(duration);
                },
                function () {
                  finish(NaN);
                },
              );
          } else {
            finish(NaN);
          }
        },
        function () {
          if (STATE.get(media) !== url) {
            return;
          }
          fire(selected!.node, 'error');
        },
      );
  };
  if (
    typeof globalThis.HTMLMediaElement === 'function' &&
    globalThis.HTMLMediaElement.prototype !== null &&
    globalThis.HTMLMediaElement.prototype !== undefined &&
    typeof (globalThis.HTMLMediaElement.prototype as unknown as Record<string, unknown>)[
      'canPlayType'
    ] !== 'function'
  ) {
    Object.defineProperty(globalThis.HTMLMediaElement.prototype, 'canPlayType', {
      value: function () {
        return '';
      },
      writable: true,
      configurable: true,
    });
  }
})();
