// The text track objects: `TextTrack`, `TextTrackList`, `TextTrackCueList`
// and the factories the track element uses.

import { host as zipHost } from 'zip:host';
import { TextTrackCue } from './cues';
import {
  INTERNAL,
  brand,
  defineAttribute,
  defineTag,
  domError,
  enumValue,
  requireBrand,
} from './support';

const TRACK_MODES = ['disabled', 'hidden', 'showing'] as const;

export class TextTrackCueList {
  declare __zipCues: TextTrackCue[];

  constructor(token?: symbol) {
    if (token !== INTERNAL) {
      throw new TypeError('Illegal constructor');
    }
    brand(this);
    this.__zipCues = [];
  }

  refresh(): void {
    const record = this as unknown as Record<number, unknown> & { __zipLength?: number };
    const old = record.__zipLength ?? 0;
    for (let index = 0; index < old; index += 1) {
      Reflect.deleteProperty(record, String(index));
    }
    const cues = this.__zipCues;
    for (let index = 0; index < cues.length; index += 1) {
      record[index] = cues[index];
    }
    record.__zipLength = cues.length;
  }
}

export class TextTrackList extends EventTarget {
  declare __zipTracks: TextTrack[];
  declare __zipOnChange: unknown;
  declare __zipOnAddTrack: unknown;
  declare __zipOnRemoveTrack: unknown;
  declare __zipChangeListener: unknown;
  declare __zipAddListener: unknown;
  declare __zipRemoveListener: unknown;

  constructor(token?: symbol) {
    super();
    if (token !== INTERNAL) {
      throw new TypeError('Illegal constructor');
    }
    brand(this);
    this.__zipTracks = [];
    this.__zipOnChange = null;
    this.__zipOnAddTrack = null;
    this.__zipOnRemoveTrack = null;
    this.__zipChangeListener = null;
    this.__zipAddListener = null;
    this.__zipRemoveListener = null;
  }

  refresh(): void {
    const record = this as unknown as Record<number, unknown> & { __zipLength?: number };
    const old = record.__zipLength ?? 0;
    for (let index = 0; index < old; index += 1) {
      Reflect.deleteProperty(record, String(index));
    }
    const tracks = this.__zipTracks;
    for (let index = 0; index < tracks.length; index += 1) {
      record[index] = tracks[index];
    }
    record.__zipLength = tracks.length;
  }
}

export class TextTrack extends EventTarget {
  declare __zipKind: string;
  declare __zipLabel: string;
  declare __zipLanguage: string;
  declare __zipId: string;
  declare __zipMode: string;
  declare __zipCues: TextTrackCue[];
  declare __zipCueList: TextTrackCueList;
  declare __zipActiveList: TextTrackCueList;
  declare __zipStyles: string[];
  declare __zipOnCueChange: unknown;
  declare __zipCueChangeListener: unknown;
  declare __zipMedia: object | null;
  declare __zipElement: object | null;

  constructor(token?: symbol, kind?: string, label?: string, language?: string) {
    super();
    if (token !== INTERNAL) {
      throw new TypeError('Illegal constructor');
    }
    brand(this);
    this.__zipKind = kind ?? 'subtitles';
    this.__zipLabel = label ?? '';
    this.__zipLanguage = language ?? '';
    this.__zipId = '';
    this.__zipMode = 'disabled';
    this.__zipCues = [];
    this.__zipCueList = new TextTrackCueList(INTERNAL);
    this.__zipActiveList = new TextTrackCueList(INTERNAL);
    this.__zipStyles = [];
    this.__zipOnCueChange = null;
    this.__zipCueChangeListener = null;
    this.__zipMedia = null;
    this.__zipElement = null;
  }

  addCue(cue: TextTrackCue): void {
    if (!(cue instanceof TextTrackCue)) {
      throw new TypeError("Failed to execute 'addCue': parameter 1 is not of type 'TextTrackCue'");
    }
    if (cue.__zipTrack !== null && cue.__zipTrack !== this) {
      throw domError('InvalidStateError', 'The cue is already in another text track');
    }
    if (this.__zipCues.includes(cue)) {
      return;
    }
    cue.__zipTrack = this;
    this.__zipCues.push(cue);
    this.__zipCues.sort((left, right) => {
      if (left.__zipStartTime !== right.__zipStartTime) {
        return left.__zipStartTime - right.__zipStartTime;
      }
      return left.__zipEndTime - right.__zipEndTime;
    });
    this.__zipCueList.__zipCues = this.__zipCues.slice();
    this.__zipCueList.refresh();
  }

