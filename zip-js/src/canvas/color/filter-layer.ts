import { CONTEXTS, ensureSurface } from './canvas-state';
import { ImageBitmap, OffscreenCanvas } from './canvases';
import type { CanvasContextLike, CanvasOwner } from './color-base';
import { matMultiply } from './color-input';
import { parseColor } from './color-parse';
import { ImageData } from './image-data';

export function hasOpenLayer(owner: CanvasOwner): boolean {
  var ctx = CONTEXTS.get(owner) as CanvasContextLike | undefined;
  if (ctx === undefined) return false;
  var data = ctx.__zipData;
  return data !== undefined && data.layer !== null && data.layer !== undefined;
}

export function checkLayerOptions(options: unknown) {
  if (options === undefined || options === null) return;
  if (typeof options !== 'object' && typeof options !== 'function') {
    throw new TypeError('the layer options are not an object');
  }
  var filter = (options as { filter?: unknown }).filter;
  if (
    filter === null ||
    filter === undefined ||
    typeof filter !== 'object' ||
    Array.isArray(filter)
  )
    return;
  checkFilterEntry(filter);
}

// The CanvasFilter init dictionary, as the constructor and the layer options
// read it. A name the engine does not know is kept as it is.
export function checkFilterEntry(entry: unknown) {
  if (entry === null || entry === undefined || typeof entry !== 'object') {
    throw new TypeError('the filter is not an object');
  }
  var fields = entry as {
    name?: unknown;
    stdDeviation?: unknown;
    kernelMatrix?: unknown;
    type?: unknown;
    values?: unknown;
    floodColor?: unknown;
    baseFrequency?: unknown;
    numOctaves?: unknown;
    seed?: unknown;
    stitchTiles?: unknown;
    [key: string]: unknown;
  };
  var name = fields.name;
  if (name === 'gaussianBlur') {
    var deviation = fields.stdDeviation;
    if (typeof deviation === 'number') {
      if (!isFinite(deviation) || deviation < 0) {
        throw new TypeError('the standard deviation is not a valid number');
      }
      return;
    }
    if (!Array.isArray(deviation) || deviation.length < 1 || deviation.length > 2) {
      throw new TypeError('the standard deviation is not a valid number');
    }
    for (var index = 0; index < deviation.length; index++) {
      var value = deviation[index]!;
      if (typeof value !== 'number' || !isFinite(value) || value < 0) {
        throw new TypeError('the standard deviation is not a valid number');
      }
    }
    return;
  }
  if (name === 'convolveMatrix') {
    var kernel = fields.kernelMatrix;
    if (!Array.isArray(kernel) || kernel.length < 1) {
      throw new TypeError('the kernel matrix is not a matrix');
    }
    var width = -1;
    for (var row = 0; row < kernel.length; row++) {
      var line = kernel[row]!;
      if (!Array.isArray(line)) {
        throw new TypeError('the kernel matrix is not a matrix');
      }
      if (width === -1) width = line.length;
      else if (line.length !== width) {
        throw new TypeError('the kernel matrix is not a matrix');
      }
      if (kernel.length > 1 && line.length === 0) {
        throw new TypeError('the kernel matrix is not a matrix');
      }
      for (var column = 0; column < line.length; column++) {
        var number = line[column]!;
        if (typeof number !== 'number' || !isFinite(number)) {
          throw new TypeError('the kernel matrix holds a non-number');
        }
      }
    }
    return;
  }
  if (name === 'colorMatrix') {
    var type = fields.type;
    if (type === 'hueRotate' || type === 'saturate') {
      if (typeof fields.values !== 'number' || !isFinite(fields.values)) {
        throw new TypeError('the color matrix value is not a number');
      }
      return;
    }
    if (type === 'luminanceToAlpha') return;
    var values = fields.values;
    if (!Array.isArray(values) || values.length !== 20) {
      throw new TypeError('the color matrix values are not 20 numbers');
    }
    for (var item = 0; item < values.length; item++) {
      if (typeof values[item]! !== 'number' || !isFinite(values[item]!)) {
        throw new TypeError('the color matrix value is not a number');
      }
    }
    return;
  }
  if (name === 'dropShadow') {
    checkDropShadow(entry);
    return;
  }
  if (name === 'turbulence') {
    checkTurbulence(entry);
  }
}

