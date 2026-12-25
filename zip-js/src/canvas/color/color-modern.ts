import {
  colorHexDigit,
  parseAlphaComponent,
  parseNumberToken,
  parsePercentToken,
} from './color-base';
import type { ColorValue } from './color-base';
import {
  clampUnit,
  colorChannels,
  makeSrgbColor,
  parseColor,
  parseLightDark,
  resolveCurrentColor,
  splitTopLevelCommas,
  splitTopLevelWords,
  srgbChannelValue,
} from './color-parse';

export function parseMixComponent(part: string, element: unknown) {
  var words = splitTopLevelWords(part.trim());
  if (words.length === 0) return null;
  var percent = null;
  if (words.length > 1) {
    var last = words[words.length - 1]!;
    if (last.charAt(last.length - 1) === '%') {
      var number = Number(last.slice(0, -1));
      if (!isFinite(number) || number < 0 || number > 100) return null;
      percent = number;
      words.pop();
    }
  }
  var color = parseElementColor(words.join(' '), element);
  if (color === null) return null;
  return { color: colorChannels(color), percent: percent };
}

export function parseColorMix(text: string, element: unknown): ColorValue | null {
  var open = text.indexOf('(');
  var close = text.lastIndexOf(')');
  if (open < 0 || close !== text.length - 1) return null;
  var args = splitTopLevelCommas(text.slice(open + 1, close));
  if (args.length !== 3) return null;
  var space = args[0]!.trim().toLowerCase().replace(/\s+/g, ' ');
  if (space !== 'in srgb') return null;
  var first = parseMixComponent(args[1]!, element);
  var second = parseMixComponent(args[2]!, element);
  if (first === null || second === null) return null;
  var p1 = first.percent,
    p2 = second.percent;
  if (p1 === null && p2 === null) {
    p1 = 50;
    p2 = 50;
  } else if (p1 === null) p1 = 100 - (p2 as number);
  else if (p2 === null) p2 = 100 - p1;
  var sum = (p1 as number) + (p2 as number);
  if (sum <= 0) return null;
  var w1 = (p1 as number) / sum,
    w2 = (p2 as number) / sum;
  var c1 = first.color,
    c2 = second.color;
  var alpha = c1.a * w1 + c2.a * w2;
  var red = 0,
    green = 0,
    blue = 0;
  if (alpha > 0) {
    red = (c1.r * c1.a * w1 + c2.r * c2.a * w2) / alpha;
    green = (c1.g * c1.a * w1 + c2.g * c2.a * w2) / alpha;
    blue = (c1.b * c1.a * w1 + c2.b * c2.a * w2) / alpha;
  }
  return makeSrgbColor(red, green, blue, alpha);
}

export function parseRelativeChannel(
  token: string,
  channels: { r: number; g: number; b: number; a: number },
): number | null {
  var lower = token.toLowerCase();
  if (lower === 'r') return channels.r;
  if (lower === 'g') return channels.g;
  if (lower === 'b') return channels.b;
  if (lower === 'alpha') return channels.a;
  if (token === '/') return null;
  var value = srgbChannelValue(token);
  return value === null ? null : value;
}

export function parseRelativeColor(text: string, element: unknown): ColorValue | null {
  var open = text.indexOf('(');
  var close = text.lastIndexOf(')');
  if (open <= 0 || close !== text.length - 1) return null;
  var name = text.slice(0, open).trim().toLowerCase();
  if (name !== 'rgb' && name !== 'color') return null;
  var words = splitTopLevelWords(text.slice(open + 1, close));
  if (words.length < 2 || words[0]!.toLowerCase() !== 'from') return null;
  var origin = parseElementColor(words[1]!, element);
  if (origin === null) return null;
  var channels = colorChannels(origin);
  var rest: string[];
  if (name === 'rgb') {
    rest = words.slice(2);
  } else {
    if (words.length < 3 || words[2]!.toLowerCase() !== 'srgb') return null;
    rest = words.slice(3);
  }
  if (rest.length < 3) return null;
  var red = parseRelativeChannel(rest[0]!, channels);
  var green = parseRelativeChannel(rest[1]!, channels);
  var blue = parseRelativeChannel(rest[2]!, channels);
  if (red === null || green === null || blue === null) return null;
  var alpha: number | null = channels.a;
  if (rest.length > 3) {
    if (rest[3]! !== '/' || rest.length < 5) return null;
    alpha = parseRelativeChannel(rest[4]!, channels);
    if (alpha === null) return null;
  }
  return makeSrgbColor(red, green, blue, alpha as number);
}