  removeCue(cue: TextTrackCue): void {
    if (!(cue instanceof TextTrackCue)) {
      throw new TypeError(
        "Failed to execute 'removeCue': parameter 1 is not of type 'TextTrackCue'",
      );
    }
    const index = this.__zipCues.indexOf(cue);
    if (index < 0) {
      throw domError('NotFoundError', 'The cue is not in this text track');
    }
    this.__zipCues.splice(index, 1);
    cue.__zipTrack = null;
    this.__zipCueList.__zipCues = this.__zipCues.slice();
    this.__zipCueList.refresh();
  }

  activeCuesAt(time: number): void {
    const active =
      this.__zipMode === 'disabled'
        ? []
        : this.__zipCues.filter((cue) => cue.__zipStartTime <= time && time < cue.__zipEndTime);
    const previous = this.__zipActiveList.__zipCues;
    let changed = previous.length !== active.length;
    if (!changed) {
      for (let index = 0; index < active.length; index += 1) {
        if (previous[index] !== active[index]) {
          changed = true;
          break;
        }
      }
    }
    if (!changed) {
      return;
    }
    for (const cue of previous) {
      if (!active.includes(cue)) {
        fireCueEvent(cue, 'exit');
      }
    }
    for (const cue of active) {
      if (!previous.includes(cue)) {
        fireCueEvent(cue, 'enter');
      }
    }
    this.__zipActiveList.__zipCues = active;
    this.__zipActiveList.refresh();
    fireTrackEvent(this, 'cuechange');
  }
}

function fireCueEvent(cue: TextTrackCue, type: 'enter' | 'exit'): void {
  const event = new Event(type);
  try {
    cue.dispatchEvent(event);
  } catch (error) {}
  const handler = type === 'enter' ? cue.__zipOnEnter : cue.__zipOnExit;
  if (typeof handler === 'function') {
    try {
      (handler as (this: unknown, event: Event) => unknown).call(cue, event);
    } catch (error) {}
  }
}

function fireTrackEvent(track: TextTrack, type: string): void {
  try {
    track.dispatchEvent(new Event(type));
  } catch (error) {}
}

export function makeTextTrack(
  kind: string,
  label: string,
  language: string,
  media: object | null,
): TextTrack {
  const track = new TextTrack(INTERNAL, kind, label, language);
  track.__zipMedia = media;
  return track;
}

export function refreshTrackActiveCues(track: TextTrack): void {
  track.activeCuesAt(trackMediaTime(track));
}

export function mediaTrackList(media: object): TextTrackList | null {
  return mediaLists.get(media) ?? null;
}

export function updateTextTracksAt(media: object, time: number): void {
  const list = mediaTrackList(media);
  if (list === null) {
    return;
  }
  for (const track of list.__zipTracks) {
    track.activeCuesAt(time);
  }
}

export function makeTextTrackList(): TextTrackList {
  return new TextTrackList(INTERNAL);
}

export function addTrackToList(list: TextTrackList, track: TextTrack): void {
  if (list.__zipTracks.includes(track)) {
    return;
  }
  list.__zipTracks.push(track);
  list.refresh();
}

export function trackListOf(media: object): TextTrackList {
  return mediaLists.get(media) ?? createTrackList(media);
}

const mediaLists = new WeakMap<object, TextTrackList>();

function createTrackList(media: object): TextTrackList {
  const list = makeTextTrackList();
  mediaLists.set(media, list);
  return list;
}

function trackMediaTime(track: TextTrack): number {
  const media = track.__zipMedia as { currentTime?: unknown } | null;
  if (media === null || media === undefined) {
    return -Infinity;
  }
  const time = Number(media.currentTime);
  return isFinite(time) ? time : 0;
}

