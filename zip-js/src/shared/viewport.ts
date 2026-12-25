// Per-window viewport state shared by the bindings, the window and the harness.
//
// One record lives on the window state under `viewport`: the layout viewport
// size in CSS pixels, the visual viewport scale and offset, and the segments
// of a display-feature split (`null` when the window has none).

import { windowState } from './window-state';

// Sends `resize` to a window and then to its visual viewport, in that order.
// The window can belong to another realm: its own `Event` constructor builds
// the event of its realm.
export function dispatchViewportResize(windowObject: unknown): void {
  if (windowObject === null || windowObject === undefined) return;
  var target = windowObject as Record<string, unknown>;
  var ctor = target['Event'] as (new (type: string) => unknown) | undefined;
  var fallback = (globalThis as unknown as { Event?: new (type: string) => unknown }).Event;
  var EventCtor = typeof ctor === 'function' ? ctor : fallback;
  if (typeof EventCtor !== 'function') return;
  if (typeof target['dispatchEvent'] === 'function') {
    (target as unknown as { dispatchEvent: (event: unknown) => boolean }).dispatchEvent(
      new EventCtor('resize'),
    );
  }
  var visual = target['visualViewport'] as
    | { dispatchEvent?: (event: unknown) => boolean }
    | undefined;
  if (visual !== undefined && visual !== null && typeof visual.dispatchEvent === 'function') {
    visual.dispatchEvent(new EventCtor('resize'));
  }
}

export type ViewportSegment = { x: number; y: number; width: number; height: number };
export type ViewportRecord = {
  width: number;
  height: number;
  scale: number;
  offsetLeft: number;
  offsetTop: number;
  segments: ViewportSegment[] | null;
};

export function viewportOf(windowObject: unknown): ViewportRecord {
  var state = windowState(windowObject);
  var existing = state['viewport'];
  if (existing !== null && existing !== undefined && typeof existing === 'object') {
    return existing as ViewportRecord;
  }
  var record: ViewportRecord = {
    width: 1024,
    height: 768,
    scale: 1,
    offsetLeft: 0,
    offsetTop: 0,
    segments: null,
  };
  state['viewport'] = record;
  return record;
}

export type ViewportRect = { x: number; y: number; width: number; height: number };

// The viewport segments of a window, row-major, split by display features.
// A window with no display feature has one rect of the full viewport.
export function viewportSegmentRects(windowObject: unknown): ViewportRect[] {
  var record = viewportOf(windowObject);
  var state = windowState(windowObject);
  var features = Array.isArray(state['displayFeatures'])
    ? (state['displayFeatures'] as Array<{
        orientation?: unknown;
        maskLength?: unknown;
        offset?: unknown;
      }>)
    : [];
  var horizontalCuts: Array<[number, number]> = [];
  var verticalCuts: Array<[number, number]> = [];
  for (var index = 0; index < features.length; index += 1) {
    var feature = features[index];
    if (feature === null || typeof feature !== 'object') continue;
    var offset = Number(feature.offset) || 0;
    var maskLength = Number(feature.maskLength) || 0;
    var cut: [number, number] = [offset, offset + maskLength];
    if (feature.orientation === 'vertical') horizontalCuts.push(cut);
    else if (feature.orientation === 'horizontal') verticalCuts.push(cut);
  }
  function spansOf(length: number, cuts: Array<[number, number]>): Array<[number, number]> {
    var sorted = cuts.slice().sort(function (left, right) {
      return left[0] - right[0];
    });
    var out: Array<[number, number]> = [];
    var start = 0;
    for (var cutIndex = 0; cutIndex < sorted.length; cutIndex += 1) {
      var spanCut = sorted[cutIndex]!;
      if (spanCut[0] > start) out.push([start, Math.min(spanCut[0], length)]);
      if (spanCut[1] > start) start = spanCut[1];
    }
    if (start < length || out.length === 0) out.push([Math.min(start, length), length]);
    return out;
  }
  var xs = spansOf(record.width, horizontalCuts);
  var ys = spansOf(record.height, verticalCuts);
  var rects: ViewportRect[] = [];
  for (var yi = 0; yi < ys.length; yi += 1) {
    for (var xi = 0; xi < xs.length; xi += 1) {
      var xSpan = xs[xi]!;
      var ySpan = ys[yi]!;
      rects.push({
        x: xSpan[0],
        y: ySpan[0],
        width: xSpan[1] - xSpan[0],
        height: ySpan[1] - ySpan[0],
      });
    }
  }
  return rects;
}

export function setViewportSize(windowObject: unknown, width: number, height: number): void {
  var record = viewportOf(windowObject);
  if (typeof width === 'number' && isFinite(width) && width > 0) record.width = width;
  if (typeof height === 'number' && isFinite(height) && height > 0) record.height = height;
}
