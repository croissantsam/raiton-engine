import { NAMED_COLORS, parseAngleToken } from './color-base';
import {
  zipAbsoluteAlpha,
  zipClampChannel,
  zipColorChannelToken,
  zipColorInSpace,
  zipHexUnits,
  zipPercentAmount,
  zipRelativeAlphaToken,
  zipRelativeChannelToken,
  zipRgbTokenValue,
  zipSlashSpaced,
  zipSplitColorSlash,
  zipTrimCss,
} from './color-modern';
import type { ZipColor } from './color-modern';
import { SYSTEM_COLORS, hslToRgb, splitTopLevelWords } from './color-parse';
import { mathValueKind } from '../../style/js/values/core/math-canonical';
import { evaluateMathNumberText } from '../../style/js/values/core/zoom-value';

export function zipParseColorFunction(inner: string, element: unknown): ZipColor | null {
  var words = splitTopLevelWords(zipSlashSpaced(zipTrimCss(inner)));
  if (words.length >= 2 && words[0]!.toLowerCase() === 'from') {
    var origin = zipParseColorValue(words[1]!, element);
    if (origin === null) return null;
    if (words.length < 4) return null;
    var spaceName = words[2]!.toLowerCase();
    if (spaceName !== 'srgb' && spaceName !== 'display-p3') return null;
    var split = zipSplitColorSlash(words.slice(3));
    if (split === null || split.channels.length !== 3) return null;
    var converted = zipColorInSpace(origin, spaceName);
    var channels = {
      r: converted.r,
      g: converted.g,
      b: converted.b,
      a: origin.a === undefined ? 1 : origin.a,
    };
    var r = zipRelativeChannelToken(split.channels[0]!, channels);
    var g = zipRelativeChannelToken(split.channels[1]!, channels);
    var b = zipRelativeChannelToken(split.channels[2]!, channels);
    if (r === null || g === null || b === null) return null;
    var colorAlpha: number | null = channels.a;
    if (split.alpha !== null) {
      colorAlpha = zipRelativeAlphaToken(split.alpha, channels.a);
      if (colorAlpha === null) return null;
    }
    return {
      space: spaceName,
      r: r,
      g: g,
      b: b,
      a: zipClampChannel(colorAlpha as number, 0, 1),
    };
  }
  var spaceName2 = words[0]! === undefined ? '' : words[0]!.toLowerCase();
  if (spaceName2 !== 'srgb' && spaceName2 !== 'display-p3') return null;
  var split2 = zipSplitColorSlash(words.slice(1));
  if (split2 === null || split2.channels.length !== 3) return null;
  var red = zipColorChannelToken(split2.channels[0]!);
  var green = zipColorChannelToken(split2.channels[1]!);
  var blue = zipColorChannelToken(split2.channels[2]!);
  if (red === null || green === null || blue === null) return null;
  var alpha = zipAbsoluteAlpha(split2.alpha);
  if (alpha === null) return null;
  return { space: spaceName2, r: red, g: green, b: blue, a: alpha };
}

export function zipParseRelativeRgb(origin: ZipColor, rest: string[]): ZipColor | null {
  var split = zipSplitColorSlash(rest);
  if (split === null || split.channels.length !== 3) return null;
  var srgb = zipColorInSpace(origin, 'srgb');
  var channels = {
    r: srgb.r * 255,
    g: srgb.g * 255,
    b: srgb.b * 255,
    a: origin.a === undefined ? 1 : origin.a,
  };
  var values: number[] = [];
  for (var index = 0; index < 3; index++) {
    var token = String(split.channels[index]!).toLowerCase();
    if (token === 'r') values.push(channels.r);
    else if (token === 'g') values.push(channels.g);
    else if (token === 'b') values.push(channels.b);
    else if (token.indexOf('(') !== -1) {
      var substituted = token.replace(/\b([rgb])\b/gi, function (match, name: string) {
        var key = name.toLowerCase();
        if (key === 'r') return String(channels.r);
        if (key === 'g') return String(channels.g);
        return String(channels.b);
      });
      var mathKind = mathValueKind(substituted);
      if (mathKind !== 'number' && mathKind !== 'percentage' && mathKind !== 'mixed') {
        return null;
      }
      var mathValue = evaluateMathNumberText(substituted, { fontSize: 16 });
      if (mathValue === null || !isFinite(mathValue)) return null;
      if (mathKind === 'percentage' || mathKind === 'mixed') mathValue *= 2.55;
      values.push(mathValue);
    } else {
      var value = zipRgbTokenValue(token);
      if (value === null) return null;
      values.push(value);
    }
  }
  var alpha: number | null = channels.a;
  if (split.alpha !== null) {
    alpha = zipRelativeAlphaToken(split.alpha, channels.a);
    if (alpha === null) return null;
  }
  return {
    space: 'srgb',
    r: zipClampChannel(values[0]!, 0, 255) / 255,
    g: zipClampChannel(values[1]!, 0, 255) / 255,
    b: zipClampChannel(values[2]!, 0, 255) / 255,
    a: zipClampChannel(alpha as number, 0, 1),
  };
}