export function installTrackAccessors(): void {
  defineTag(TextTrackCueList.prototype, 'TextTrackCueList');
  defineTag(TextTrackList.prototype, 'TextTrackList');
  defineTag(TextTrack.prototype, 'TextTrack');
  Object.defineProperty(TextTrackCueList.prototype, 'length', {
    get: function (this: unknown) {
      requireBrand(this);
      return (this as TextTrackCueList).__zipCues.length;
    },
    enumerable: true,
    configurable: true,
  });
  Object.defineProperty(TextTrackCueList.prototype, 'getCueById', {
    value: function (this: unknown, id: unknown) {
      requireBrand(this);
      const cues = (this as TextTrackCueList).__zipCues;
      const wanted = String(id);
      for (const cue of cues) {
        if (cue.__zipId === wanted) {
          return cue;
        }
      }
      return null;
    },
    writable: true,
    enumerable: true,
    configurable: true,
  });

  Object.defineProperty(TextTrackList.prototype, 'length', {
    get: function (this: unknown) {
      requireBrand(this);
      return (this as TextTrackList).__zipTracks.length;
    },
    enumerable: true,
    configurable: true,
  });
  Object.defineProperty(TextTrackList.prototype, 'getTrackById', {
    value: function (this: unknown, id: unknown) {
      requireBrand(this);
      const wanted = String(id);
      for (const track of (this as TextTrackList).__zipTracks) {
        if (track.__zipId === wanted) {
          return track;
        }
      }
      return null;
    },
    writable: true,
    enumerable: true,
    configurable: true,
  });
  for (const name of ['onchange', 'onaddtrack', 'onremovetrack'] as const) {
    const field =
      name === 'onchange'
        ? '__zipOnChange'
        : name === 'onaddtrack'
          ? '__zipOnAddTrack'
          : '__zipOnRemoveTrack';
    defineAttribute(
      TextTrackList.prototype,
      name,
      function (this: unknown) {
        return (this as unknown as Record<string, unknown>)[field] ?? null;
      },
      function (this: unknown, value: unknown) {
        (this as unknown as Record<string, unknown>)[field] =
          typeof value === 'function' ? value : null;
      },
    );
  }

  defineAttribute(TextTrack.prototype, 'kind', function (this: unknown) {
    return (this as TextTrack).__zipKind;
  });
  defineAttribute(TextTrack.prototype, 'label', function (this: unknown) {
    return (this as TextTrack).__zipLabel;
  });
  defineAttribute(TextTrack.prototype, 'language', function (this: unknown) {
    return (this as TextTrack).__zipLanguage;
  });
  defineAttribute(TextTrack.prototype, 'id', function (this: unknown) {
    return (this as TextTrack).__zipId;
  });
  defineAttribute(
    TextTrack.prototype,
    'mode',
    function (this: unknown) {
      return (this as TextTrack).__zipMode;
    },
    function (this: unknown, value: unknown) {
      const track = this as TextTrack;
      const previous = track.__zipMode;
      track.__zipMode = enumValue(value, TRACK_MODES, track.__zipMode);
      if (track.__zipMode !== previous) {
        if (track.__zipMode !== 'disabled' && track.__zipElement !== null) {
          const hook = (zipHost as unknown as { __zipStartTrackLoad?: unknown })
            .__zipStartTrackLoad;
          if (typeof hook === 'function') {
            try {
              (hook as (element: unknown) => void)(track.__zipElement);
            } catch (error) {}
          }
        }
        track.activeCuesAt(trackMediaTime(track));
      }
    },
  );
  defineAttribute(TextTrack.prototype, 'cues', function (this: unknown) {
    return (this as TextTrack).__zipCueList;
  });
  defineAttribute(TextTrack.prototype, 'activeCues', function (this: unknown) {
    const track = this as TextTrack;
    track.activeCuesAt(trackMediaTime(track));
    return track.__zipActiveList;
  });
  defineAttribute(
    TextTrack.prototype,
    'oncuechange',
    function (this: unknown) {
      return (this as TextTrack).__zipOnCueChange;
    },
    function (this: unknown, value: unknown) {
      const track = this as TextTrack;
      const listener = track.__zipCueChangeListener as ((event: Event) => void) | null;
      if (listener !== null && typeof track.removeEventListener === 'function') {
        track.removeEventListener('cuechange', listener);
      }
      track.__zipOnCueChange = typeof value === 'function' ? value : null;
      if (typeof value === 'function') {
        const handler = function (this: object, event: Event) {
          return (value as (event: Event) => unknown).call(this, event);
        };
        track.__zipCueChangeListener = handler;
        if (typeof track.addEventListener === 'function') {
          track.addEventListener('cuechange', handler);
        }
      } else {
        track.__zipCueChangeListener = null;
      }
    },
  );

  Object.defineProperty(TextTrack.prototype, 'addCue', {
    value: TextTrack.prototype.addCue,
    writable: true,
    enumerable: true,
    configurable: true,
  });
  Object.defineProperty(TextTrack.prototype, 'removeCue', {
    value: TextTrack.prototype.removeCue,
    writable: true,
    enumerable: true,
    configurable: true,
  });
}
