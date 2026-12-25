import type { SubPath } from './color-base';
import { matApply, matInverse } from './color-input';
import { compositePixel, evaluateGradient, patternPixel } from './composite';
import type { PaintColor, PaintGradient, PaintPattern } from './composite';
import { Path2D } from './text-path';

export function evaluatePattern(pattern: PaintPattern, ux: number, uy: number): PaintColor | null {
  var source = pattern.source;
  if (source === null || source.width <= 0 || source.height <= 0) return null;
  if (pattern.sampleInverse === null) return null;
  var px = pattern.sampleInverse === undefined ? [ux, uy] : matApply(pattern.sampleInverse, ux, uy);
  if (pattern.smooth === true) {
    var u = px[0]! - 0.5,
      v = px[1]! - 0.5;
    var x0 = Math.floor(u),
      y0 = Math.floor(v);
    var tx = u - x0,
      ty = v - y0;
    var corners = [
      [x0, y0, (1 - tx) * (1 - ty)],
      [x0 + 1, y0, tx * (1 - ty)],
      [x0, y0 + 1, (1 - tx) * ty],
      [x0 + 1, y0 + 1, tx * ty],
    ];
    var r = 0,
      g = 0,
      b = 0,
      alpha = 0;
    for (var c = 0; c < corners.length; c++) {
      var weight = corners[c]![2]!;
      if (weight <= 0) continue;
      var sample = patternPixel(source, pattern, corners[c]![0]!, corners[c]![1]!);
      if (sample === null) continue;
      var sa = sample.a * weight;
      r += sample.r * sa;
      g += sample.g * sa;
      b += sample.b * sa;
      alpha += sa;
    }
    if (alpha <= 0) return null;
    return { r: r / alpha, g: g / alpha, b: b / alpha, a: alpha };
  }
  var samplePixel = patternPixel(source, pattern, Math.floor(px[0]!), Math.floor(px[1]!));
  if (samplePixel === null) return null;
  return samplePixel;
}

export function blurPasses(
  source: Float32Array,
  target: Float32Array,
  width: number,
  height: number,
  radius: number,
) {
  // Three box blurs approximate a Gaussian of the same radius.
  var scratch = new Float32Array(source.length);
  var sum, count;
  for (var pass = 0; pass < 3; pass++) {
    // Horizontal pass into scratch.
    for (var y = 0; y < height; y++) {
      var row = y * width;
      sum = 0;
      count = 0;
      for (var x = 0; x < width + radius; x++) {
        if (x < width) {
          sum += source[row + x]!;
          count++;
        }
        if (x - radius * 2 - 1 >= 0 && x - radius * 2 - 1 < width) {
          sum -= source[row + x - radius * 2 - 1]!;
          count--;
        }
        var out = x - radius;
        if (out >= 0 && out < width) {
          scratch[row + out] = count > 0 ? sum / count : 0;
        }
      }
    }
    // Vertical pass back into target.
    for (var x = 0; x < width; x++) {
      sum = 0;
      count = 0;
      for (var y = 0; y < height + radius; y++) {
        if (y < height) {
          sum += scratch[y * width + x]!;
          count++;
        }
        if (y - radius * 2 - 1 >= 0 && y - radius * 2 - 1 < height) {
          sum -= scratch[(y - radius * 2 - 1) * width + x]!;
          count--;
        }
        var outY = y - radius;
        if (outY >= 0 && outY < height) {
          target[outY * width + x] = count > 0 ? sum / count : 0;
        }
      }
    }
    source.set(target);
  }
  void target;
}

export function blurCoverage(coverage: Float32Array, width: number, height: number, blur: number) {
  var radius = Math.max(1, Math.round(blur / 2));
  var target = new Float32Array(coverage.length);
  blurPasses(coverage, target, width, height, radius);
  return coverage;
}

export interface CoverageContext {
  __zipData: {
    surface: { width: number; height: number; data: Uint8ClampedArray };
    matrix: number[];
    clip: Float32Array | null;
    state: { globalAlpha: number; globalCompositeOperation: string };
  };
}

export interface CoveragePaint {
  kind: string;
  color?: { r: number; g: number; b: number; a: number };
  gradient?: unknown;
  pattern?: unknown;
}

