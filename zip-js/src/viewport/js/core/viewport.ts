import { windowState } from '../../../shared/window-state';
import { viewportOf } from '../../../shared/viewport';
import type { ViewportRecord } from '../../../shared/viewport';

// `window.visualViewport`: the same object for the life of a window. Its size
// and scale read the viewport record of the window state, and `pageLeft` and
// `pageTop` read the scroll offset of the window.

type HandlerMap = Record<string, unknown>;
type TargetLike = {
  addEventListener?: (type: string, listener: (this: object, event: unknown) => void) => void;
};

var WINDOWS = new WeakMap<object, unknown>();
var HANDLERS = new WeakMap<object, HandlerMap>();

export function VisualViewport(this: unknown): void {
  throw new TypeError('Illegal constructor');
}

function targetPrototype(): object {
  var target = (globalThis as unknown as { EventTarget?: { prototype?: object } }).EventTarget;
  if (target === undefined || target === null || typeof target.prototype !== 'object') {
    throw new TypeError('EventTarget is not installed');
  }
  return target.prototype;
}

Object.setPrototypeOf(VisualViewport.prototype, targetPrototype());
Object.defineProperty(VisualViewport.prototype, 'constructor', {
  value: VisualViewport,
  writable: true,
  configurable: true,
});
Object.defineProperty(VisualViewport.prototype, Symbol.toStringTag, {
  value: 'VisualViewport',
  configurable: true,
});

function recordOf(instance: object): ViewportRecord {
  var windowObject = WINDOWS.get(instance);
  if (windowObject === undefined) {
    throw new TypeError('Illegal invocation');
  }
  return viewportOf(windowObject);
}

function scrollOffset(windowObject: unknown, name: string): number {
  try {
    var value = (windowObject as Record<string, unknown>)[name];
    if (typeof value === 'number' && isFinite(value)) return value;
  } catch (error) {}
  return 0;
}

function accessor(name: string, read: (instance: object) => unknown): void {
  Object.defineProperty(VisualViewport.prototype, name, {
    get: function (this: object): unknown {
      return read(this);
    },
    enumerable: true,
    configurable: true,
  });
}

accessor('width', function (instance) {
  return recordOf(instance).width;
});
accessor('height', function (instance) {
  return recordOf(instance).height;
});
accessor('scale', function (instance) {
  return recordOf(instance).scale;
});
accessor('offsetLeft', function (instance) {
  return recordOf(instance).offsetLeft;
});
accessor('offsetTop', function (instance) {
  return recordOf(instance).offsetTop;
});
accessor('pageLeft', function (instance) {
  var windowObject = WINDOWS.get(instance);
  return windowObject === undefined ? 0 : scrollOffset(windowObject, 'scrollX');
});
accessor('pageTop', function (instance) {
  var windowObject = WINDOWS.get(instance);
  return windowObject === undefined ? 0 : scrollOffset(windowObject, 'scrollY');
});

function installHandlerAttribute(type: string): void {
  Object.defineProperty(VisualViewport.prototype, 'on' + type, {
    get: function (this: object): unknown {
      var map = HANDLERS.get(this);
      var value = map === undefined ? undefined : map[type];
      return typeof value === 'function' ? value : null;
    },
    set: function (this: object, value: unknown): void {
      var map = HANDLERS.get(this);
      if (map === undefined) {
        map = {};
        HANDLERS.set(this, map);
      }
      map[type] = typeof value === 'function' ? value : null;
      if (map[type] === null || map['listener:' + type] === true) return;
      var target = this as TargetLike;
      if (typeof target.addEventListener !== 'function') return;
      map['listener:' + type] = true;
      target.addEventListener(type, function (this: object, event: unknown): void {
        var current = HANDLERS.get(this);
        var handler = current === undefined ? undefined : current[type];
        if (typeof handler === 'function') {
          (handler as (this: object, event: unknown) => unknown).call(this, event);
        }
      });
    },
    enumerable: true,
    configurable: true,
  });
}

