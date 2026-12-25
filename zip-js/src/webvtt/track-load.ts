// Loading of a `track` element: the element data, the `.vtt` fetch through
// the page network, the parser call and the `load`/`error` events.

import { host as zipHost } from 'zip:host';
import { parseWebVTT } from './parser';
import type { ParsedCue, ParsedRegion } from './parser';
import {
  VTTCue,
  VTTRegion,
  TextTrack,
  addTrackToList,
  makeTextTrack,
  refreshTrackActiveCues,
  trackListOf,
} from './objects';

export interface TreeNodeLike {
  nodeType?: number;
  localName?: string;
  parentNode?: TreeNodeLike | null;
  childNodes?: { length: number; [index: number]: TreeNodeLike | undefined } | null;
  getAttribute?: (name: string) => string | null;
  setAttribute?: (name: string, value: string) => void;
  hasAttribute?: (name: string) => boolean;
  removeAttribute?: (name: string) => void;
  dispatchEvent?: (event: Event) => boolean;
  onload?: unknown;
  ownerDocument?: { baseURI?: string; URL?: string } | null;
  isConnected?: boolean;
}

interface TrackElementLike extends TreeNodeLike {
  localName?: string;
}

interface FetchResponseLike {
  ok?: boolean;
  text?: () => Promise<string>;
  arrayBuffer?: () => Promise<ArrayBufferLike>;
}

export interface TrackData {
  track: TextTrack;
  url: string;
  token: number;
  readyState: number;
}

const TRACK_DATA = new WeakMap<object, TrackData>();

export const KIND_VALUES = new Set([
  'subtitles',
  'captions',
  'descriptions',
  'chapters',
  'metadata',
]);

export function attr(element: TreeNodeLike, name: string): string | null {
  if (typeof element.getAttribute !== 'function') {
    return null;
  }
  const raw = element.getAttribute(name);
  return raw === null || raw === undefined ? null : String(raw);
}

export function setAttr(element: TreeNodeLike, name: string, value: string): void {
  if (typeof element.setAttribute === 'function') {
    element.setAttribute(name, value);
  }
}

export function boolAttr(element: TreeNodeLike, name: string): boolean {
  if (typeof element.hasAttribute === 'function') {
    return element.hasAttribute(name);
  }
  return attr(element, name) !== null;
}

export function setBoolAttr(element: TreeNodeLike, name: string, value: unknown): void {
  if (Boolean(value)) {
    setAttr(element, name, '');
  } else if (typeof element.removeAttribute === 'function') {
    element.removeAttribute(name);
  }
}

export function parentMedia(element: TreeNodeLike): TreeNodeLike | null {
  const parent = element.parentNode;
  if (
    parent !== null &&
    parent !== undefined &&
    (parent.localName === 'audio' || parent.localName === 'video')
  ) {
    return parent;
  }
  return null;
}

export function isConnected(element: TreeNodeLike): boolean {
  if (element.isConnected === true) {
    return true;
  }
  let node: TreeNodeLike | null | undefined = element;
  while (node !== null && node !== undefined) {
    if (node.nodeType === 9) {
      return true;
    }
    node = node.parentNode;
  }
  return false;
}

export function trackData(element: TreeNodeLike): TrackData {
  let data = TRACK_DATA.get(element as object);
  if (data !== undefined) {
    return data;
  }
  const kindValue = attr(element, 'kind');
  const kind = kindValue !== null && KIND_VALUES.has(kindValue) ? kindValue : 'subtitles';
  const label = attr(element, 'label') ?? '';
  const language = attr(element, 'srclang') ?? '';
  const media = parentMedia(element);
  const track = makeTextTrack(kind, label, language, media);
  track.__zipElement = element as object;
  if (boolAttr(element, 'default')) {
    track.__zipMode = 'showing';
  }
  data = { track: track, url: '', token: 0, readyState: 0 };
  TRACK_DATA.set(element as object, data);
  return data;
}

export function attachToMedia(element: TreeNodeLike, media: TreeNodeLike): void {
  const data = trackData(element);
  addTrackToList(trackListOf(media as object), data.track);
  data.track.__zipMedia = media as object;
}

export function collectTrackChildren(element: TreeNodeLike): void {
  const children = element.childNodes;
  if (children === null || children === undefined) {
    return;
  }
  for (let index = 0; index < children.length; index += 1) {
    const child = children[index];
    if (
      child !== null &&
      child !== undefined &&
      child.nodeType === 1 &&
      child.localName === 'track'
    ) {
      attachToMedia(child, element);
    }
  }
}

function fireTrackEvent(element: TreeNodeLike, type: string): void {
  const event = new Event(type);
  if (typeof element.dispatchEvent === 'function') {
    element.dispatchEvent(event);
  }
  if (type === 'load' || type === 'error') {
    const handler = (element as { onload?: unknown; onerror?: unknown })[
      type === 'load' ? 'onload' : 'onerror'
    ];
    if (typeof handler === 'function') {
      try {
        (handler as (this: unknown, event: Event) => unknown).call(element, event);
      } catch (error) {}
    }
  }
}

