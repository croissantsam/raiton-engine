// The `track` element attributes, the media element's `textTracks` and
// `addTextTrack`, and the hook that starts a track load on connection.

import { host as zipHost } from 'zip:host';
import {
  TextTrack,
  TextTrackList,
  addTrackToList,
  makeTextTrack,
  trackListOf,
  defineElementAttribute,
} from './objects';
import {
  KIND_VALUES,
  attr,
  attachToMedia,
  boolAttr,
  collectTrackChildren,
  parentMedia,
  setAttr,
  setBoolAttr,
  setTrackKind,
  startTrackLoad,
  trackData,
  trackReadyState,
} from './track-load';
import type { TreeNodeLike } from './track-load';

// Resolves a `src` attribute as an absolute URL against the document base.
function resolveTrackUrl(element: unknown, raw: string): string {
  if (raw === '') return '';
  const node = element as { ownerDocument?: Document | null } | null;
  let doc = node !== null && node !== undefined ? node.ownerDocument : null;
  if (doc === null || doc === undefined) doc = globalThis.document;
  let base = '';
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
}

function defineOnMedia(name: string, descriptor: PropertyDescriptor): void {
  const targets: object[] = [];
  if (
    typeof globalThis.HTMLMediaElement === 'function' &&
    globalThis.HTMLMediaElement.prototype !== null &&
    globalThis.HTMLMediaElement.prototype !== undefined
  ) {
    targets.push(globalThis.HTMLMediaElement.prototype as object);
  }
  if (
    typeof globalThis.Element === 'function' &&
    globalThis.Element.prototype !== null &&
    globalThis.Element.prototype !== undefined
  ) {
    targets.push(globalThis.Element.prototype as object);
  }
  for (const target of targets) {
    if (Object.getOwnPropertyDescriptor(target, name) !== undefined) {
      continue;
    }
    Object.defineProperty(target, name, descriptor);
  }
}

function mediaElement(this: unknown): TreeNodeLike | null {
  if (this === null || this === undefined || typeof this !== 'object') {
    return null;
  }
  const element = this as TreeNodeLike;
  if (element.nodeType !== 1 || (element.localName !== 'audio' && element.localName !== 'video')) {
    return null;
  }
  return element;
}

function trackElement(this: unknown): TreeNodeLike | null {
  if (this === null || this === undefined || typeof this !== 'object') {
    return null;
  }
  const element = this as TreeNodeLike;
  if (element.nodeType !== 1 || element.localName !== 'track') {
    return null;
  }
  return element;
}

function installMediaAccessors(): void {
  defineOnMedia('textTracks', {
    get: function (this: unknown) {
      const media = mediaElement.call(this);
      if (media === null) {
        return undefined;
      }
      const list = trackListOf(media as object);
      collectTrackChildren(media);
      return list;
    },
    configurable: true,
    enumerable: true,
  });
  defineOnMedia('addTextTrack', {
    value: function (this: unknown, kind: unknown, label?: unknown, language?: unknown) {
      const media = mediaElement.call(this);
      if (media === null) {
        throw new TypeError('Illegal invocation');
      }
      if (arguments.length < 1) {
        throw new TypeError("Failed to execute 'addTextTrack': 1 argument required");
      }
      const kindText = String(kind);
      if (!KIND_VALUES.has(kindText)) {
        throw new TypeError("Failed to execute 'addTextTrack': the kind is not valid");
      }
      const track = makeTextTrack(
        kindText,
        label === undefined ? '' : String(label),
        language === undefined ? '' : String(language),
        media as object,
      );
      track.__zipMode = 'hidden';
      addTrackToList(trackListOf(media as object), track);
      return track;
    },
    writable: true,
    configurable: true,
    enumerable: true,
  });
}