function hasTopLevelComma(text: string): boolean {
  var depth = 0;
  for (var index = 0; index < text.length; index++) {
    var ch = text.charAt(index);
    if (ch === '(') depth++;
    else if (ch === ')' && depth > 0) depth--;
    else if (ch === ',' && depth === 0) return true;
  }
  return false;
}

export function zipParseRgbFunction(inner: string, element: unknown): ZipColor | null {
  var text = zipTrimCss(inner);
  if (text === '') return null;
  if (hasTopLevelComma(text)) {
    if (text.indexOf('/') >= 0) return null;
    if (/^from\b/i.test(text)) return null;
    var pieces = text.split(',');
    if (pieces.length !== 3 && pieces.length !== 4) return null;
    var parts: string[] = [];
    var percentCount = 0;
    for (var index = 0; index < pieces.length; index++) {
      var piece = zipTrimCss(pieces[index]!);
      if (piece === '' || /\s/.test(piece)) return null;
      if (piece === 'none') return null;
      if (index < 3) {
        var lower = piece.toLowerCase();
        if (lower.charAt(lower.length - 1) === '%') percentCount++;
        parts.push(piece);
      }
    }
    if (percentCount !== 0 && percentCount !== 3) return null;
    var components: number[] = [];
    for (var channel = 0; channel < 3; channel++) {
      var value = zipRgbTokenValue(parts[channel]!.toLowerCase());
      if (value === null) return null;
      components.push(zipClampChannel(value, 0, 255) / 255);
    }
    var alpha: number | null = 1;
    if (pieces.length === 4) {
      alpha = zipAbsoluteAlpha(zipTrimCss(pieces[3]!).toLowerCase());
      if (alpha === null) return null;
    }
    return {
      space: 'srgb',
      r: components[0]!,
      g: components[1]!,
      b: components[2]!,
      a: alpha as number,
    };
  }
  var words = splitTopLevelWords(zipSlashSpaced(text));
  if (words.length >= 2 && words[0]!.toLowerCase() === 'from') {
    var origin = zipParseColorValue(words[1]!, element);
    if (origin === null) return null;
    return zipParseRelativeRgb(origin, words.slice(2));
  }
  var split = zipSplitColorSlash(words);
  if (split === null || split.channels.length !== 3) return null;
  var values: number[] = [];
  for (var at = 0; at < 3; at++) {
    var parsed = zipRgbTokenValue(String(split.channels[at]!).toLowerCase());
    if (parsed === null) return null;
    values.push(zipClampChannel(parsed, 0, 255) / 255);
  }
  var alpha2 = zipAbsoluteAlpha(split.alpha === null ? null : String(split.alpha).toLowerCase());
  if (alpha2 === null) return null;
  return { space: 'srgb', r: values[0]!, g: values[1]!, b: values[2]!, a: alpha2 };
}

export function zipParseHslFunction(inner: string, element: unknown): ZipColor | null {
  var text = zipTrimCss(inner);
  if (text === '') return null;
  if (/^from\b/i.test(text)) return null;
  var hueToken: string, saturationToken: string, lightnessToken: string;
  var alphaToken: string | null = null;
  if (hasTopLevelComma(text)) {
    if (text.indexOf('/') >= 0) return null;
    var pieces = text.split(',');
    if (pieces.length !== 3 && pieces.length !== 4) return null;
    var clean: string[] = [];
    for (var index = 0; index < pieces.length; index++) {
      var piece = zipTrimCss(pieces[index]!);
      if (piece === '' || /\s/.test(piece)) return null;
      clean.push(piece.toLowerCase());
    }
    hueToken = clean[0]!;
    saturationToken = clean[1]!;
    lightnessToken = clean[2]!;
    alphaToken = clean.length === 4 ? clean[3]! : null;
  } else {
    var words = splitTopLevelWords(zipSlashSpaced(text));
    var split = zipSplitColorSlash(words);
    if (split === null || split.channels.length !== 3) return null;
    hueToken = String(split.channels[0]!).toLowerCase();
    saturationToken = String(split.channels[1]!).toLowerCase();
    lightnessToken = String(split.channels[2]!).toLowerCase();
    alphaToken = split.alpha === null ? null : String(split.alpha).toLowerCase();
  }
  var hue = parseAngleToken(hueToken);
  var saturation = zipPercentAmount(saturationToken);
  var lightness = zipPercentAmount(lightnessToken);
  if (hue === null || saturation === null || lightness === null) return null;
  var alpha = zipAbsoluteAlpha(alphaToken);
  if (alpha === null) return null;
  var rgb = hslToRgb(
    isFinite(hue) ? hue : 0,
    zipClampChannel(saturation, 0, 100) / 100,
    zipClampChannel(lightness, 0, 100) / 100,
  );
  return {
    space: 'srgb',
    r: zipClampChannel(rgb.r / 255, 0, 1),
    g: zipClampChannel(rgb.g / 255, 0, 1),
    b: zipClampChannel(rgb.b / 255, 0, 1),
    a: alpha,
  };
}

