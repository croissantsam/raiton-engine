import { host as zipHost } from 'zip:host';
import {
  BITMAP_CONTEXTS,
  CONTEXTS,
  DETACHED_OFFSCREENS,
  PLACEHOLDERS,
  contextData,
  domError,
  ensureSurface,
  newContext,
  resetCanvasState,
} from './canvas-state';
import type { CSSColorConstructor } from './canvas-state';
import { CSSHSL, CSSRGB, OffscreenCanvas, newBitmapRenderingContext } from './canvases';
import type {
  CanvasContextLike,
  CanvasData,
  CanvasOwner,
  CanvasPaint,
  ColorValue,
  ContextSettings,
  SubPath,
} from './color-base';
import { matApply } from './color-input';
import { parseElementColor } from './color-modern';
import { hslToRgb, serializeColor } from './color-parse';
import { CanvasGradient, CanvasPattern } from './filter-layer';

export function rectPolygonFrom(
  ctx: CanvasContextLike,
  x: number,
  y: number,
  w: number,
  h: number,
): SubPath[] {
  var m = contextData(ctx).matrix;
  var corners = [
    matApply(m, x, y),
    matApply(m, x + w, y),
    matApply(m, x + w, y + h),
    matApply(m, x, y + h),
  ];
  var pts = [];
  for (var i = 0; i < 4; i++) pts.push(corners[i]![0]!, corners[i]![1]!);
  return [{ closed: true, pts: pts }];
}

// --- CanvasRenderingContext2D ---

export function CanvasRenderingContext2D() {
  throw new TypeError('Illegal constructor');
}

export type BivariantGetter = {
  bivarianceHack(this: CanvasContextLike): unknown;
}['bivarianceHack'];

export type BivariantSetter = {
  bivarianceHack(this: CanvasContextLike, value: unknown): void;
}['bivarianceHack'];

export type CanvasMethod = {
  bivarianceHack(this: CanvasContextLike, ...args: unknown[]): unknown;
}['bivarianceHack'];

export function defineAccessor(
  name: string,
  getter: BivariantGetter,
  setter: BivariantSetter,
  enumerable?: boolean,
) {
  Object.defineProperty(CanvasRenderingContext2D.prototype, name, {
    get: getter,
    set: setter,
    enumerable: enumerable === true,
    configurable: true,
  });
}

export function defineMethod(name: string, method: CanvasMethod) {
  var wrapped = function (this: CanvasContextLike, ...args: unknown[]): unknown {
    var host = zipHost as unknown as { __zipRealmGlobalOf?: (object: unknown) => unknown };
    if (typeof host.__zipRealmGlobalOf === 'function') {
      var realm = host.__zipRealmGlobalOf(this) as Record<
        string,
        { prototype?: Record<string, unknown> }
      > | null;
      if (realm !== null && realm !== undefined && (realm as unknown) !== globalThis) {
        var theirPrototype = realm['CanvasRenderingContext2D']?.prototype;
        var theirs = theirPrototype !== undefined ? theirPrototype[name] : undefined;
        if (typeof theirs === 'function' && theirs !== wrapped) {
          return (theirs as (this: CanvasContextLike, ...args: unknown[]) => unknown).apply(
            this,
            args,
          );
        }
      }
    }
    return method.apply(this, args);
  };
  try {
    Object.defineProperty(wrapped, 'name', { value: name, configurable: true });
  } catch (error) {}
  Object.defineProperty(CanvasRenderingContext2D.prototype, name, {
    value: wrapped,
    writable: true,
    configurable: true,
  });
}

export function simpleAccessor(name: string) {
  defineAccessor(
    name,
    function () {
      return ensureSurface(this).state[name]!;
    },
    function (value) {
      ensureSurface(this).state[name] = value;
    },
    true,
  );
}

