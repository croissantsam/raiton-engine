import { OffscreenCanvasRenderingContext2D } from './canvases';
import type {
  CanvasContextLike,
  CanvasData,
  CanvasOwner,
  CanvasPaint,
  CanvasState,
  SurfaceData,
} from './color-base';
import { matIdentity, matInverse } from './color-input';
import { CanvasRenderingContext2D } from './context';
import { Pen } from './effects-pen';
import { snapshotSource } from './element-image';
import { ImageData } from './image-data';
import { decodeBmp, decodeGif, decodePng, decodeSvgBytes } from './image-decode';

export function decodeImageBytes(bytes: Uint8Array) {
  if (
    bytes.length >= 8 &&
    bytes[0]! === 137 &&
    bytes[1]! === 80 &&
    bytes[2]! === 78 &&
    bytes[3]! === 71
  ) {
    return decodePng(bytes);
  }
  if (bytes.length >= 2 && bytes[0]! === 66 && bytes[1]! === 77) {
    return decodeBmp(bytes);
  }
  if (bytes.length >= 6 && bytes[0]! === 71 && bytes[1]! === 73 && bytes[2]! === 70) {
    return decodeGif(bytes);
  }
  if (
    bytes.length > 0 &&
    (bytes[0]! === 60 ||
      bytes[0]! === 32 ||
      bytes[0]! === 9 ||
      bytes[0]! === 10 ||
      bytes[0]! === 13)
  ) {
    return decodeSvgBytes(bytes);
  }
  return null;
}

export var CRC_TABLE: Uint32Array | null = null;

