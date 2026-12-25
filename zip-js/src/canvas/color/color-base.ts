import type { ImageSourceData } from './canvas-state';
import { Pen } from './effects-pen';
import { CanvasFilter } from './filter-layer';

// Shared types of the canvas bundle.
export interface ColorValue {
  r: number;
  g: number;
  b: number;
  a: number;
  current?: boolean;
  srgb?: { r: number; g: number; b: number };
}

export interface CanvasOwner {
  __zipOffscreen?: boolean;
  getAttribute(name: string): string | null;
  getAttributeNS?(namespace: string, name: string): string | null;
  ownerDocument?: { baseURI?: string; [key: string]: unknown };
  localName?: string;
  getContext?: (...args: unknown[]) => unknown;
  [key: string]: unknown;
}

export interface CanvasState {
  fill: CanvasPaint;
  stroke: CanvasPaint;
  lineWidth: number;
  lineCap: string;
  lineJoin: string;
  miterLimit: number;
  lineDash: number[];
  lineDashOffset: number;
  font: string;
  textAlign: string;
  textBaseline: string;
  direction: string;
  globalAlpha: number;
  globalCompositeOperation: string;
  shadowColor: string;
  shadowColorValue: ColorValue;
  shadowBlur: number;
  shadowOffsetX: number;
  shadowOffsetY: number;
  filter: string | CanvasFilter;
  imageSmoothingEnabled: boolean;
  imageSmoothingQuality: string;
  letterSpacing: string;
  wordSpacing: string;
  fontKerning: string;
  fontStretch: string;
  fontVariantCaps: string;
  textRendering: string;
  lang: string;
  [key: string]: unknown;
}

export interface CanvasPaint {
  kind: string;
  color?: ColorValue;
  gradient?: unknown;
  pattern?: unknown;
}

export interface DrawablePattern {
  source: ImageSourceData;
  repetition: string;
  sampleInverse: number[] | null | undefined;
}

export interface SurfaceData {
  width: number;
  height: number;
  data: Uint8ClampedArray;
  invalid?: boolean;
  tainted?: boolean;
  clean?: boolean;
}

export interface SubPath {
  closed: boolean;
  pts: number[];
  start?: number[];
  startUser?: number[] | null;
}

export interface SaveEntry {
  state: CanvasState;
  matrix: number[];
  clip: Uint8Array | null;
}

export interface LayerEntry {
  state: CanvasState;
  saveDepth: number;
}

export interface ContextSettings {
  alpha: boolean;
  colorSpace: string;
  desynchronized: boolean;
  willReadFrequently: boolean;
  colorType: string;
  toneMapping: string;
}

export interface CanvasData {
  owner: CanvasOwner;
  alpha: boolean;
  state: CanvasState;
  matrix: number[];
  clip: Uint8Array | null;
  surface: SurfaceData;
  pen: Pen;
  stack: SaveEntry[];
  layer: LayerEntry | null;
  settings?: ContextSettings;
}

export interface CanvasContextLike {
  __zipData?: CanvasData;
  [key: string]: unknown;
}

// CSS color parsing and serialization for the canvas module.
//
// The parser covers the syntaxes a canvas test uses: named colors, hex with
// three, four, six or eight digits, rgb()/rgba(), hsl()/hsla() and hwb(). A
// color is { r, g, b, a } with r, g, b in 0..255 and a in 0..1. A value the
// parser does not know answers null, and `currentcolor` answers the marker
// { current: true } so the caller can resolve it against the element.