// Reads the settings dictionary in the order of its members in the
// specification. A getter can run script, so the context mode may change
// while this runs; the caller checks the mode after the read.
export function readContextSettings(options: unknown): ContextSettings {
  var settings: ContextSettings = {
    alpha: true,
    colorSpace: 'srgb',
    desynchronized: false,
    willReadFrequently: false,
    colorType: 'unorm8',
    toneMapping: 'standard',
  };
  if (options === undefined || options === null) return settings;
  if (typeof options !== 'object' && typeof options !== 'function') return settings;
  var source = options as {
    alpha?: unknown;
    colorSpace?: unknown;
    desynchronized?: unknown;
    willReadFrequently?: unknown;
    colorType?: unknown;
    toneMapping?: unknown;
  };
  var alpha = source.alpha;
  if (alpha !== undefined) settings.alpha = Boolean(alpha);
  var colorSpace = source.colorSpace;
  if (colorSpace !== undefined) {
    var text = String(colorSpace);
    settings.colorSpace =
      text === 'display-p3' || text === 'srgb-linear' || text === 'display-p3-linear'
        ? text
        : 'srgb';
  }
  var desynchronized = source.desynchronized;
  if (desynchronized !== undefined) settings.desynchronized = Boolean(desynchronized);
  var willReadOften = source.willReadFrequently;
  if (willReadOften !== undefined) settings.willReadFrequently = Boolean(willReadOften);
  var colorType = source.colorType;
  if (colorType !== undefined) {
    settings.colorType = String(colorType) === 'float16' ? 'float16' : 'unorm8';
  }
  var toneMapping = source.toneMapping;
  if (toneMapping !== undefined && toneMapping !== null) {
    var mode = String(
      (toneMapping as { mode?: unknown }).mode === undefined
        ? 'standard'
        : (toneMapping as { mode?: unknown }).mode,
    );
    settings.toneMapping = mode === 'extended' ? 'extended' : 'standard';
  }
  return settings;
}

export function requestContext(
  owner: CanvasOwner,
  type: unknown,
  options: unknown,
  count: number,
  throwUnknown?: unknown,
) {
  if (count === 0) throw new TypeError('the context type is required');
  var contextId = String(type);
  var known =
    contextId === '2d' ||
    contextId === 'bitmaprenderer' ||
    contextId === 'webgl' ||
    contextId === 'webgl2';
  if (!known) {
    // An OffscreenCanvas throws for a name that is not a canvas context;
    // a canvas element answers null.
    if (throwUnknown === true) throw new TypeError('the context type is not supported');
    return null;
  }
  var settings = readContextSettings(options);
  if (PLACEHOLDERS.has(owner)) {
    throw domError('InvalidStateError', 'the canvas control belongs to an OffscreenCanvas');
  }
  if (DETACHED_OFFSCREENS.has(owner)) {
    throw domError('InvalidStateError', 'the OffscreenCanvas is detached');
  }
  var existing = CONTEXTS.get(owner);
  if (existing !== undefined) return contextId === '2d' ? existing : null;
  var bitmap = BITMAP_CONTEXTS.get(owner);
  if (bitmap !== undefined) return contextId === 'bitmaprenderer' ? bitmap : null;
  if (contextId === 'bitmaprenderer') return newBitmapRenderingContext(owner);
  if (contextId !== '2d') return null;
  var ctx = newContext(owner, true);
  ensureSurface(ctx);
  var data = ctx.__zipData as CanvasData;
  data.settings = settings;
  if (!settings.alpha) {
    data.alpha = false;
    resetCanvasState(data, data.surface.width, data.surface.height);
    data.settings = settings;
  }
  return ctx;
}

export function paintValue(paint: CanvasPaint) {
  if (paint.kind === 'color') return serializeColor(paint.color as ColorValue);
  if (paint.kind === 'gradient') return paint.gradient;
  return paint.pattern;
}