export function crc32(bytes: Uint8Array, start: number, end: number): number {
  if (CRC_TABLE === null) {
    CRC_TABLE = new Uint32Array(256);
    for (var n = 0; n < 256; n++) {
      var c = n;
      for (var k = 0; k < 8; k++) {
        c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      }
      CRC_TABLE[n] = c;
    }
  }
  var crc = 0xffffffff;
  for (var i = start; i < end; i++) {
    crc = CRC_TABLE[(crc ^ bytes[i]!) & 0xff]! ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

export function adler32(bytes: Uint8Array): number {
  var a = 1,
    b = 0;
  for (var i = 0; i < bytes.length; i++) {
    a = (a + bytes[i]!) % 65521;
    b = (b + a) % 65521;
  }
  return ((b << 16) | a) >>> 0;
}

// Encodes `rgba` as a PNG with stored deflate blocks, so no compression is
// needed to write a canvas back out.
export function encodePng(width: number, height: number, rgba: Uint8ClampedArray): Uint8Array {
  var rowBytes = width * 4;
  var raw = new Uint8Array((rowBytes + 1) * height);
  for (var y = 0; y < height; y++) {
    var rowStart = y * (rowBytes + 1);
    raw[rowStart] = 0;
    for (var x = 0; x < rowBytes; x++) {
      raw[rowStart + 1 + x] = rgba[y * rowBytes + x]!;
    }
  }
  var blockCount = Math.max(1, Math.ceil(raw.length / 65535));
  var zlib = new Uint8Array(2 + raw.length + blockCount * 5 + 4);
  var pos = 0;
  zlib[pos++] = 0x78;
  zlib[pos++] = 0x01;
  var offset = 0;
  for (var block = 0; block < blockCount; block++) {
    var len = Math.min(65535, raw.length - offset);
    var final = block === blockCount - 1 ? 1 : 0;
    zlib[pos++] = final;
    zlib[pos++] = len & 0xff;
    zlib[pos++] = (len >> 8) & 0xff;
    zlib[pos++] = ~len & 0xff;
    zlib[pos++] = (~len >> 8) & 0xff;
    zlib.set(raw.subarray(offset, offset + len), pos);
    pos += len;
    offset += len;
  }
  var checksum = adler32(raw);
  zlib[pos++] = (checksum >>> 24) & 0xff;
  zlib[pos++] = (checksum >>> 16) & 0xff;
  zlib[pos++] = (checksum >>> 8) & 0xff;
  zlib[pos++] = checksum & 0xff;
  var out: number[] = [];
  var signature = [137, 80, 78, 71, 13, 10, 26, 10];
  for (var s = 0; s < signature.length; s++) out.push(signature[s]!);
  function chunk(type: string, data: number[] | Uint8Array) {
    var length = data.length;
    var start = out.length;
    out.push((length >>> 24) & 0xff, (length >>> 16) & 0xff, (length >>> 8) & 0xff, length & 0xff);
    for (var t = 0; t < 4; t++) out.push(type.charCodeAt(t));
    for (var i = 0; i < data.length; i++) out.push(data[i]!);
    var written = new Uint8Array(out.slice(start));
    var crc = crc32(written, 4, written.length);
    out.push((crc >>> 24) & 0xff, (crc >>> 16) & 0xff, (crc >>> 8) & 0xff, crc & 0xff);
  }
  var ihdr = [
    (width >>> 24) & 0xff,
    (width >>> 16) & 0xff,
    (width >>> 8) & 0xff,
    width & 0xff,
    (height >>> 24) & 0xff,
    (height >>> 16) & 0xff,
    (height >>> 8) & 0xff,
    height & 0xff,
    8,
    6,
    0,
    0,
    0,
  ];
  chunk('IHDR', ihdr);
  chunk('IDAT', zlib);
  chunk('IEND', []);
  return new Uint8Array(out);
}

export var BASE64_CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

export function bytesToBase64(bytes: Uint8Array): string {
  var out = '';
  for (var i = 0; i < bytes.length; i += 3) {
    var b0 = bytes[i]!;
    var b1 = i + 1 < bytes.length ? bytes[i + 1]! : 0;
    var b2 = i + 2 < bytes.length ? bytes[i + 2]! : 0;
    out += BASE64_CHARS.charAt(b0 >> 2);
    out += BASE64_CHARS.charAt(((b0 & 3) << 4) | (b1 >> 4));
    out += i + 1 < bytes.length ? BASE64_CHARS.charAt(((b1 & 15) << 2) | (b2 >> 6)) : '=';
    out += i + 2 < bytes.length ? BASE64_CHARS.charAt(b2 & 63) : '=';
  }
  return out;
}

export function base64ToBytes(text: unknown): Uint8Array {
  var clean = String(text).replace(/[^A-Za-z0-9+/=]/g, '');
  var out: number[] = [];
  for (var i = 0; i < clean.length; i += 4) {
    var c0 = BASE64_CHARS.indexOf(clean.charAt(i));
    var c1 = BASE64_CHARS.indexOf(clean.charAt(i + 1));
    var c2 = clean.charAt(i + 2) === '=' ? -1 : BASE64_CHARS.indexOf(clean.charAt(i + 2));
    var c3 = clean.charAt(i + 3) === '=' ? -1 : BASE64_CHARS.indexOf(clean.charAt(i + 3));
    out.push((c0 << 2) | (c1 >> 4));
    if (c2 >= 0) out.push(((c1 & 15) << 4) | (c2 >> 2));
    if (c2 >= 0 && c3 >= 0) out.push(((c2 & 3) << 6) | c3);
  }
  return new Uint8Array(out);
}

// The 2D canvas context, its paint objects, ImageData and the canvas elements.

export var CONTEXTS = new WeakMap();

export var BITMAP_CONTEXTS = new WeakMap();

export var BITMAP_DATA = new WeakMap();

export var PLACEHOLDERS = new WeakMap();

export var DETACHED_OFFSCREENS = new WeakSet();

export var GRADIENT_DATA = new WeakMap();

export var PATTERN_DATA = new WeakMap();

export var PATH2D_DATA = new WeakMap();

export var OFFSCREEN_DATA = new WeakMap();

export var IMAGEBITMAP_DATA = new WeakMap();

export var IMAGE_DATA = new WeakMap();

export function domError(name: string, message: string) {
  if (typeof DOMException === 'function') {
    try {
      return new DOMException(message, name);
    } catch (error) {
      /* fall through */
    }
  }
  var failure = new Error(message);
  failure.name = name;
  return failure;
}

export function toUnsignedLong(value: unknown) {
  var number = Number(value);
  if (!isFinite(number) || number === 0) return 0;
  var truncated = number < 0 ? Math.ceil(number) : Math.floor(number);
  return ((truncated % 4294967296) + 4294967296) % 4294967296;
}

export function toInteger(value: unknown) {
  var number = Number(value);
  if (!isFinite(number) || number === 0) return 0;
  return number < 0 ? Math.ceil(number) : Math.floor(number);
}

export function defaultState() {
  var black = { r: 0, g: 0, b: 0, a: 1 };
  return {
    fill: { kind: 'color', color: black },
    stroke: { kind: 'color', color: black },
    lineWidth: 1,
    lineCap: 'butt',
    lineJoin: 'miter',
    miterLimit: 10,
    lineDash: [],
    lineDashOffset: 0,
    font: '10px sans-serif',
    textAlign: 'start',
    textBaseline: 'alphabetic',
    direction: 'inherit',
    globalAlpha: 1,
    globalCompositeOperation: 'source-over',
    shadowColor: 'rgba(0, 0, 0, 0)',
    shadowColorValue: { r: 0, g: 0, b: 0, a: 0 },
    shadowBlur: 0,
    shadowOffsetX: 0,
    shadowOffsetY: 0,
    filter: 'none',
    imageSmoothingEnabled: true,
    imageSmoothingQuality: 'low',
    letterSpacing: '0px',
    wordSpacing: '0px',
    fontKerning: 'auto',
    fontStretch: 'normal',
    fontVariantCaps: 'normal',
    textRendering: 'auto',
    lang: 'inherit',
  };
}

export interface ImageSourceData {
  width: number;
  height: number;
  data: ArrayLike<number>;
  clean?: boolean;
}

export type ImageSourceConstructor = new (...args: never[]) => ImageSourceData;

export type CSSColorConstructor = new (...args: never[]) => {
  r: number;
  g: number;
  b: number;
  h: number;
  s: number;
  l: number;
  alpha?: number;
};

export function copyState(state: CanvasState) {
  var copy: CanvasState = {} as CanvasState;
  for (var key in state) {
    if (Object.prototype.hasOwnProperty.call(state, key)) copy[key] = state[key]!;
  }
  copy.lineDash = state.lineDash.slice();
  return copy;
}

export function contextData(ctx: CanvasContextLike): CanvasData {
  var data = ctx.__zipData;
  if (data === undefined) throw new TypeError('Illegal invocation');
  return data;
}

export function parseDimension(attribute: unknown) {
  if (typeof attribute !== 'string') return null;
  var i = 0;
  var length = attribute.length;
  while (i < length && /\s/.test(attribute.charAt(i))) i++;
  var start = i;
  var value = 0;
  while (i < length) {
    var code = attribute.charCodeAt(i);
    if (code < 48 || code > 57) break;
    value = value * 10 + (code - 48);
    if (value > 2147483647) value = 2147483647;
    i++;
  }
  if (i === start) return null;
  return value;
}

export function ownerSize(owner: CanvasOwner): number[] {
  if (owner.__zipOffscreen === true) {
    var info = OFFSCREEN_DATA.get(owner) as SurfaceData;
    return [info.width, info.height];
  }
  var width = parseDimension(owner.getAttribute('width'));
  var height = parseDimension(owner.getAttribute('height'));
  return [width === null ? 300 : width, height === null ? 150 : height];
}

export function resetCanvasState(data: CanvasData, width: number, height: number) {
  data.state = defaultState();
  data.matrix = matIdentity();
  data.clip = null;
  data.pen = new (Pen as unknown as new () => Pen)();
  data.stack = [];
  data.layer = null;
  var tooLarge = width > 32767 || height > 32767 || width * height > 16777216;
  if (tooLarge) {
    data.surface = {
      width: width,
      height: height,
      data: new Uint8ClampedArray(0),
      invalid: true,
      tainted: false,
    };
    return;
  }
  var bytes = new Uint8ClampedArray(width * height * 4);
  if (!data.alpha) {
    for (var i = 3; i < bytes.length; i += 4) bytes[i] = 255;
  }
  data.surface = { width: width, height: height, data: bytes, invalid: false, tainted: false };
}

export function ensureSurface(ctx: CanvasContextLike): CanvasData {
  var data = contextData(ctx);
  var size = ownerSize(data.owner);
  if (
    data.surface === null ||
    data.surface.width !== size[0]! ||
    data.surface.height !== size[1]!
  ) {
    resetCanvasState(data, size[0]!, size[1]!);
  }
  return data;
}

export function newContext(owner: CanvasOwner, alpha: boolean): CanvasContextLike {
  var proto =
    owner.__zipOffscreen === true && typeof OffscreenCanvasRenderingContext2D === 'function'
      ? OffscreenCanvasRenderingContext2D.prototype
      : CanvasRenderingContext2D.prototype;
  var ctx = Object.create(proto) as CanvasContextLike;
  var data = {
    owner: owner,
    alpha: alpha !== false,
    state: defaultState(),
    matrix: matIdentity(),
    clip: null,
    surface: null as unknown as SurfaceData,
    pen: new (Pen as unknown as new () => Pen)(),
    layer: null,
    stack: [],
  } as CanvasData;
  Object.defineProperty(ctx, '__zipData', {
    value: data,
    writable: false,
    enumerable: false,
    configurable: false,
  });
  CONTEXTS.set(owner, ctx);
  return ctx;
}

export function drawablePaint(data: CanvasData, which: string): CanvasPaint | null {
  var paint = data.state[which]! as CanvasPaint;
  if (paint.kind === 'gradient') {
    var gradient = GRADIENT_DATA.get(paint.gradient as object);
    if (gradient === undefined) return null;
    return { kind: 'gradient', gradient: gradient };
  }
  if (paint.kind === 'pattern') {
    var pattern = PATTERN_DATA.get(paint.pattern as object) as
      | {
          image: unknown;
          data: ImageSourceData | null;
          matrix: number[] | null;
          repetition: string;
        }
      | undefined;
    if (pattern === undefined) return null;
    var source: ImageSourceData | null = null;
    if (pattern.image !== null) source = snapshotSource(pattern.image);
    else source = pattern.data;
    if (source === null) return null;
    var sampleInverse: number[] | null | undefined = null;
    if (pattern.matrix === null) {
      sampleInverse = undefined;
    } else {
      sampleInverse = matInverse(pattern.matrix);
    }
    return {
      kind: 'pattern',
      pattern: { source: source, repetition: pattern.repetition, sampleInverse: sampleInverse },
    };
  }
  return paint;
}
