// Animation timelines: the base class and the document timeline of a realm.
//
// The harness drives requestAnimationFrame on a virtual clock that advances
// 16 ms per callback. The document timeline samples that time once per frame
// callback and keeps the value stable between frames.

import {
  ScrollTimeline,
  ViewTimeline,
  installScrollTimelines,
  isScrollTimeline,
  timelinePercent,
} from './timeline-scroll';

interface FrameClock {
  time: number | null;
  wrapped: boolean;
  initial: number;
}

var FRAME: FrameClock = { time: null, wrapped: false, initial: -1 };
var FRAME_HOOKS: Array<() => void> = [];

export function onAnimationFrame(hook: () => void): void {
  if (FRAME_HOOKS.indexOf(hook) === -1) FRAME_HOOKS.push(hook);
}

function readNow(): number {
  var perf = (globalThis as unknown as { performance?: { now?: () => number } }).performance;
  if (perf && typeof perf === 'object' && typeof perf.now === 'function') {
    try {
      return Number(perf.now()) || 0;
    } catch (error) {}
  }
  return Date.now();
}

function ensureClock(): void {
  if (FRAME.initial < 0) FRAME.initial = readNow();
  var raf = (globalThis as unknown as { requestAnimationFrame?: unknown }).requestAnimationFrame;
  if (typeof raf !== 'function') return;
  if ((raf as unknown as { __zipAnimationClock?: boolean }).__zipAnimationClock === true) {
    FRAME.wrapped = true;
    return;
  }
  var rafFn = raf as (this: unknown, callback: (time: number) => void) => number;
  var wrapped = function (callback: (time: number) => void) {
    return rafFn.call(globalThis, function (time: number) {
      FRAME.time = typeof time === 'number' && isFinite(time) ? time : readNow();
      for (var hook = 0; hook < FRAME_HOOKS.length; hook++) {
        try {
          FRAME_HOOKS[hook]!();
        } catch (error) {}
      }
      return callback(time);
    });
  };
  (wrapped as unknown as { __zipAnimationClock?: boolean }).__zipAnimationClock = true;
  (globalThis as unknown as { requestAnimationFrame: unknown }).requestAnimationFrame = wrapped;
  FRAME.wrapped = true;
}

export function documentFrameTime(): number {
  ensureClock();
  if (FRAME.time !== null) return FRAME.time;
  return FRAME.initial;
}

export function syncFrameTime(): void {
  if (FRAME.time !== null) FRAME.time = readNow();
}

export interface AnimationTimelineInstance {
  _document: Document | null;
}

export function AnimationTimeline(this: AnimationTimelineInstance) {
  if (!(this instanceof AnimationTimeline)) {
    throw new TypeError("Failed to construct 'AnimationTimeline': Please use the 'new' operator.");
  }
  this._document = null;
}

Object.defineProperty(AnimationTimeline.prototype, 'currentTime', {
  configurable: true,
  enumerable: true,
  get: function (this: AnimationTimelineInstance) {
    if (this instanceof DocumentTimeline) return documentFrameTime();
    if (isScrollTimeline(this)) {
      var percent = timelinePercent(this);
      if (percent === null) return null;
      var ctor = (globalThis as unknown as { CSSUnitValue?: new (v: number, u: string) => unknown })
        .CSSUnitValue;
      return typeof ctor === 'function'
        ? new ctor(percent, 'percent')
        : { value: percent, unit: 'percent' };
    }
    if (typeof this._document !== 'undefined' && this._document === null) return null;
    return null;
  },
});

Object.defineProperty(AnimationTimeline.prototype, Symbol.toStringTag, {
  value: 'AnimationTimeline',
  configurable: true,
});

export function DocumentTimeline(this: AnimationTimelineInstance, options?: unknown) {
  if (!(this instanceof DocumentTimeline)) {
    throw new TypeError("Failed to construct 'DocumentTimeline': Please use the 'new' operator.");
  }
  this._document = null;
  if (options !== null && typeof options === 'object') {
    var originTime = (options as { originTime?: unknown }).originTime;
    if (originTime !== undefined && originTime !== null) {
      var value = Number(originTime);
      if (!isFinite(value)) throw new TypeError('originTime must be a finite number');
    }
  }
}
Object.setPrototypeOf(DocumentTimeline.prototype, AnimationTimeline.prototype);
Object.defineProperty(DocumentTimeline.prototype, Symbol.toStringTag, {
  value: 'DocumentTimeline',
  configurable: true,
});

var DOCUMENT_TIMELINES = new WeakMap<object, AnimationTimelineInstance>();

export function timelineForDocument(
  document_: Document | null | undefined,
): AnimationTimelineInstance {
  var key = (document_ || (globalThis as unknown as { document?: Document }).document) as
    | object
    | undefined;
  if (!key) {
    return new (DocumentTimeline as unknown as new () => AnimationTimelineInstance)();
  }
  var existing = DOCUMENT_TIMELINES.get(key);
  if (existing !== undefined) return existing;
  var timeline = new (DocumentTimeline as unknown as new () => AnimationTimelineInstance)();
  timeline._document = document_ || null;
  DOCUMENT_TIMELINES.set(key, timeline);
  return timeline;
}

export function installDocumentTimelineSurface(prototype: object): void {
  if (Object.getOwnPropertyDescriptor(prototype, 'timeline')) return;
  Object.defineProperty(prototype, 'timeline', {
    configurable: true,
    enumerable: true,
    get: function (this: Document) {
      return timelineForDocument(this);
    },
  });
}

export function installTimelines(): void {
  ensureClock();
  var g = globalThis as unknown as {
    AnimationTimeline?: unknown;
    DocumentTimeline?: unknown;
    Document?: { prototype?: Record<string, unknown> };
  } & Record<string, unknown>;
  if (typeof g['AnimationTimeline'] !== 'function') g['AnimationTimeline'] = AnimationTimeline;
  if (typeof g['DocumentTimeline'] !== 'function') g['DocumentTimeline'] = DocumentTimeline;
  if (typeof g['ScrollTimeline'] !== 'function') g['ScrollTimeline'] = ScrollTimeline;
  if (typeof g['ViewTimeline'] !== 'function') g['ViewTimeline'] = ViewTimeline;
  installScrollTimelines(AnimationTimeline.prototype);
  var DocumentCtor = g['Document'];
  if (DocumentCtor && DocumentCtor.prototype) {
    installDocumentTimelineSurface(DocumentCtor.prototype);
  }
}