export function setPaint(ctx: CanvasContextLike, which: string, value: unknown) {
  var data = ensureSurface(ctx);
  if (value instanceof CanvasGradient) {
    data.state[which] = { kind: 'gradient', gradient: value };
    return;
  }
  if (value instanceof CanvasPattern) {
    data.state[which] = { kind: 'pattern', pattern: value };
    return;
  }
  var objectColor = colorFromColorObject(value);
  if (objectColor !== null) {
    data.state[which] = { kind: 'color', color: objectColor };
    return;
  }
  var element = data.owner && typeof data.owner.getAttribute === 'function' ? data.owner : null;
  var color = parseElementColor(String(value), element);
  if (color === null) return;
  data.state[which] = { kind: 'color', color: color };
}

export function clampFraction(value: number): number {
  if (!(value > 0)) return 0;
  if (value > 1) return 1;
  return value;
}

// A component of CSSRGB or CSSHSL: a number, or a CSS unit value.
export function cssFraction(value: unknown): number | null {
  if (typeof value === 'number') return isFinite(value) ? value : null;
  if (typeof value === 'string') {
    var text = value.trim();
    if (text === 'none') return 0;
    if (text.charAt(text.length - 1) === '%') {
      var percent = Number(text.slice(0, -1));
      return isFinite(percent) ? percent / 100 : null;
    }
    var plain = Number(text);
    return isFinite(plain) ? plain : null;
  }
  if (
    value !== null &&
    typeof value === 'object' &&
    typeof (value as { value?: unknown }).value === 'number' &&
    isFinite((value as { value: number }).value)
  ) {
    var unitName = (value as { unit?: unknown }).unit;
    return unitName === '%' || unitName === 'percent'
      ? (value as { value: number }).value / 100
      : (value as { value: number }).value;
  }
  return null;
}

export function cssAngle(value: unknown): number | null {
  if (typeof value === 'number') return isFinite(value) ? value : null;
  if (
    value !== null &&
    typeof value === 'object' &&
    typeof (value as { value?: unknown }).value === 'number' &&
    isFinite((value as { value: number }).value)
  ) {
    if ((value as { unit?: unknown }).unit === 'turn')
      return (value as { value: number }).value * 360;
    if ((value as { unit?: unknown }).unit === 'grad')
      return (value as { value: number }).value * 0.9;
    if ((value as { unit?: unknown }).unit === 'rad')
      return ((value as { value: number }).value * 180) / Math.PI;
    return (value as { value: number }).value;
  }
  return cssFraction(value) === null ? null : Number(value);
}

export function colorFromColorObject(value: unknown): ColorValue | null {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return null;
  var typedName = (value as { constructor?: { name?: string } }).constructor?.name;
  if (value instanceof (CSSRGB as unknown as CSSColorConstructor) || typedName === 'CSSRGB') {
    var red = cssFraction(value.r),
      green = cssFraction(value.g),
      blue = cssFraction(value.b);
    var alpha = value.alpha === undefined ? 1 : cssFraction(value.alpha);
    if (red === null || green === null || blue === null || alpha === null) return null;
    return {
      r: clampFraction(red) * 255,
      g: clampFraction(green) * 255,
      b: clampFraction(blue) * 255,
      a: clampFraction(alpha),
    };
  }
  if (value instanceof (CSSHSL as unknown as CSSColorConstructor) || typedName === 'CSSHSL') {
    var hue = cssAngle(value.h);
    var saturation = cssFraction(value.s);
    var lightness = cssFraction(value.l);
    var hslAlpha = value.alpha === undefined ? 1 : cssFraction(value.alpha);
    if (hue === null || saturation === null || lightness === null || hslAlpha === null) {
      return null;
    }
    var rgb = hslToRgb(hue, clampFraction(saturation), clampFraction(lightness));
    return {
      r: Math.min(255, Math.max(0, rgb.r)),
      g: Math.min(255, Math.max(0, rgb.g)),
      b: Math.min(255, Math.max(0, rgb.b)),
      a: clampFraction(hslAlpha),
    };
  }
  var plain = value as { r?: unknown; g?: unknown; b?: unknown; a?: unknown };
  var r = plain.r,
    g = plain.g,
    b = plain.b;
  if (typeof r !== 'number' || typeof g !== 'number' || typeof b !== 'number') return null;
  var a = plain.a === undefined ? 1 : plain.a;
  if (typeof a !== 'number') return null;
  if (!isFinite(r) || !isFinite(g) || !isFinite(b) || !isFinite(a)) return null;
  return {
    r: clampFraction(r) * 255,
    g: clampFraction(g) * 255,
    b: clampFraction(b) * 255,
    a: clampFraction(a),
  };
}