function installTrackElement(): void {
  const constructor =
    typeof globalThis.HTMLTrackElement === 'function'
      ? (globalThis.HTMLTrackElement as unknown as { prototype: object })
      : null;
  const targets: object[] = [];
  if (constructor !== null && constructor.prototype !== null) {
    targets.push(constructor.prototype);
  }
  for (const name of ['HTMLElement', 'Element'] as const) {
    const value = (globalThis as Record<string, unknown>)[name] as
      | { prototype?: object }
      | undefined;
    if (
      value !== undefined &&
      value !== null &&
      value.prototype !== undefined &&
      value.prototype !== null &&
      !targets.includes(value.prototype)
    ) {
      targets.push(value.prototype);
    }
  }
  if (targets.length === 0) {
    return;
  }
  const constants: Record<string, number> = { NONE: 0, LOADING: 1, LOADED: 2, ERROR: 3 };
  for (const [name, value] of Object.entries(constants)) {
    if (constructor !== null) {
      Object.defineProperty(constructor, name, {
        value: value,
        enumerable: true,
        configurable: false,
      });
    }
    for (const target of targets) {
      if (Object.getOwnPropertyDescriptor(target, name) === undefined) {
        Object.defineProperty(target, name, {
          value: value,
          enumerable: true,
          configurable: false,
        });
      }
    }
  }
  const define = (
    name: string,
    getter: (this: unknown) => unknown,
    setter?: (this: unknown, value: unknown) => void,
  ): void => {
    for (const target of targets) {
      defineElementAttribute(target, name, getter, setter);
    }
  };
  define('track', function (this: unknown) {
    const element = trackElement.call(this);
    if (element === null) {
      return undefined;
    }
    const media = parentMedia(element);
    if (media !== null) {
      attachToMedia(element, media);
    }
    return trackData(element).track;
  });
  define(
    'src',
    function (this: unknown) {
      const element = trackElement.call(this);
      if (element === null) {
        return undefined;
      }
      return resolveTrackUrl(element, attr(element, 'src') ?? '');
    },
    function (this: unknown, value: unknown) {
      const element = trackElement.call(this);
      if (element === null) {
        return;
      }
      setAttr(element, 'src', String(value));
      startTrackLoad(element);
    },
  );
  define(
    'kind',
    function (this: unknown) {
      const element = trackElement.call(this);
      if (element === null) {
        return undefined;
      }
      return attr(element, 'kind') ?? 'subtitles';
    },
    function (this: unknown, value: unknown) {
      const element = trackElement.call(this);
      if (element === null) {
        return;
      }
      setAttr(element, 'kind', String(value));
      setTrackKind(element, String(value));
    },
  );
  define(
    'srclang',
    function (this: unknown) {
      const element = trackElement.call(this);
      if (element === null) {
        return undefined;
      }
      return attr(element, 'srclang') ?? '';
    },
    function (this: unknown, value: unknown) {
      const element = trackElement.call(this);
      if (element === null) {
        return;
      }
      setAttr(element, 'srclang', String(value));
    },
  );
  define(
    'label',
    function (this: unknown) {
      const element = trackElement.call(this);
      if (element === null) {
        return undefined;
      }
      return attr(element, 'label') ?? '';
    },
    function (this: unknown, value: unknown) {
      const element = trackElement.call(this);
      if (element === null) {
        return;
      }
      setAttr(element, 'label', String(value));
    },
  );
  define(
    'default',
    function (this: unknown) {
      const element = trackElement.call(this);
      if (element === null) {
        return undefined;
      }
      return boolAttr(element, 'default');
    },
    function (this: unknown, value: unknown) {
      const element = trackElement.call(this);
      if (element === null) {
        return;
      }
      setBoolAttr(element, 'default', value);
    },
  );
  define('readyState', function (this: unknown) {
    const element = trackElement.call(this);
    if (element === null) {
      return undefined;
    }
    return trackReadyState(element);
  });
}

function installHook(): void {
  (zipHost as unknown as { __zipStartTrackLoad: unknown }).__zipStartTrackLoad = startTrackLoad;
}

export function installTracks(): void {
  installMediaAccessors();
  installTrackElement();
  installHook();
}

export type { TextTrack, TextTrackList };