installHandlerAttribute('resize');
installHandlerAttribute('scroll');

export function createVisualViewport(windowObject: unknown): object {
  var instance = Object.create(VisualViewport.prototype) as object;
  WINDOWS.set(instance, windowObject);
  return instance;
}

// `window.viewport`: the segments of the viewport, split by display features.
// A window that is an iframe has no segments. A window with no display
// feature has one segment of the full viewport size.

type DisplayFeature = { orientation?: unknown; maskLength?: unknown; offset?: unknown };
var VIEWPORT_WINDOWS = new WeakMap<object, unknown>();

export function Viewport(this: unknown): void {
  throw new TypeError('Illegal constructor');
}

Object.defineProperty(Viewport.prototype, 'constructor', {
  value: Viewport,
  writable: true,
  configurable: true,
});
Object.defineProperty(Viewport.prototype, Symbol.toStringTag, {
  value: 'Viewport',
  configurable: true,
});

function viewportWindowOf(instance: object): unknown {
  var windowObject = VIEWPORT_WINDOWS.get(instance);
  if (windowObject === undefined) {
    throw new TypeError('Illegal invocation');
  }
  return windowObject;
}

function makeSegment(x: number, y: number, width: number, height: number): object {
  return {
    x: x,
    y: y,
    width: width,
    height: height,
    top: y,
    left: x,
    right: x + width,
    bottom: y + height,
    innerWidth: width,
    innerHeight: height,
    toJSON: function () {
      return {
        x: x,
        y: y,
        width: width,
        height: height,
        top: y,
        left: x,
        right: x + width,
        bottom: y + height,
      };
    },
  };
}

function spans(length: number, cuts: Array<[number, number]>): Array<[number, number]> {
  var sorted = cuts.slice().sort(function (left, right) {
    return left[0] - right[0];
  });
  var out: Array<[number, number]> = [];
  var start = 0;
  for (var index = 0; index < sorted.length; index += 1) {
    var cut = sorted[index]!;
    if (cut[0] > start) out.push([start, Math.min(cut[0], length)]);
    if (cut[1] > start) start = cut[1];
  }
  if (start < length || out.length === 0) out.push([Math.min(start, length), length]);
  return out;
}

function segmentsOf(windowObject: unknown): unknown {
  var target = windowObject as { frameElement?: unknown };
  if (target.frameElement !== undefined && target.frameElement !== null) return null;
  var record = viewportOf(windowObject);
  var state = windowState(windowObject);
  var features = Array.isArray(state['displayFeatures'])
    ? (state['displayFeatures'] as DisplayFeature[])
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
  var xs = spans(record.width, horizontalCuts);
  var ys = spans(record.height, verticalCuts);
  var segments: object[] = [];
  for (var yi = 0; yi < ys.length; yi += 1) {
    for (var xi = 0; xi < xs.length; xi += 1) {
      var xSpan = xs[xi]!;
      var ySpan = ys[yi]!;
      segments.push(makeSegment(xSpan[0], ySpan[0], xSpan[1] - xSpan[0], ySpan[1] - ySpan[0]));
    }
  }
  return segments;
}

Object.defineProperty(Viewport.prototype, 'segments', {
  get: function (this: object): unknown {
    return segmentsOf(viewportWindowOf(this));
  },
  enumerable: true,
  configurable: true,
});
Object.defineProperty(Viewport.prototype, 'innerWidth', {
  get: function (this: object): number {
    return viewportOf(viewportWindowOf(this)).width;
  },
  enumerable: true,
  configurable: true,
});
Object.defineProperty(Viewport.prototype, 'innerHeight', {
  get: function (this: object): number {
    return viewportOf(viewportWindowOf(this)).height;
  },
  enumerable: true,
  configurable: true,
});

export function createViewport(windowObject: unknown): object {
  var instance = Object.create(Viewport.prototype) as object;
  VIEWPORT_WINDOWS.set(instance, windowObject);
  return instance;
}