function decodeBytes(buffer: ArrayBufferLike): string {
  try {
    return new TextDecoder('utf-8', { ignoreBOM: true }).decode(buffer as unknown as BufferSource);
  } catch (error) {
    return '';
  }
}

function makeRegion(record: ParsedRegion): VTTRegion {
  const region = new VTTRegion();
  region.__zipId = record.id;
  region.__zipWidth = record.width;
  region.__zipLines = record.lines;
  region.__zipRegionAnchorX = record.regionAnchorX;
  region.__zipRegionAnchorY = record.regionAnchorY;
  region.__zipViewportAnchorX = record.viewportAnchorX;
  region.__zipViewportAnchorY = record.viewportAnchorY;
  region.__zipScroll = record.scroll;
  return region;
}

function applyCueRecord(cue: VTTCue, record: ParsedCue, regions: Map<string, VTTRegion>): void {
  cue.__zipId = record.id;
  cue.__zipRegion = record.region === null ? null : (regions.get(record.region) ?? null);
  cue.__zipVertical = record.vertical;
  cue.__zipSnapToLines = record.snapToLines;
  cue.__zipLine = record.line;
  cue.__zipLineAlign = record.lineAlign;
  cue.__zipPosition = record.position;
  cue.__zipPositionAlign = record.positionAlign;
  cue.__zipSize = record.size;
  cue.__zipAlign = record.align;
  cue.__zipPauseOnExit = record.pauseOnExit;
}

export function setTrackKind(element: TreeNodeLike, value: string): void {
  const data = TRACK_DATA.get(element as object);
  if (data !== undefined) {
    data.track.__zipKind = value;
  }
}

export function trackReadyState(element: TreeNodeLike): number {
  return TRACK_DATA.get(element as object)?.readyState ?? 0;
}

function failLoad(element: TreeNodeLike, data: TrackData, token: number): void {
  if (data.token !== token) {
    return;
  }
  data.readyState = 3;
  fireTrackEvent(element, 'error');
}

export function startTrackLoad(element: unknown): void {
  if (
    element === null ||
    element === undefined ||
    typeof element !== 'object' ||
    (element as TreeNodeLike).nodeType !== 1 ||
    (element as TreeNodeLike).localName !== 'track'
  ) {
    return;
  }
  const trackElement = element as TreeNodeLike;
  const media = parentMedia(trackElement);
  if (media === null) {
    return;
  }
  attachToMedia(trackElement, media);
  const source = attr(trackElement, 'src');
  if (source === null || source.trim() === '') {
    return;
  }
  const data = trackData(trackElement);
  let url = source.trim();
  const doc = trackElement.ownerDocument;
  const base =
    doc !== null && doc !== undefined
      ? (doc.baseURI ?? doc.URL ?? '')
      : (globalThis.document?.baseURI ?? '');
  try {
    if (typeof URL === 'function' && base !== '') {
      url = new URL(url, base).href;
    }
  } catch (error) {}
  if (data.url === url && (data.readyState === 1 || data.readyState === 2)) {
    return;
  }
  data.url = url;
  data.readyState = 1;
  data.token += 1;
  const token = data.token;
  const fetchMedia =
    typeof zipHost.__zipFetchMedia === 'function'
      ? (zipHost.__zipFetchMedia as unknown as (
          input: string,
          kind: string,
          mode: string,
        ) => Promise<FetchResponseLike>)
      : null;
  const load =
    fetchMedia !== null
      ? Promise.resolve(fetchMedia(url, 'track', 'no-cors'))
      : typeof globalThis.fetch === 'function'
        ? Promise.resolve(globalThis.fetch(url))
        : null;
  if (load === null) {
    failLoad(trackElement, data, token);
    return;
  }
  load
    .then(function (response) {
      if (data.token !== token) {
        return;
      }
      if (response && response.ok === false) {
        failLoad(trackElement, data, token);
        return;
      }
      let textPromise: Promise<string>;
      if (response && typeof response.arrayBuffer === 'function') {
        textPromise = response.arrayBuffer().then(decodeBytes);
      } else if (response && typeof response.text === 'function') {
        textPromise = response.text();
      } else {
        textPromise = Promise.resolve('');
      }
      return textPromise.then(function (text) {
        if (data.token !== token) {
          return;
        }
        const parsed = parseWebVTT(text);
        if (!parsed.valid) {
          failLoad(trackElement, data, token);
          return;
        }
        const regionMap = new Map<string, VTTRegion>();
        for (const regionRecord of parsed.regions) {
          regionMap.set(regionRecord.id, makeRegion(regionRecord));
        }
        for (const styleText of parsed.styles) {
          data.track.__zipStyles.push(styleText);
        }
        for (const record of parsed.cues) {
          const cue = new VTTCue(record.startTime, record.endTime, record.text);
          applyCueRecord(cue, record, regionMap);
          data.track.addCue(cue);
        }
        data.readyState = 2;
        refreshTrackActiveCues(data.track);
        fireTrackEvent(trackElement, 'load');
      });
    })
    .catch(function () {
      failLoad(trackElement, data, token);
    });
}