export var NAMED_COLORS = {
  aliceblue: 'f0f8ff',
  antiquewhite: 'faebd7',
  aqua: '00ffff',
  aquamarine: '7fffd4',
  azure: 'f0ffff',
  beige: 'f5f5dc',
  bisque: 'ffe4c4',
  black: '000000',
  blanchedalmond: 'ffebcd',
  blue: '0000ff',
  blueviolet: '8a2be2',
  brown: 'a52a2a',
  burlywood: 'deb887',
  cadetblue: '5f9ea0',
  chartreuse: '7fff00',
  chocolate: 'd2691e',
  coral: 'ff7f50',
  cornflowerblue: '6495ed',
  cornsilk: 'fff8dc',
  crimson: 'dc143c',
  cyan: '00ffff',
  darkblue: '00008b',
  darkcyan: '008b8b',
  darkgoldenrod: 'b8860b',
  darkgray: 'a9a9a9',
  darkgreen: '006400',
  darkgrey: 'a9a9a9',
  darkkhaki: 'bdb76b',
  darkmagenta: '8b008b',
  darkolivegreen: '556b2f',
  darkorange: 'ff8c00',
  darkorchid: '9932cc',
  darkred: '8b0000',
  darksalmon: 'e9967a',
  darkseagreen: '8fbc8f',
  darkslateblue: '483d8b',
  darkslategray: '2f4f4f',
  darkslategrey: '2f4f4f',
  darkturquoise: '00ced1',
  darkviolet: '9400d3',
  deeppink: 'ff1493',
  deepskyblue: '00bfff',
  dimgray: '696969',
  dimgrey: '696969',
  dodgerblue: '1e90ff',
  firebrick: 'b22222',
  floralwhite: 'fffaf0',
  forestgreen: '228b22',
  fuchsia: 'ff00ff',
  gainsboro: 'dcdcdc',
  ghostwhite: 'f8f8ff',
  gold: 'ffd700',
  goldenrod: 'daa520',
  gray: '808080',
  green: '008000',
  greenyellow: 'adff2f',
  grey: '808080',
  honeydew: 'f0fff0',
  hotpink: 'ff69b4',
  indianred: 'cd5c5c',
  indigo: '4b0082',
  ivory: 'fffff0',
  khaki: 'f0e68c',
  lavender: 'e6e6fa',
  lavenderblush: 'fff0f5',
  lawngreen: '7cfc00',
  lemonchiffon: 'fffacd',
  lightblue: 'add8e6',
  lightcoral: 'f08080',
  lightcyan: 'e0ffff',
  lightgoldenrodyellow: 'fafad2',
  lightgray: 'd3d3d3',
  lightgreen: '90ee90',
  lightgrey: 'd3d3d3',
  lightpink: 'ffb6c1',
  lightsalmon: 'ffa07a',
  lightseagreen: '20b2aa',
  lightskyblue: '87cefa',
  lightslategray: '778899',
  lightslategrey: '778899',
  lightsteelblue: 'b0c4de',
  lightyellow: 'ffffe0',
  lime: '00ff00',
  limegreen: '32cd32',
  linen: 'faf0e6',
  magenta: 'ff00ff',
  maroon: '800000',
  mediumaquamarine: '66cdaa',
  mediumblue: '0000cd',
  mediumorchid: 'ba55d3',
  mediumpurple: '9370db',
  mediumseagreen: '3cb371',
  mediumslateblue: '7b68ee',
  mediumspringgreen: '00fa9a',
  mediumturquoise: '48d1cc',
  mediumvioletred: 'c71585',
  midnightblue: '191970',
  mintcream: 'f5fffa',
  mistyrose: 'ffe4e1',
  moccasin: 'ffe4b5',
  navajowhite: 'ffdead',
  navy: '000080',
  oldlace: 'fdf5e6',
  olive: '808000',
  olivedrab: '6b8e23',
  orange: 'ffa500',
  orangered: 'ff4500',
  orchid: 'da70d6',
  palegoldenrod: 'eee8aa',
  palegreen: '98fb98',
  paleturquoise: 'afeeee',
  palevioletred: 'db7093',
  papayawhip: 'ffefd5',
  peachpuff: 'ffdab9',
  peru: 'cd853f',
  pink: 'ffc0cb',
  plum: 'dda0dd',
  powderblue: 'b0e0e6',
  purple: '800080',
  rebeccapurple: '663399',
  red: 'ff0000',
  rosybrown: 'bc8f8f',
  royalblue: '4169e1',
  saddlebrown: '8b4513',
  salmon: 'fa8072',
  sandybrown: 'f4a460',
  seagreen: '2e8b57',
  seashell: 'fff5ee',
  sienna: 'a0522d',
  silver: 'c0c0c0',
  skyblue: '87ceeb',
  slateblue: '6a5acd',
  slategray: '708090',
  slategrey: '708090',
  snow: 'fffafa',
  springgreen: '00ff7f',
  steelblue: '4682b4',
  tan: 'd2b48c',
  teal: '008080',
  thistle: 'd8bfd8',
  tomato: 'ff6347',
  turquoise: '40e0d0',
  violet: 'ee82ee',
  wheat: 'f5deb3',
  white: 'ffffff',
  whitesmoke: 'f5f5f5',
  yellow: 'ffff00',
  yellowgreen: '9acd32',
};

export function colorHexDigit(code: number): number {
  if (code >= 48 && code <= 57) return code - 48;
  if (code >= 97 && code <= 102) return code - 87;
  if (code >= 65 && code <= 70) return code - 55;
  return -1;
}