export var COMPOSITE_OPERATIONS = [
  'clear',
  'source-over',
  'source-in',
  'source-out',
  'source-atop',
  'destination-over',
  'destination-in',
  'destination-out',
  'destination-atop',
  'lighter',
  'copy',
  'xor',
  'multiply',
  'screen',
  'overlay',
  'darken',
  'lighten',
  'color-dodge',
  'color-burn',
  'hard-light',
  'soft-light',
  'difference',
  'exclusion',
  'hue',
  'saturation',
  'color',
  'luminosity',
];

// The syntax of a CSS filter list for `ctx.filter`: one or more filter
// functions. Returns the text with its outer spaces removed, or null when the
// text is not a filter list.
export function validFilterText(text: unknown): string | null {
  var trimmed = String(text).trim();
  if (trimmed === 'none') return 'none';
  if (trimmed === '') return null;
  var rest = trimmed;
  var length = 0;
  while (rest.length > 0) {
    var match = /^\s*([a-z-]+)\(([^()]*)\)/i.exec(rest);
    if (match === null) return null;
    var name = match[1]!.toLowerCase();
    var argument = match[2]!.trim();
    if (argument === '') return null;
    var number = '[+-]?(?:\\d+\\.?\\d*|\\.\\d+)';
    if (name === 'blur' || name === 'hue-rotate') {
      var unit = /^(?:px|em|rem|ex|ch|vw|vh|vmin|vmax|cm|mm|in|pt|pc|q|deg|rad|grad|turn)$/i;
      if (!new RegExp('^' + number + '([a-z]+)$', 'i').test(argument)) return null;
      var parts = new RegExp('^' + number + '([a-z]+)$', 'i').exec(argument);
      if (parts === null || !unit.test(parts[1]!)) return null;
    } else if (
      name === 'brightness' ||
      name === 'contrast' ||
      name === 'grayscale' ||
      name === 'invert' ||
      name === 'opacity' ||
      name === 'saturate' ||
      name === 'sepia'
    ) {
      if (!new RegExp('^' + number + '%?$', 'i').test(argument)) return null;
    } else if (name === 'drop-shadow') {
      if (argument.length === 0) return null;
    } else if (name === 'url') {
      if (argument.length === 0) return null;
    } else {
      return null;
    }
    length += match[0]!.length;
    rest = rest.slice(match[0]!.length);
    if (rest.length > 0 && !/^\s/.test(rest)) return null;
  }
  return length > 0 ? trimmed : null;
}

export function normalizeSpacing(value: unknown): string | null {
  var text = String(value).trim().replace(/\s+/g, ' ').toLowerCase();
  if (text === 'normal') return null;
  var match = /^([+-]?(?:\d+(?:\.\d+)?|\.\d+))([a-z%]+)$/.exec(text);
  if (match === null) return null;
  var units = [
    'px',
    'ex',
    'em',
    'rem',
    'ch',
    'ic',
    'cap',
    'lh',
    'rlh',
    '%',
    'vw',
    'vh',
    'vmin',
    'vmax',
    'cm',
    'mm',
    'q',
    'in',
    'pt',
    'pc',
  ];
  if (units.indexOf(match[2]!) < 0) return null;
  return match[1]! + match[2]!;
}