export function hasOwn(object: unknown, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(object, key);
}

// WebIDL number conversion: null, booleans and one-item arrays convert to a
// number; a non-finite result throws a TypeError.
export function filterNumber(value: unknown): number {
  var number = Number(value);
  if (!isFinite(number)) throw new TypeError('the filter value is not a finite number');
  return number;
}

export function checkDropShadow(entry: unknown) {
  var fields = entry as {
    name?: unknown;
    stdDeviation?: unknown;
    kernelMatrix?: unknown;
    type?: unknown;
    values?: unknown;
    floodColor?: unknown;
    baseFrequency?: unknown;
    numOctaves?: unknown;
    seed?: unknown;
    stitchTiles?: unknown;
    [key: string]: unknown;
  };
  var keys = ['dx', 'dy', 'floodOpacity'];
  for (var index = 0; index < keys.length; index++) {
    if (hasOwn(entry, keys[index]!)) filterNumber(fields[keys[index]!]!);
  }
  if (hasOwn(entry, 'stdDeviation')) {
    var deviation = fields.stdDeviation;
    if (Array.isArray(deviation)) {
      if (deviation.length > 2) {
        throw new TypeError('the standard deviation is not a valid number');
      }
      for (var part = 0; part < deviation.length; part++) {
        filterNumber(deviation[part]!);
      }
    } else {
      filterNumber(deviation);
    }
  }
  if (hasOwn(entry, 'floodColor')) {
    var color = fields.floodColor;
    if (typeof color !== 'string') {
      throw new TypeError('the flood color is not a string');
    }
    if (color.trim() !== 'canvas' && parseColor(color) === null) {
      throw new TypeError('the flood color is not a color');
    }
  }
}

export function checkTurbulence(entry: unknown) {
  var fields = entry as {
    name?: unknown;
    stdDeviation?: unknown;
    kernelMatrix?: unknown;
    type?: unknown;
    values?: unknown;
    floodColor?: unknown;
    baseFrequency?: unknown;
    numOctaves?: unknown;
    seed?: unknown;
    stitchTiles?: unknown;
    [key: string]: unknown;
  };
  if (hasOwn(entry, 'baseFrequency')) {
    var frequency = fields.baseFrequency;
    if (Array.isArray(frequency)) {
      if (frequency.length > 2) {
        throw new TypeError('the base frequency is not a valid number');
      }
      for (var part = 0; part < frequency.length; part++) {
        if (filterNumber(frequency[part]!) < 0) {
          throw new TypeError('the base frequency is negative');
        }
      }
    } else if (filterNumber(frequency) < 0) {
      throw new TypeError('the base frequency is negative');
    }
  }
  if (hasOwn(entry, 'numOctaves') && filterNumber(fields.numOctaves) < 0) {
    throw new TypeError('the octave count is negative');
  }
  if (hasOwn(entry, 'seed')) filterNumber(fields.seed);
  if (
    hasOwn(entry, 'stitchTiles') &&
    fields.stitchTiles !== 'stitch' &&
    fields.stitchTiles !== 'noStitch'
  ) {
    throw new TypeError('the stitch tiles value is not valid');
  }
  if (hasOwn(entry, 'type') && fields.type !== 'fractalNoise' && fields.type !== 'turbulence') {
    throw new TypeError('the turbulence type is not valid');
  }
}

export interface CanvasFilter {}

export function CanvasFilter(this: CanvasFilter, init: unknown) {
  if (!(this instanceof CanvasFilter)) {
    throw new TypeError("Failed to construct 'CanvasFilter': use new");
  }
  var entries: unknown[];
  if (init === undefined || init === null) entries = [];
  else if (Array.isArray(init)) entries = init;
  else if (typeof init === 'object') entries = [init];
  else throw new TypeError('the filter init is not an object');
  for (var index = 0; index < entries.length; index++) {
    checkFilterEntry(entries[index]!);
  }
  Object.defineProperty(this, Symbol.toStringTag, {
    value: 'CanvasFilter',
    configurable: true,
  });
}