// Paints a coverage buffer with a paint, using the state of the context.
export function paintCoverage(
  ctx: CoverageContext,
  coverage: Float32Array,
  paint: CoveragePaint | null,
  skipShadow?: boolean,
) {
  var record = ctx.__zipData;
  var surface = record.surface;
  var width = surface.width,
    height = surface.height;
  var data = surface.data;
  var inverse = matInverse(record.matrix);
  var clip = record.clip;
  var state = record.state;
  var globalAlpha = state.globalAlpha;
  var op = state.globalCompositeOperation;
  if (paint === null || paint === undefined) return;
  if (paint.kind !== 'color' && inverse === null) return;
  void skipShadow;
  var clearUncovered =
    op === 'copy' ||
    op === 'source-in' ||
    op === 'clear' ||
    op === 'source-out' ||
    op === 'destination-atop' ||
    op === 'destination-in';
  var color: PaintColor | null = null;
  var lastIndex = -1;
  for (var y = 0; y < height; y++) {
    for (var x = 0; x < width; x++) {
      var index = y * width + x;
      var cover = coverage[index]!;
      if (clip !== null) {
        var clipValue = clip[index]! / 255;
        if (clipValue <= 0) continue;
        cover *= clipValue;
      }
      if (cover <= 0) {
        if (clearUncovered) compositePixel(data, index * 4, 0, 0, 0, 0, op);
        continue;
      }
      if (paint.kind === 'color') {
        if (lastIndex !== -2) {
          color = paint.color as PaintColor;
          lastIndex = -2;
        }
      } else {
        var user = matApply(inverse!, x + 0.5, y + 0.5);
        color =
          paint.kind === 'gradient'
            ? evaluateGradient(paint.gradient as PaintGradient, user[0]!, user[1]!)
            : evaluatePattern(paint.pattern as PaintPattern, user[0]!, user[1]!);
      }
      if (color === null) {
        if (clearUncovered) compositePixel(data, index * 4, 0, 0, 0, 0, op);
        continue;
      }
      var alpha = cover * color.a * globalAlpha;
      compositePixel(data, index * 4, color.r, color.g, color.b, alpha, op);
    }
  }
}

// A path builder. A pen keeps its subpaths as flattened polylines. A context
// passes its current transform so the points land in canvas coordinates at
// the time of each command; a Path2D passes null and keeps user coordinates.

export interface Pen {
  subs: SubPath[];
  sub: SubPath | null;
  current: number[] | null;
  currentUser: number[] | null;
  point(matrix: number[] | null, x: number, y: number): number[];
  newSub(device: number[], user: number[] | null): void;
  moveTo(matrix: number[] | null, x: number, y: number): void;
  lineTo(matrix: number[] | null, x: number, y: number): void;
  closePath(): void;
  bezierCurveTo(
    matrix: number[] | null,
    c1x: number,
    c1y: number,
    c2x: number,
    c2y: number,
    x: number,
    y: number,
  ): void;
  quadraticCurveTo(matrix: number[] | null, cx: number, cy: number, x: number, y: number): void;
  arc(
    matrix: number[] | null,
    x: number,
    y: number,
    radius: number,
    start: number,
    end: number,
    anticlockwise: boolean,
  ): void;
  ellipse(
    matrix: number[] | null,
    x: number,
    y: number,
    rx: number,
    ry: number,
    rotation: number,
    start: number,
    end: number,
    anticlockwise: boolean,
  ): void;
  arcTo(
    matrix: number[] | null,
    x1: number,
    y1: number,
    x2: number,
    y2: number,
    radius: number,
  ): void;
  rect(matrix: number[] | null, x: number, y: number, w: number, h: number): void;
  rectDevice(x: number, y: number, w: number, h: number): void;
  roundRect(
    matrix: number[] | null,
    x: number,
    y: number,
    w: number,
    h: number,
    radii: unknown,
  ): void;
  lastPoint(first: number[], rest: number[]): number[];
  arcEndUser(x: number, y: number, rx: number, ry: number, rotation: number, end: number): number[];
}

export function Pen(this: Pen) {
  this.subs = [];
  this.sub = null;
  this.current = null;
  this.currentUser = null;
}

export function parseRadiusEntry(entry: unknown): number[] {
  if (entry === undefined) return [0, 0];
  if (typeof entry === 'bigint') throw new TypeError('the radius is a bigint');
  if (typeof entry === 'number') {
    var value = Number(entry);
    return [value, value];
  }
  if (entry !== null && typeof entry === 'object') {
    if (
      typeof (entry as { x?: unknown }).x === 'bigint' ||
      typeof (entry as { y?: unknown }).y === 'bigint'
    ) {
      throw new TypeError('the radius is a bigint');
    }
    var x = (entry as { x?: unknown }).x === undefined ? 0 : Number((entry as { x?: unknown }).x);
    var y = (entry as { y?: unknown }).y === undefined ? x : Number((entry as { y?: unknown }).y);
    return [x, y];
  }
  throw new TypeError('the radius is not a number or a point');
}

