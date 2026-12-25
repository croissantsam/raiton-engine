import {
  CONTEXTS,
  DETACHED_OFFSCREENS,
  IMAGEBITMAP_DATA,
  OFFSCREEN_DATA,
  copyState,
  domError,
  ensureSurface,
  newContext,
} from './canvas-state';
import type { ImageSourceConstructor } from './canvas-state';
import { ImageBitmap, OffscreenCanvas, createImageBitmapInstance } from './canvases';
import type { CanvasOwner } from './color-base';
import { matrixFromValue } from './filter-layer';
import { ImageData } from './image-data';

export function cloneStructuredValue(
  value: unknown,
  seen: WeakMap<object, unknown>,
  transferSet: WeakSet<object>,
): unknown {
  if (value === null || typeof value !== 'object') {
    if (typeof value === 'function' || typeof value === 'symbol') {
      throw domError('DataCloneError', 'the value cannot be cloned');
    }
    return value;
  }
  if (seen.has(value)) return seen.get(value);
  if (value instanceof OffscreenCanvas) {
    if (!transferSet.has(value) || DETACHED_OFFSCREENS.has(value)) {
      throw domError('DataCloneError', 'the OffscreenCanvas cannot be cloned');
    }
    var info = OFFSCREEN_DATA.get(value);
    var copy = new (OffscreenCanvas as unknown as new (width: number, height: number) => object)(
      info.width,
      info.height,
    );
    DETACHED_OFFSCREENS.add(value);
    seen.set(value, copy);
    var originalContext = CONTEXTS.get(value);
    if (originalContext !== undefined) {
      var originalData = originalContext.__zipData;
      if (originalData !== undefined) {
        var copied = newContext(copy as unknown as CanvasOwner, originalData.alpha !== false);
        var copiedData = ensureSurface(copied);
        copiedData.state = copyState(originalData.state);
        copiedData.matrix = originalData.matrix.slice();
        if (
          !copiedData.surface.invalid &&
          !originalData.surface.invalid &&
          copiedData.surface.width === originalData.surface.width &&
          copiedData.surface.height === originalData.surface.height
        ) {
          copiedData.surface.data.set(originalData.surface.data);
        }
      }
    }
    return copy;
  }
  if (value instanceof ImageBitmap) {
    var bitmapInfo = IMAGEBITMAP_DATA.get(value);
    if (transferSet.has(value)) return value;
    if (bitmapInfo === undefined)
      throw domError('DataCloneError', 'the ImageBitmap cannot be cloned');
    return createImageBitmapInstance(
      bitmapInfo.width,
      bitmapInfo.height,
      new Uint8ClampedArray(bitmapInfo.data),
    );
  }
  if (value instanceof (ImageData as unknown as ImageSourceConstructor)) {
    return new (ImageData as unknown as new (
      data: Uint8ClampedArray,
      width: number,
      height: number,
    ) => object)(new Uint8ClampedArray(value.data), value.width, value.height);
  }
  if (value instanceof ArrayBuffer) {
    if (transferSet.has(value)) {
      if (typeof value.transfer === 'function') {
        try {
          return value.transfer(0);
        } catch (error) {}
      }
      try {
        Object.defineProperty(value, '__zipDetached', {
          value: true,
          configurable: true,
        });
        Object.defineProperty(value, 'byteLength', {
          value: 0,
          configurable: true,
        });
      } catch (error) {}
      return value;
    }
    return value.slice(0);
  }
  if (ArrayBuffer.isView(value)) {
    var buffer = value.buffer.slice(0);
    if (value instanceof DataView) {
      return new DataView(buffer, value.byteOffset, value.byteLength);
    }
    return new (value.constructor as unknown as new (
      buffer: ArrayBufferLike,
      byteOffset: number,
      length: number,
    ) => object)(buffer, value.byteOffset, (value as unknown as { length: number }).length);
  }
  if (value instanceof Date) return new Date(value.getTime());
  if (value instanceof RegExp) return new RegExp(value.source, value.flags);
  if (value instanceof Map) {
    var map = new Map();
    seen.set(value, map);
    value.forEach(function (item, key) {
      map.set(
        cloneStructuredValue(key, seen, transferSet),
        cloneStructuredValue(item, seen, transferSet),
      );
    });
    return map;
  }
  if (value instanceof Set) {
    var set = new Set();
    seen.set(value, set);
    value.forEach(function (item) {
      set.add(cloneStructuredValue(item, seen, transferSet));
    });
    return set;
  }
  if (Array.isArray(value)) {
    var array: unknown[] = [];
    seen.set(value, array);
    for (var i = 0; i < value.length; i++) {
      array.push(cloneStructuredValue(value[i]!, seen, transferSet));
    }
    return array;
  }
  if (
    typeof (value as { getAttribute?: unknown }).getAttribute === 'function' &&
    typeof (value as { localName?: unknown }).localName === 'string'
  ) {
    throw domError('DataCloneError', 'a DOM node cannot be cloned');
  }
  var transportError = (
    globalThis as unknown as {
      WebTransportError?: new (message: string, options: Record<string, unknown>) => object;
    }
  ).WebTransportError;
  if (typeof transportError === 'function' && value instanceof transportError) {
    var sourceError = value as unknown as {
      message?: unknown;
      source?: unknown;
      streamErrorCode?: unknown;
    };
    return new transportError(String(sourceError.message ?? ''), {
      source: sourceError.source,
      streamErrorCode: sourceError.streamErrorCode,
    });
  }
  var object: Record<string, unknown> = {};
  seen.set(value, object);
  for (var key in value) {
    if (Object.prototype.hasOwnProperty.call(value, key)) {
      object[key] = cloneStructuredValue(
        (value as Record<string, unknown>)[key]!,
        seen,
        transferSet,
      );
    }
  }
  return object;
}