export function applyMatrix(
  ctx: CanvasContextLike,
  a: unknown,
  b: unknown,
  c: unknown,
  d: unknown,
  e: unknown,
  f: unknown,
) {
  var data = ensureSurface(ctx);
  var values = [Number(a), Number(b), Number(c), Number(d), Number(e), Number(f)];
  for (var i = 0; i < 6; i++) {
    if (!isFinite(values[i]!)) return;
  }
  data.matrix = matMultiply(data.matrix, values);
}

// --- Gradients and patterns ---

export function CanvasGradient() {
  throw new TypeError('Illegal constructor');
}

export function measureArguments(args: ArrayLike<unknown>): number[] {
  var values = [];
  for (var i = 0; i < args.length; i++) {
    var value = Number(args[i]!);
    if (!isFinite(value)) throw new TypeError('the argument is not a finite number');
    values.push(value);
  }
  return values;
}

export function CanvasPattern() {
  throw new TypeError('Illegal constructor');
}

export function isImageSource(object: unknown): boolean {
  if (object === null || typeof object !== 'object') return false;
  if (object instanceof OffscreenCanvas || object instanceof ImageBitmap) return true;
  if (object instanceof ImageData) return true;
  if (
    typeof (object as { getContext?: unknown }).getContext === 'function' &&
    (object as { localName?: unknown }).localName === 'canvas'
  )
    return true;
  var name = (object as { localName?: unknown }).localName;
  return name === 'img' || name === 'image' || name === 'video';
}

export function matrixFromValue(value: unknown): number[] {
  if (value instanceof DOMMatrix) {
    return [value.a, value.b, value.c, value.d, value.e, value.f];
  }
  if (value === null || typeof value !== 'object') {
    throw new TypeError('the matrix is not an object');
  }
  var twoDimensional: number[] = [];
  var keys = ['a', 'b', 'c', 'd', 'e', 'f'];
  var defaults = [1, 0, 0, 1, 0, 0];
  var has2d = false;
  for (var i = 0; i < keys.length; i++) {
    if ((value as Record<string, unknown>)[keys[i]!]! !== undefined) {
      has2d = true;
      twoDimensional.push(Number((value as Record<string, unknown>)[keys[i]!]!));
    } else {
      twoDimensional.push(defaults[i]!);
    }
  }
  var has3d = false;
  for (var row = 1; row <= 4; row++) {
    for (var column = 1; column <= 4; column++) {
      if ((value as Record<string, unknown>)['m' + row + column]! !== undefined) has3d = true;
    }
  }
  if (has2d && has3d)
    throw new TypeError('the matrix mixes two-dimensional and three-dimensional members');
  if (!has2d && has3d) {
    var m = [1, 0, 0, 1, 0, 0];
    var names = ['m11', 'm12', 'm21', 'm22', 'm41', 'm42'];
    var flat = ['a', 'b', 'c', 'd', 'e', 'f'];
    for (var k = 0; k < names.length; k++) {
      if ((value as Record<string, unknown>)[names[k]!]! !== undefined)
        m[k] = Number((value as Record<string, unknown>)[names[k]!]!);
    }
    return m;
  }
  return twoDimensional;
}

// --- ImageData ---

export function ImageDataSettings(settings: unknown) {
  var colorSpace = 'srgb';
  var pixelFormat = 'rgba-unorm8';
  if (settings !== undefined && settings !== null) {
    if (typeof settings !== 'object') {
      throw new TypeError('the settings are not an object');
    }
    if ((settings as { colorSpace?: unknown }).colorSpace !== undefined) {
      colorSpace = String((settings as { colorSpace?: unknown }).colorSpace);
      if (colorSpace !== 'srgb' && colorSpace !== 'display-p3') {
        throw new TypeError('the color space is not valid');
      }
    }
    if ((settings as { pixelFormat?: unknown }).pixelFormat !== undefined) {
      pixelFormat = String((settings as { pixelFormat?: unknown }).pixelFormat);
      if (
        pixelFormat !== 'rgba-unorm8' &&
        pixelFormat !== 'rgba-float16' &&
        pixelFormat !== 'rgba-unorm16'
      ) {
        throw new TypeError('the pixel format is not valid');
      }
    }
  }
  return { colorSpace: colorSpace, pixelFormat: pixelFormat };
}

export function defineImageDataProperty(target: object, name: PropertyKey, value: unknown) {
  Object.defineProperty(target, name, {
    value: value,
    writable: false,
    enumerable: true,
    configurable: false,
  });
}