export function parseRadii(radii: unknown): number[][] {
  if (radii === undefined)
    return [
      [0, 0],
      [0, 0],
      [0, 0],
      [0, 0],
    ];
  if (radii === null) throw new TypeError('the radius is null');
  if (typeof radii !== 'object' || typeof (radii as { length?: unknown }).length !== 'number') {
    var single = parseRadiusEntry(radii);
    return [single, single.slice(), single.slice(), single.slice()];
  }
  var length = Number((radii as ArrayLike<unknown>).length);
  if (!isFinite(length) || length <= 0 || length !== Math.floor(length) || length > 4) {
    throw new RangeError('the radius list has the wrong length');
  }
  var entries: number[][] = [];
  for (var i = 0; i < length; i++)
    entries.push(parseRadiusEntry((radii as ArrayLike<unknown>)[i]!));
  if (length === 1)
    return [entries[0]!, entries[0]!.slice(), entries[0]!.slice(), entries[0]!.slice()];
  if (length === 2) return [entries[0]!, entries[1]!, entries[0]!.slice(), entries[1]!.slice()];
  if (length === 3) return [entries[0]!, entries[1]!, entries[2]!, entries[1]!.slice()];
  return entries;
}

// Moves the subpaths by a device offset.
export function translateSubs(subs: SubPath[], dx: number, dy: number): SubPath[] {
  if (dx === 0 && dy === 0) return subs;
  var result: SubPath[] = [];
  for (var i = 0; i < subs.length; i++) {
    var sub = subs[i]!;
    var pts: number[] = new Array(sub.pts.length);
    for (var p = 0; p < sub.pts.length; p += 2) {
      pts[p] = sub.pts[p]! + dx;
      pts[p + 1] = sub.pts[p + 1]! + dy;
    }
    result.push({ closed: sub.closed, pts: pts });
  }
  return result;
}

// Transforms the subpaths of `subs` into canvas coordinates with `matrix`.
export function transformSubs(subs: SubPath[], matrix: number[] | null): SubPath[] {
  if (matrix === null) return subs;
  var result: SubPath[] = [];
  for (var i = 0; i < subs.length; i++) {
    var sub = subs[i]!;
    var pts: number[] = new Array(sub.pts.length);
    for (var p = 0; p < sub.pts.length; p += 2) {
      var x = sub.pts[p]!,
        y = sub.pts[p + 1]!;
      pts[p] = matrix[0]! * x + matrix[2]! * y + matrix[4]!;
      pts[p + 1] = matrix[1]! * x + matrix[3]! * y + matrix[5]!;
    }
    result.push({ closed: sub.closed, pts: pts });
  }
  return result;
}

// The image codecs of the canvas: inflate, PNG and GIF decoding, PNG encoding.
// It sits in the same scope as context.js and uses only typed arrays.

export var INFLATE_LENGTH_BASE = [
  3, 4, 5, 6, 7, 8, 9, 10, 11, 13, 15, 17, 19, 23, 27, 31, 35, 43, 51, 59, 67, 83, 99, 115, 131,
  163, 195, 227, 258,
];

export var INFLATE_LENGTH_EXTRA = [
  0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4, 5, 5, 5, 5, 0,
];

export var INFLATE_DIST_BASE = [
  1, 2, 3, 4, 5, 7, 9, 13, 17, 25, 33, 49, 65, 97, 129, 193, 257, 385, 513, 769, 1025, 1537, 2049,
  3073, 4097, 6145, 8193, 12289, 16385, 24577,
];

export var INFLATE_DIST_EXTRA = [
  0, 0, 0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7, 7, 8, 8, 9, 9, 10, 10, 11, 11, 12, 12, 13, 13,
];

export var INFLATE_CODE_ORDER = [16, 17, 18, 0, 8, 7, 9, 6, 10, 5, 11, 4, 12, 3, 13, 2, 14, 1, 15];

export function inflateHuffman(lengths: number[]): {
  maxBits: number;
  counts: number[];
  symbols: number[];
} {
  var maxBits = 0;
  var index;
  for (index = 0; index < lengths.length; index++) {
    if (lengths[index]! > maxBits) maxBits = lengths[index]!;
  }
  var counts = new Array(maxBits + 1);
  for (index = 0; index <= maxBits; index++) counts[index] = 0;
  for (index = 0; index < lengths.length; index++) {
    if (lengths[index]! > 0) counts[lengths[index]!]++;
  }
  var offsets = new Array(maxBits + 1);
  var total = 0;
  for (index = 1; index <= maxBits; index++) {
    offsets[index] = total;
    total += counts[index]!;
  }
  var symbols = new Array(total);
  for (index = 0; index < lengths.length; index++) {
    if (lengths[index]! > 0) symbols[offsets[lengths[index]!]++] = index;
  }
  return { maxBits: maxBits, counts: counts, symbols: symbols };
}