export function parseCssMatrix(value: unknown): number[] {
  if (Array.isArray(value) || value instanceof Float32Array || value instanceof Float64Array) {
    if (value.length === 6)
      return [
        Number(value[0]!),
        Number(value[1]!),
        Number(value[2]!),
        Number(value[3]!),
        Number(value[4]!),
        Number(value[5]!),
      ];
    if (value.length === 16)
      return [
        Number(value[0]!),
        Number(value[1]!),
        Number(value[4]!),
        Number(value[5]!),
        Number(value[12]!),
        Number(value[13]!),
      ];
    throw new TypeError('the matrix array has the wrong length');
  }
  var text = String(value).trim();
  if (text === '' || text.toLowerCase() === 'none') return [1, 0, 0, 1, 0, 0];
  var matrix: number[] = [1, 0, 0, 1, 0, 0];
  function multiply(a: number[], b: number[]): number[] {
    return [
      a[0]! * b[0]! + a[2]! * b[1]!,
      a[1]! * b[0]! + a[3]! * b[1]!,
      a[0]! * b[2]! + a[2]! * b[3]!,
      a[1]! * b[2]! + a[3]! * b[3]!,
      a[0]! * b[4]! + a[2]! * b[5]! + a[4]!,
      a[1]! * b[4]! + a[3]! * b[5]! + a[5]!,
    ];
  }
  function length(text: string): number | null {
    var match = /^([+-]?(?:\d+(?:\.\d+)?|\.\d+)(?:[eE][+-]?\d+)?)(px)?$/i.exec(text);
    return match === null ? null : Number(match[1]!);
  }
  function angle(text: string): number | null {
    var match = /^([+-]?(?:\d+(?:\.\d+)?|\.\d+)(?:[eE][+-]?\d+)?)(deg|rad|grad|turn)?$/i.exec(text);
    if (match === null) return null;
    var amount = Number(match[1]!);
    var unit = (match[2]! || 'deg').toLowerCase();
    if (unit === 'rad') return (amount * 180) / Math.PI;
    if (unit === 'grad') return amount * 0.9;
    if (unit === 'turn') return amount * 360;
    return amount;
  }
  var pattern = /([A-Za-z]+)\s*\(([^)]*)\)/g;
  var match: RegExpExecArray | null;
  var found = false;
  var rest = text;
  while ((match = pattern.exec(text)) !== null) {
    rest = rest.replace(match[0]!, '').trim();
    var name = match[1]!.toLowerCase();
    var args = match[2]!
      .trim()
      .split(/[\s,]+/)
      .filter(function (item: string) {
        return item !== '';
      });
    var next: number[] | null = null;
    if (name === 'matrix' && args.length === 6) {
      var values = args.map(Number);
      if (values.every(isFinite)) next = values;
    } else if (name === 'translate' && (args.length === 1 || args.length === 2)) {
      var tx = length(args[0]!);
      var ty = args.length === 2 ? length(args[1]!) : 0;
      if (tx !== null && ty !== null) next = [1, 0, 0, 1, tx, ty];
    } else if (name === 'translatex' && args.length === 1) {
      var txOnly = length(args[0]!);
      if (txOnly !== null) next = [1, 0, 0, 1, txOnly, 0];
    } else if (name === 'translatey' && args.length === 1) {
      var tyOnly = length(args[0]!);
      if (tyOnly !== null) next = [1, 0, 0, 1, 0, tyOnly];
    } else if (name === 'scale' && (args.length === 1 || args.length === 2)) {
      var sx = Number(args[0]!);
      var sy = args.length === 2 ? Number(args[1]!) : sx;
      if (isFinite(sx) && isFinite(sy)) next = [sx, 0, 0, sy, 0, 0];
    } else if (name === 'scalex' && args.length === 1) {
      var sxOnly = Number(args[0]!);
      if (isFinite(sxOnly)) next = [sxOnly, 0, 0, 1, 0, 0];
    } else if (name === 'scaley' && args.length === 1) {
      var syOnly = Number(args[0]!);
      if (isFinite(syOnly)) next = [1, 0, 0, syOnly, 0, 0];
    } else if (name === 'rotate' && (args.length === 1 || args.length === 3)) {
      var deg = angle(args[0]!);
      if (deg !== null) {
        var radians = (deg * Math.PI) / 180;
        var cos = Math.cos(radians),
          sin = Math.sin(radians);
        next = [cos, sin, -sin, cos, 0, 0];
        if (args.length === 3) {
          var cx = length(args[1]!);
          var cy = length(args[2]!);
          if (cx === null || cy === null) next = null;
          else next = multiply([1, 0, 0, 1, cx, cy], multiply(next, [1, 0, 0, 1, -cx, -cy]));
        }
      }
    } else if (name === 'skewx' && args.length === 1) {
      var ax = angle(args[0]!);
      if (ax !== null) next = [1, 0, Math.tan((ax * Math.PI) / 180), 1, 0, 0];
    } else if (name === 'skewy' && args.length === 1) {
      var ay = angle(args[0]!);
      if (ay !== null) next = [1, Math.tan((ay * Math.PI) / 180), 0, 1, 0, 0];
    }
    if (next === null) throw new TypeError('the transform string is invalid');
    matrix = multiply(matrix, next);
    found = true;
  }
  if (!found || rest !== '') throw new TypeError('the transform string is invalid');
  return matrix;
}