export function zipParseHwbFunction(inner: string): ZipColor | null {
  var text = zipTrimCss(inner);
  if (text === '' || text.indexOf(',') >= 0) return null;
  if (/^from\b/i.test(text)) return null;
  var words = splitTopLevelWords(zipSlashSpaced(text));
  var split = zipSplitColorSlash(words);
  if (split === null || split.channels.length !== 3) return null;
  var hue = parseAngleToken(String(split.channels[0]!).toLowerCase());
  var whiteness = zipPercentAmount(String(split.channels[1]!).toLowerCase());
  var blackness = zipPercentAmount(String(split.channels[2]!).toLowerCase());
  if (hue === null || whiteness === null || blackness === null) return null;
  var alpha = zipAbsoluteAlpha(split.alpha === null ? null : String(split.alpha).toLowerCase());
  if (alpha === null) return null;
  var white = zipClampChannel(whiteness, 0, 100) / 100;
  var black = zipClampChannel(blackness, 0, 100) / 100;
  var red: number, green: number, blue: number;
  if (white + black >= 1) {
    var grey = white / (white + black);
    red = grey;
    green = grey;
    blue = grey;
  } else {
    var pure = hslToRgb(isFinite(hue) ? hue : 0, 1, 0.5);
    var factor = 1 - white - black;
    red = (pure.r / 255) * factor + white;
    green = (pure.g / 255) * factor + white;
    blue = (pure.b / 255) * factor + white;
  }
  return { space: 'srgb', r: red, g: green, b: blue, a: alpha };
}

export function zipParseColorValue(input: unknown, element: unknown): ZipColor | null {
  if (typeof input !== 'string') return null;
  var body = zipTrimCss(input);
  if (body === '') return null;
  var lower = body.toLowerCase();
  if (lower === 'transparent') {
    return { space: 'srgb', r: 0, g: 0, b: 0, a: 0 };
  }
  if (lower === 'currentcolor') {
    return { space: 'srgb', r: 0, g: 0, b: 0, a: 1 };
  }
  if (body.charAt(0) === '#') {
    var units = zipHexUnits(body.slice(1).toLowerCase());
    if (units === null) return null;
    units.space = 'srgb';
    return units;
  }
  var open = body.indexOf('(');
  if (open > 0 && body.charAt(body.length - 1) === ')') {
    var name = lower.slice(0, open).trim();
    var inner = body.slice(open + 1, -1);
    if (name === 'rgb' || name === 'rgba') return zipParseRgbFunction(inner, element);
    if (name === 'hsl' || name === 'hsla') return zipParseHslFunction(inner, element);
    if (name === 'hwb') return zipParseHwbFunction(inner);
    if (name === 'color') return zipParseColorFunction(inner, element);
    return null;
  }
  var hex = (NAMED_COLORS as Record<string, string | undefined>)[lower]!;
  if (typeof hex === 'string') {
    var named = zipHexUnits(hex);
    if (named === null) return null;
    named.space = 'srgb';
    return named;
  }
  var system = (SYSTEM_COLORS as Record<string, number[] | undefined>)[lower]!;
  if (system !== undefined) {
    return {
      space: 'srgb',
      r: system[0]! / 255,
      g: system[1]! / 255,
      b: system[2]! / 255,
      a: 1,
    };
  }
  return null;
}

// Geometry, rasterization, compositing and paint evaluation for the canvas.

export var TWO_PI = Math.PI * 2;

export function matIdentity(): number[] {
  return [1, 0, 0, 1, 0, 0];
}