export function parseHexColor(text: string): ColorValue | null {
  var body = text.slice(1);
  var length = body.length;
  if (length !== 3 && length !== 4 && length !== 6 && length !== 8) return null;
  for (var i = 0; i < length; i++) {
    if (colorHexDigit(body.charCodeAt(i)) < 0) return null;
  }
  if (length <= 4) {
    var r = colorHexDigit(body.charCodeAt(0)) * 17;
    var g = colorHexDigit(body.charCodeAt(1)) * 17;
    var b = colorHexDigit(body.charCodeAt(2)) * 17;
    var a = length === 4 ? (colorHexDigit(body.charCodeAt(3)) * 17) / 255 : 1;
    return { r: r, g: g, b: b, a: a };
  }
  var red = colorHexDigit(body.charCodeAt(0)) * 16 + colorHexDigit(body.charCodeAt(1));
  var green = colorHexDigit(body.charCodeAt(2)) * 16 + colorHexDigit(body.charCodeAt(3));
  var blue = colorHexDigit(body.charCodeAt(4)) * 16 + colorHexDigit(body.charCodeAt(5));
  var alpha =
    length === 8
      ? (colorHexDigit(body.charCodeAt(6)) * 16 + colorHexDigit(body.charCodeAt(7))) / 255
      : 1;
  return { r: red, g: green, b: blue, a: alpha };
}

export var NUMBER_TOKEN = /^[+-]?(?:\d+(?:\.\d+)?|\.\d+)(?:e[+-]?\d+)?$/i;

export function parseNumberToken(token: string): number | null {
  if (!NUMBER_TOKEN.test(token)) return null;
  return Number(token);
}

export function parsePercentToken(token: string): number | null {
  if (token.length < 2 || token.charAt(token.length - 1) !== '%') return null;
  return parseNumberToken(token.slice(0, -1));
}

// Reads a component in 0..255: a percentage or a plain number. `none` is 0.
export function parseColorComponent(token: string): number | null {
  if (token === 'none') return 0;
  var percent = parsePercentToken(token);
  if (percent !== null) return (percent / 100) * 255;
  return parseNumberToken(token);
}

// Reads an alpha in 0..1: a percentage or a plain number. `none` is 0.
export function parseAlphaComponent(token: string): number | null {
  if (token === 'none') return 0;
  var percent = parsePercentToken(token);
  if (percent !== null) return percent / 100;
  return parseNumberToken(token);
}

export function parseAngleToken(token: string): number | null {
  if (token === 'none') return 0;
  var unit = '';
  if (token.slice(-3) === 'deg') unit = 'deg';
  else if (token.slice(-4) === 'grad') unit = 'grad';
  else if (token.slice(-3) === 'rad') unit = 'rad';
  else if (token.slice(-4) === 'turn') unit = 'turn';
  var number =
    unit === '' ? parseNumberToken(token) : parseNumberToken(token.slice(0, -unit.length));
  if (number === null) return null;
  if (unit === 'deg') return number;
  if (unit === 'grad') return number * 0.9;
  if (unit === 'rad') return (number * 180) / Math.PI;
  if (unit === 'turn') return number * 360;
  return number;
}

// Splits the inside of a function into its components and its alpha part.
// `legacy` is true when a comma separates the arguments.
export interface ColorArguments {
  parts: string[];
  alpha: string | null;
  legacy: boolean;
}

export function splitColorArguments(inner: string): ColorArguments | null {
  var text = inner.trim();
  if (text === '') return null;
  if (text.indexOf(',') >= 0) {
    if (text.indexOf('/') >= 0) return null;
    var pieces = text.split(',');
    if (pieces.length !== 3 && pieces.length !== 4) return null;
    var parts: string[] = [];
    for (var i = 0; i < pieces.length; i++) {
      var piece = pieces[i]!.trim();
      if (piece === '' || /\s/.test(piece)) return null;
      parts.push(piece);
    }
    return {
      parts: parts.slice(0, 3),
      alpha: parts.length === 4 ? parts[3]! : null,
      legacy: true,
    };
  }
  var slash = text.indexOf('/');
  if (slash >= 0) {
    if (text.indexOf('/', slash + 1) >= 0) return null;
    var alpha = text.slice(slash + 1).trim();
    var front = text.slice(0, slash).trim();
    if (alpha === '' || /\s/.test(alpha)) return null;
    var tokens = front.split(/\s+/);
    if (tokens.length !== 3) return null;
    return { parts: tokens, alpha: alpha, legacy: false };
  }
  var spaced = text.split(/\s+/);
  if (spaced.length !== 3) return null;
  return { parts: spaced, alpha: null, legacy: false };
}