export interface MatrixValues {
  a: number;
  b: number;
  c: number;
  d: number;
  e: number;
  f: number;
  m11: number;
  m12: number;
  m13: number;
  m14: number;
  m21: number;
  m22: number;
  m23: number;
  m24: number;
  m31: number;
  m32: number;
  m33: number;
  m34: number;
  m41: number;
  m42: number;
  m43: number;
  m44: number;
  is2D: boolean;
  isIdentity: boolean;
}

export type MatrixCtor = new (init?: unknown) => MatrixValues;

export function initMatrix(init: unknown): number[] {
  if (
    typeof init === 'string' ||
    Array.isArray(init) ||
    init instanceof Float32Array ||
    init instanceof Float64Array
  ) {
    return parseCssMatrix(init);
  }
  return matrixFromValue(init);
}

export interface PointValues {
  x: number;
  y: number;
  z: number;
  w: number;
}

export type PointCtor = new (x?: unknown, y?: unknown, z?: unknown, w?: unknown) => PointValues;

export interface FontFaceState {
  family: string;
  style: string;
  weight: string;
  stretch: string;
  unicodeRange: string;
  variant: string;
  featureSettings: string;
  variationSettings: string;
  display: string;
  ascentOverride: string;
  descentOverride: string;
  lineGapOverride: string;
  status: string;
  load(): Promise<FontFaceState>;
  [key: string]: unknown;
}