export function matMultiply(m: number[], n: number[]): number[] {
  return [
    m[0]! * n[0]! + m[2]! * n[1]!,
    m[1]! * n[0]! + m[3]! * n[1]!,
    m[0]! * n[2]! + m[2]! * n[3]!,
    m[1]! * n[2]! + m[3]! * n[3]!,
    m[0]! * n[4]! + m[2]! * n[5]! + m[4]!,
    m[1]! * n[4]! + m[3]! * n[5]! + m[5]!,
  ];
}

export function matApply(m: number[], x: number, y: number): number[] {
  var rx = m[0]! * x + m[2]! * y + m[4]!;
  var ry = m[1]! * x + m[3]! * y + m[5]!;
  if (rx > 1e300) rx = 1e300;
  else if (rx < -1e300) rx = -1e300;
  if (ry > 1e300) ry = 1e300;
  else if (ry < -1e300) ry = -1e300;
  return [rx, ry];
}

export function matInverse(m: number[]): number[] | null {
  var det = m[0]! * m[3]! - m[1]! * m[2]!;
  if (!isFinite(det) || det === 0) return null;
  var inv = 1 / det;
  return [
    m[3]! * inv,
    -m[1]! * inv,
    -m[2]! * inv,
    m[0]! * inv,
    (m[2]! * m[5]! - m[3]! * m[4]!) * inv,
    (m[1]! * m[4]! - m[0]! * m[5]!) * inv,
  ];
}

export function matScale(m: number[]): number {
  var det = Math.abs(m[0]! * m[3]! - m[1]! * m[2]!);
  return Math.sqrt(det);
}

export function pointDistance(ax: number, ay: number, bx: number, by: number): number {
  var dx = ax - bx,
    dy = ay - by;
  return Math.sqrt(dx * dx + dy * dy);
}

// Adds a quadratic Bézier curve to a list of points, as device coordinates.
export function appendQuadratic(
  pts: number[],
  x0: number,
  y0: number,
  cx: number,
  cy: number,
  x1: number,
  y1: number,
  matrix: number[] | null,
): number[] {
  var p0 = matrix ? matApply(matrix, x0, y0) : [x0, y0];
  var pc = matrix ? matApply(matrix, cx, cy) : [cx, cy];
  var p1 = matrix ? matApply(matrix, x1, y1) : [x1, y1];
  var length =
    pointDistance(p0[0]!, p0[1]!, pc[0]!, pc[1]!) + pointDistance(pc[0]!, pc[1]!, p1[0]!, p1[1]!);
  var steps = Math.max(4, Math.min(128, Math.ceil(length / 2)));
  for (var i = 1; i <= steps; i++) {
    var t = i / steps;
    var mt = 1 - t;
    var x = mt * mt * p0[0]! + 2 * mt * t * pc[0]! + t * t * p1[0]!;
    var y = mt * mt * p0[1]! + 2 * mt * t * pc[1]! + t * t * p1[1]!;
    pts.push(x, y);
  }
  return p1;
}

// Adds a cubic Bézier curve to a list of points, as device coordinates.
export function appendCubic(
  pts: number[],
  x0: number,
  y0: number,
  c1x: number,
  c1y: number,
  c2x: number,
  c2y: number,
  x1: number,
  y1: number,
  matrix: number[] | null,
): number[] {
  var p0 = matrix ? matApply(matrix, x0, y0) : [x0, y0];
  var c1 = matrix ? matApply(matrix, c1x, c1y) : [c1x, c1y];
  var c2 = matrix ? matApply(matrix, c2x, c2y) : [c2x, c2y];
  var p1 = matrix ? matApply(matrix, x1, y1) : [x1, y1];
  var length =
    pointDistance(p0[0]!, p0[1]!, c1[0]!, c1[1]!) +
    pointDistance(c1[0]!, c1[1]!, c2[0]!, c2[1]!) +
    pointDistance(c2[0]!, c2[1]!, p1[0]!, p1[1]!);
  var steps = Math.max(4, Math.min(128, Math.ceil(length / 2)));
  for (var i = 1; i <= steps; i++) {
    var t = i / steps;
    var mt = 1 - t;
    var a = mt * mt * mt,
      b = 3 * mt * mt * t,
      c = 3 * mt * t * t,
      d = t * t * t;
    pts.push(
      a * p0[0]! + b * c1[0]! + c * c2[0]! + d * p1[0]!,
      a * p0[1]! + b * c1[1]! + c * c2[1]! + d * p1[1]!,
    );
  }
  return p1;
}