// Parses a color string against an element. Returns null when invalid.
export function parseElementColor(text: unknown, element: unknown): ColorValue | null {
  if (typeof text !== 'string') return null;
  var trimmed = text.trim();
  if (/^light-dark\s*\(/i.test(trimmed)) return parseLightDark(trimmed, element);
  if (/^color-mix\s*\(/i.test(trimmed)) return parseColorMix(trimmed, element);
  if (/^(?:rgb|color)\s*\(\s*from\b/i.test(trimmed)) return parseRelativeColor(trimmed, element);
  var color = parseColor(trimmed);
  if (color === null) return null;
  if ((color as { current?: boolean }).current) return resolveCurrentColor(element);
  return color;
}

// The CSS color syntax that the input color state and the computed style use.
//
// A parsed color is { space: 'srgb' | 'display-p3', r, g, b, a } with the
// channels of its space. The values stay unbounded for `color(display-p3 ...)`
// until a conversion or a serialization clamps them.

export var ZIP_SRGB_TO_XYZ = [
  [0.41239079926595934, 0.357584339383878, 0.1804807884018343],
  [0.21263900587151027, 0.715168678767756, 0.07219231536073371],
  [0.01933081871559182, 0.11919477979462598, 0.9505321522496607],
];

export var ZIP_XYZ_TO_SRGB = [
  [3.2409699419045226, -1.537383177570094, -0.4986107602930034],
  [-0.9692436362808796, 1.8759675015077202, 0.04155505740717559],
  [0.05563007969699366, -0.20397695888897652, 1.0569715142428786],
];

export var ZIP_P3_TO_XYZ = [
  [0.4865709486482162, 0.26566769316909306, 0.1982172852343625],
  [0.2289745640697488, 0.6917385218365064, 0.079286914093745],
  [0.0, 0.04511338185890264, 1.043944368900976],
];

export var ZIP_XYZ_TO_P3 = [
  [2.493496911941425, -0.9313836179191239, -0.40271078445071684],
  [-0.8294889695615747, 1.7646640603183463, 0.023624685841943577],
  [0.03584583024378447, -0.07617238926804182, 0.9568845240076872],
];

export interface ZipColor {
  space?: string;
  r: number;
  g: number;
  b: number;
  a: number;
}

export function zipMulMatrix(matrix: number[][], vector: number[]): number[] {
  return [
    matrix[0]![0]! * vector[0]! + matrix[0]![1]! * vector[1]! + matrix[0]![2]! * vector[2]!,
    matrix[1]![0]! * vector[0]! + matrix[1]![1]! * vector[1]! + matrix[1]![2]! * vector[2]!,
    matrix[2]![0]! * vector[0]! + matrix[2]![1]! * vector[1]! + matrix[2]![2]! * vector[2]!,
  ];
}

export function zipLinearize(channel: number): number {
  var sign = channel < 0 ? -1 : 1;
  var magnitude = Math.abs(channel);
  if (magnitude <= 0.04045) return channel / 12.92;
  return sign * Math.pow((magnitude + 0.055) / 1.055, 2.4);
}

export function zipDelinearize(channel: number): number {
  if (channel <= 0.0031308) return 12.92 * channel;
  return 1.055 * Math.pow(channel, 1 / 2.4) - 0.055;
}

// Converts a parsed color to `srgb` or `display-p3`.
export function zipColorInSpace(color: ZipColor, space: string): ZipColor {
  var source = color.space === 'display-p3' ? 'display-p3' : 'srgb';
  var alpha = color.a === undefined ? 1 : color.a;
  if (source === space) {
    return { r: color.r, g: color.g, b: color.b, a: alpha };
  }
  var linear = [zipLinearize(color.r), zipLinearize(color.g), zipLinearize(color.b)];
  if (source === 'srgb') {
    var xyz = zipMulMatrix(ZIP_SRGB_TO_XYZ, linear);
    var wide = zipMulMatrix(ZIP_XYZ_TO_P3, xyz);
    return {
      r: zipClampChannel(zipDelinearize(wide[0]!), 0, 1),
      g: zipClampChannel(zipDelinearize(wide[1]!), 0, 1),
      b: zipClampChannel(zipDelinearize(wide[2]!), 0, 1),
      a: alpha,
    };
  }
  var xyzWide = zipMulMatrix(ZIP_P3_TO_XYZ, linear);
  var narrow = zipMulMatrix(ZIP_XYZ_TO_SRGB, xyzWide);
  return {
    r: zipDelinearize(narrow[0]!),
    g: zipDelinearize(narrow[1]!),
    b: zipDelinearize(narrow[2]!),
    a: alpha,
  };
}

export function zipAmountText(value: unknown): string {
  if (typeof value !== 'number' || !isFinite(value)) return '0';
  var rounded = Math.round(value * 1000000) / 1000000;
  if (rounded === 0) rounded = 0;
  return String(rounded);
}

export function zipQuantizedAlpha(alpha: number): number {
  if (typeof alpha !== 'number' || !isFinite(alpha)) alpha = 0;
  if (alpha < 0) alpha = 0;
  if (alpha > 1) alpha = 1;
  return Math.round(alpha * 255) / 255;
}

export function zipByteText(unit: number): string {
  var byte = Math.round(clampUnit(unit) * 255);
  if (byte < 0) byte = 0;
  if (byte > 255) byte = 255;
  var text = byte.toString(16);
  return text.length === 1 ? '0' + text : text;
}

// Formats a parsed color for an input value or a computed style.
//
// `space` is `limited-srgb` or `display-p3`. Without `withAlpha` the alpha
// channel is dropped, and a `limited-srgb` value becomes a simple color.
// `forceColor` keeps the `color()` notation even without alpha.
export function zipFormatColor(
  color: ZipColor | null | undefined,
  space: string,
  withAlpha: boolean,
  forceColor: boolean,
): string {
  var alpha = color !== null && color !== undefined && typeof color.a === 'number' ? color.a : 1;
  if (!isFinite(alpha)) alpha = 0;
  if (alpha < 0) alpha = 0;
  if (alpha > 1) alpha = 1;
  if (!withAlpha) alpha = 1;
  var target = space === 'display-p3' ? 'display-p3' : 'srgb';
  var converted =
    color !== null && color !== undefined
      ? zipColorInSpace(color, target)
      : { r: 0, g: 0, b: 0, a: 1 };
  if (target === 'srgb' && !forceColor && !withAlpha) {
    return '#' + zipByteText(converted.r) + zipByteText(converted.g) + zipByteText(converted.b);
  }
  if (target === 'srgb') {
    converted.r = clampUnit(converted.r);
    converted.g = clampUnit(converted.g);
    converted.b = clampUnit(converted.b);
  }
  var text =
    'color(' +
    target +
    ' ' +
    zipAmountText(converted.r) +
    ' ' +
    zipAmountText(converted.g) +
    ' ' +
    zipAmountText(converted.b);
  if (alpha < 1) text += ' / ' + zipAmountText(zipQuantizedAlpha(alpha));
  return text + ')';
}

export function zipTrimCss(text: unknown): string {
  return String(text).replace(/^[\t\n\f\r ]+|[\t\n\f\r ]+$/g, '');
}

export function zipSlashSpaced(text: unknown): string {
  return String(text).replace(/\//g, ' / ');
}

export function zipHexUnits(
  body: string,
): { r: number; g: number; b: number; a: number; space?: string } | null {
  var length = body.length;
  if (length !== 3 && length !== 4 && length !== 6 && length !== 8) return null;
  for (var index = 0; index < length; index++) {
    if (colorHexDigit(body.charCodeAt(index)) < 0) return null;
  }
  if (length <= 4) {
    return {
      r: (colorHexDigit(body.charCodeAt(0)) * 17) / 255,
      g: (colorHexDigit(body.charCodeAt(1)) * 17) / 255,
      b: (colorHexDigit(body.charCodeAt(2)) * 17) / 255,
      a: length === 4 ? (colorHexDigit(body.charCodeAt(3)) * 17) / 255 : 1,
    };
  }
  return {
    r: (colorHexDigit(body.charCodeAt(0)) * 16 + colorHexDigit(body.charCodeAt(1))) / 255,
    g: (colorHexDigit(body.charCodeAt(2)) * 16 + colorHexDigit(body.charCodeAt(3))) / 255,
    b: (colorHexDigit(body.charCodeAt(4)) * 16 + colorHexDigit(body.charCodeAt(5))) / 255,
    a:
      length === 8
        ? (colorHexDigit(body.charCodeAt(6)) * 16 + colorHexDigit(body.charCodeAt(7))) / 255
        : 1,
  };
}

export function zipClampChannel(value: number, low: number, high: number): number {
  if (!(value > low)) return low;
  if (value > high) return high;
  return value;
}

export function zipRgbTokenValue(token: string): number | null {
  if (token === 'none') return 0;
  var percent = parsePercentToken(token);
  if (percent !== null) return (percent / 100) * 255;
  return parseNumberToken(token);
}

export function zipPercentAmount(token: string): number | null {
  if (token === 'none') return 0;
  var percent = parsePercentToken(token);
  if (percent !== null) return percent;
  return parseNumberToken(token);
}

export function zipColorChannelToken(token: string): number | null {
  if (token === 'none') return 0;
  var percent = parsePercentToken(token);
  if (percent !== null) return percent / 100;
  return parseNumberToken(token);
}

export function zipAbsoluteAlpha(token: string | null | undefined): number | null {
  if (token === null || token === undefined) return 1;
  var value = parseAlphaComponent(token);
  if (value === null || value !== value) return null;
  return zipClampChannel(value, 0, 1);
}

// Splits a list of words at a single `/` and returns the channels and alpha.
export function zipSplitColorSlash(
  words: string[],
): { channels: string[]; alpha: string | null } | null {
  var slash = -1;
  for (var index = 0; index < words.length; index++) {
    if (words[index]! === '/') {
      if (slash >= 0) return null;
      slash = index;
    }
  }
  if (slash < 0) return { channels: words, alpha: null };
  var alpha = words.slice(slash + 1);
  if (alpha.length !== 1) return null;
  return { channels: words.slice(0, slash), alpha: alpha[0]! };
}

export function zipRelativeAlphaToken(token: string, baseAlpha: number): number | null {
  var lower = String(token).toLowerCase();
  if (lower === 'alpha') return baseAlpha;
  return parseAlphaComponent(lower);
}

export function zipRelativeChannelToken(
  token: string,
  channels: { r: number; g: number; b: number; a: number },
): number | null {
  var lower = String(token).toLowerCase();
  if (lower === 'r') return channels.r;
  if (lower === 'g') return channels.g;
  if (lower === 'b') return channels.b;
  if (lower === 'alpha') return channels.a;
  return zipColorChannelToken(lower);
}
