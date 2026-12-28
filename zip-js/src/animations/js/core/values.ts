import { host as zipHost } from 'zip:host';
import type { ColorValue, EvalFrame, NumericToken } from './types';
import { parseEasing } from './timing';

export var NAMED_COLORS: Record<string, number[]> = {
  black: [0, 0, 0],
  white: [255, 255, 255],
  red: [255, 0, 0],
  green: [0, 128, 0],
  blue: [0, 0, 255],
  yellow: [255, 255, 0],
  gray: [128, 128, 128],
  grey: [128, 128, 128],
  lime: [0, 255, 0],
  navy: [0, 0, 128],
  purple: [128, 0, 128],
  silver: [192, 192, 192],
  maroon: [128, 0, 0],
  olive: [128, 128, 0],
  teal: [0, 128, 128],
  orange: [255, 165, 0],
  aqua: [0, 255, 255],
  cyan: [0, 255, 255],
  fuchsia: [255, 0, 255],
  magenta: [255, 0, 255],
  transparent: [0, 0, 0, 0],
};

export function roundChannel(value: number): number {
  return Math.round(Math.min(255, Math.max(0, value)));
}

export function parseColorValue(text: unknown): ColorValue | null {
  var value = String(text || '')
    .trim()
    .toLowerCase();
  if (value === '') return null;
  if (Object.prototype.hasOwnProperty.call(NAMED_COLORS, value)) {
    var named = NAMED_COLORS[value]!;
    return { r: named[0]!, g: named[1]!, b: named[2]!, a: named.length > 3 ? named[3]! : 1 };
  }
  if (value.charAt(0) === '#') {
    var hex = value.slice(1);
    if (!/^[0-9a-f]+$/.test(hex)) return null;
    if (hex.length === 3 || hex.length === 4) {
      var a = hex.length === 4 ? parseInt(hex.charAt(3) + hex.charAt(3), 16) / 255 : 1;
      return {
        r: parseInt(hex.charAt(0) + hex.charAt(0), 16),
        g: parseInt(hex.charAt(1) + hex.charAt(1), 16),
        b: parseInt(hex.charAt(2) + hex.charAt(2), 16),
        a: a,
      };
    }
    if (hex.length === 6 || hex.length === 8) {
      var alpha = hex.length === 8 ? parseInt(hex.slice(6, 8), 16) / 255 : 1;
      return {
        r: parseInt(hex.slice(0, 2), 16),
        g: parseInt(hex.slice(2, 4), 16),
        b: parseInt(hex.slice(4, 6), 16),
        a: alpha,
      };
    }
    return null;
  }
  var match = /^rgba?\(([^()]*)\)$/.exec(value);
  if (match !== null) {
    var parts = match[1]!.split(',');
    if (parts.length !== 3 && parts.length !== 4) return null;
    var channels: number[] = [];
    for (var i = 0; i < 3; i++) {
      var part = parts[i]!.trim();
      var percent = part.slice(-1) === '%';
      var number = Number(percent ? part.slice(0, -1) : part);
      if (!isFinite(number)) return null;
      channels.push(percent ? number * 2.55 : number);
    }
    var alphaValue = 1;
    if (parts.length === 4) {
      var aText = parts[3]!.trim();
      alphaValue = Number(
        aText.slice(-1) === '%' ? (aText.slice(0, -1) as unknown as number) / 100 : aText,
      );
      if (!isFinite(alphaValue)) return null;
    }
    return { r: channels[0]!, g: channels[1]!, b: channels[2]!, a: alphaValue };
  }
  return null;
}

export function formatColorValue(color: ColorValue): string {
  var r = roundChannel(color.r);
  var g = roundChannel(color.g);
  var b = roundChannel(color.b);
  if (color.a === undefined || color.a >= 1) {
    return 'rgb(' + r + ', ' + g + ', ' + b + ')';
  }
  return 'rgba(' + r + ', ' + g + ', ' + b + ', ' + Number(color.a.toFixed(6)) + ')';
}

export function parseNumericValue(text: unknown): NumericToken | null {
  var match = /^([+-]?(?:\d+(?:\.\d+)?|\.\d+)(?:e[+-]?\d+)?)([a-z%]*)$/i.exec(String(text).trim());
  if (match === null) return null;
  var number = Number(match[1]);
  if (!isFinite(number)) return null;
  return { value: number, unit: match[2]!.toLowerCase() };
}

export function formatNumber(value: number): string {
  var rounded = Number(value.toFixed(6));
  if (Object.is(rounded, -0)) rounded = 0;
  return String(rounded);
}

export function splitList(text: unknown): string[] {
  var value = String(text).trim();
  if (value === '') return [];
  return value.split(/[\s,]+/).filter(function (part) {
    return part !== '';
  });
}

export var LENGTH_FACTORS: Record<string, number> = {
  px: 1,
  in: 96,
  cm: 96 / 2.54,
  mm: 96 / 25.4,
  q: 96 / 101.6,
  pt: 96 / 72,
  pc: 16,
  em: 16,
  rem: 16,
  ex: 8,
  ch: 8,
};
export var NONNEGATIVE: Record<string, boolean> = {
  r: true,
  rx: true,
  ry: true,
  width: true,
  height: true,
  'stroke-width': true,
  'path-length': true,
  'text-size-adjust': true,
};

export function toPxToken(token: NumericToken): NumericToken {
  if (token.unit === '' || token.unit === '%') return token;
  var factor = LENGTH_FACTORS[token.unit];
  if (factor === undefined) return token;
  return { value: token.value * factor, unit: 'px' };
}

export function parseNumericList(text: unknown): NumericToken[] | null {
  var parts = splitList(text);
  if (parts.length === 0) return null;
  var list: NumericToken[] = [];
  for (var i = 0; i < parts.length; i++) {
    var token = parseNumericValue(parts[i]!);
    if (token === null) return null;
    list.push(toPxToken(token));
  }
  return list;
}

export function gcd(a: number, b: number): number {
  while (b !== 0) {
    var t = b;
    b = a % b;
    a = t;
  }
  return a;
}

export function lcm(a: number, b: number): number {
  return (a / gcd(a, b)) * b;
}

export function addValues(fromText: string, toText: string, prop: string): string {
  if (prop === 'stroke-dasharray') return toText;
  var fromColor = parseColorValue(fromText);
  var toColor = parseColorValue(toText);
  if (fromColor !== null && toColor !== null) {
    return formatColorValue({
      r: fromColor.r + toColor.r,
      g: fromColor.g + toColor.g,
      b: fromColor.b + toColor.b,
      a: fromColor.a + toColor.a - 1,
    });
  }
  var fromNumber = parseNumericValue(fromText);
  var toNumber = parseNumericValue(toText);
  if (fromNumber !== null && toNumber !== null) {
    var a = toPxToken(fromNumber);
    var b = toPxToken(toNumber);
    return formatNumber(a.value + b.value) + (a.unit || b.unit);
  }
  return toText;
}

export function flipAt(fromText: string, toText: string, progress: number): string {
  return progress < 0.5 ? fromText : toText;
}

var FONT_STRETCH_PERCENT: Record<string, number> = {
  'ultra-condensed': 50,
  'extra-condensed': 62.5,
  condensed: 75,
  'semi-condensed': 87.5,
  normal: 100,
  'semi-expanded': 112.5,
  expanded: 125,
  'extra-expanded': 150,
  'ultra-expanded': 200,
};

function fontStretchPercent(text: string): number | null {
  var lower = text.trim().toLowerCase();
  if (FONT_STRETCH_PERCENT[lower] !== undefined) return FONT_STRETCH_PERCENT[lower]!;
  var match = /^([+-]?(?:\d+(?:\.\d+)?|\.\d+))%$/.exec(lower);
  if (match === null) return null;
  var value = Number(match[1]);
  return isFinite(value) ? value : null;
}

function shadowTokens(text: string): string[] {
  var tokens: string[] = [];
  var current = '';
  var depth = 0;
  var quote = '';
  for (var index = 0; index < text.length; index++) {
    var ch = text.charAt(index);
    if (quote !== '') {
      current += ch;
      if (ch === quote) quote = '';
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      current += ch;
      continue;
    }
    if (ch === '(') depth++;
    else if (ch === ')' && depth > 0) depth--;
    if (/\s/.test(ch) && depth === 0) {
      if (current !== '') tokens.push(current);
      current = '';
      continue;
    }
    current += ch;
  }
  if (current !== '') tokens.push(current);
  return tokens;
}

function interpolateShadow(fromText: string, toText: string, progress: number): string | null {
  var fromTokens = shadowTokens(fromText.trim());
  var toTokens = shadowTokens(toText.trim());
  if (fromTokens.length !== toTokens.length) return null;
  var fromColor: ColorValue | null = null;
  var toColor: ColorValue | null = null;
  var fromColorIndex = -1;
  var toColorIndex = -1;
  for (var i = 0; i < fromTokens.length; i++) {
    var parsedFrom = parseColorValue(fromTokens[i]);
    if (parsedFrom !== null) {
      fromColor = parsedFrom;
      fromColorIndex = i;
      break;
    }
  }
  for (var j = 0; j < toTokens.length; j++) {
    var parsedTo = parseColorValue(toTokens[j]);
    if (parsedTo !== null) {
      toColor = parsedTo;
      toColorIndex = j;
      break;
    }
  }
  if (fromColor === null && toColor !== null) fromColor = toColor;
  if (toColor === null && fromColor !== null) toColor = fromColor;
  var result: string[] = [];
  if (fromColor !== null && toColor !== null) {
    result.push(
      formatColorValue({
        r: fromColor.r + (toColor.r - fromColor.r) * progress,
        g: fromColor.g + (toColor.g - fromColor.g) * progress,
        b: fromColor.b + (toColor.b - fromColor.b) * progress,
        a: fromColor.a + (toColor.a - fromColor.a) * progress,
      }),
    );
  }
  for (var k = 0; k < fromTokens.length; k++) {
    if (k === fromColorIndex || k === toColorIndex) continue;
    var fromNumber = parseNumericValue(fromTokens[k]);
    var toNumber = parseNumericValue(toTokens[k]);
    if (fromNumber === null || toNumber === null) return null;
    var a = toPxToken(fromNumber);
    var b = toPxToken(toNumber);
    if (a.unit !== b.unit) return null;
    result.push(formatNumber(a.value + (b.value - a.value) * progress) + a.unit);
  }
  return result.join(' ');
}

function serializeContentString(text: string): string {
  var trimmed = text.trim();
  var match = /^'([\s\S]*)'$/.exec(trimmed);
  if (match === null) return text;
  var inner = match[1]!.replace(/\\'/g, "'");
  return JSON.stringify(inner);
}

export function pathDataOf(text: unknown): string | null {
  var match = /^path\(\s*(['"])([\s\S]*)\1\s*\)$/i.exec(String(text).trim());
  if (match === null) return null;
  return match[2]!;
}
export function interpolateValues(
  fromText: string,
  toText: string,
  progress: number,
  prop: string,
): string {
  if (fromText === toText) return toText;
  if (prop === 'font-stretch' || prop === 'font-width') {
    var fromStretch = fontStretchPercent(fromText);
    var toStretch = fontStretchPercent(toText);
    if (fromStretch !== null && toStretch !== null) {
      return formatNumber(fromStretch + (toStretch - fromStretch) * progress) + '%';
    }
  }
  if (prop === 'text-shadow' || prop === 'box-shadow') {
    var shadowResult = interpolateShadow(fromText, toText, progress);
    if (shadowResult !== null) return shadowResult;
  }
  if (prop === 'content') {
    return serializeContentString(flipAt(fromText, toText, progress));
  }
  if (prop === 'd') {
    var fromPath = pathDataOf(fromText);
    var toPath = pathDataOf(toText);
    if (
      fromPath !== null &&
      toPath !== null &&
      typeof zipHost.__zipSvgInterpolatePathData === 'function'
    ) {
      var rawPath = zipHost.__zipSvgInterpolatePathData(fromPath, toPath, progress, null);
      if (rawPath !== null && rawPath !== undefined) {
        var absolutePath =
          typeof zipHost.__zipSvgPathAbsoluteString === 'function'
            ? zipHost.__zipSvgPathAbsoluteString(rawPath)
            : rawPath;
        if (absolutePath === null || absolutePath === undefined || absolutePath === '') {
          return 'none';
        }
        return 'path("' + String(absolutePath).replace(/\\/g, '\\\\').replace(/"/g, '\\"') + '")';
      }
    }
    return flipAt(fromText, toText, progress);
  }
  if (prop === 'stroke-dasharray') {
    var fromList = parseNumericList(fromText);
    var toList = parseNumericList(toText);
    if (fromList === null || toList === null) return flipAt(fromText, toText, progress);
    var length = lcm(fromList.length, toList.length);
    var items: string[] = [];
    for (var item = 0; item < length; item++) {
      var first = fromList[item % fromList.length]!;
      var second = toList[item % toList.length]!;
      var valueItem = first.value + (second.value - first.value) * progress;
      if (valueItem < 0) valueItem = 0;
      items.push(formatNumber(valueItem) + (first.unit || second.unit || 'px'));
    }
    return items.join(' ');
  }
  var fromColor = parseColorValue(fromText);
  var toColor = parseColorValue(toText);
  if (fromColor !== null && toColor !== null) {
    return formatColorValue({
      r: fromColor.r + (toColor.r - fromColor.r) * progress,
      g: fromColor.g + (toColor.g - fromColor.g) * progress,
      b: fromColor.b + (toColor.b - fromColor.b) * progress,
      a: fromColor.a + (toColor.a - fromColor.a) * progress,
    });
  }
  var fromNumber = parseNumericValue(fromText);
  var toNumber = parseNumericValue(toText);
  if (fromNumber !== null && toNumber !== null) {
    var a = toPxToken(fromNumber);
    var b = toPxToken(toNumber);
    var unit = b.unit || a.unit;
    if (a.unit === unit || a.unit === '' || b.unit === '' || unit === '') {
      var value = a.value + (b.value - a.value) * progress;
      if (
        NONNEGATIVE[prop] === true &&
        value < 0 &&
        (unit !== '%' || prop === 'text-size-adjust')
      ) {
        value = 0;
      }
      return formatNumber(value) + unit;
    }
  }
  return flipAt(fromText, toText, progress);
}

export function composeWithUnderlying(
  value: string,
  composite: string,
  underlying: string,
  prop: string,
): string {
  if (prop === 'stroke-dasharray') return value;
  if (composite === 'add' || composite === 'accumulate') {
    if (underlying === '') return value;
    return addValues(underlying, value, prop);
  }
  return value;
}

export function evaluateFrames(
  frames: EvalFrame[],
  progress: number,
  underlying: string,
  prop: string,
): string | null {
  var offsets: EvalFrame[] = [];
  for (var i = 0; i < frames.length; i++) {
    var offset = frames[i]!.offset;
    if (typeof offset !== 'number' || !isFinite(offset)) continue;
    offsets.push(frames[i]!);
  }
  if (offsets.length === 0) return null;
  offsets.sort(function (a: EvalFrame, b: EvalFrame) {
    return a.offset - b.offset;
  });
  function effective(frame: EvalFrame): string {
    if (frame === null || frame.value === null || frame.value === undefined) {
      return underlying;
    }
    if (underlying === '') return frame.value as string;
    return composeWithUnderlying(
      frame.value as string,
      frame.composite || 'replace',
      underlying,
      prop,
    );
  }
  var byOffset: EvalFrame[] = [];
  var hasStart = false,
    hasEnd = false;
  for (var k = 0; k < offsets.length; k++) {
    var item = offsets[k]!;
    if (item.offset <= 0) {
      if (byOffset.length === 0 || byOffset[0]!.offset !== 0) byOffset.unshift(item);
      else byOffset[0] = item;
      hasStart = true;
    } else if (item.offset >= 1) {
      if (hasEnd) byOffset[byOffset.length - 1] = item;
      else byOffset.push(item);
      hasEnd = true;
    } else {
      byOffset.push(item);
    }
  }
  if (!hasStart) byOffset.unshift({ offset: 0, value: null, composite: 'replace' });
  if (!hasEnd) byOffset.push({ offset: 1, value: null, composite: 'replace' });
  if (byOffset.length === 1) return effective(byOffset[0]!);
  var left = byOffset[0]!;
  var right = byOffset[1]!;
  if (progress >= byOffset[byOffset.length - 1]!.offset) {
    left = byOffset[byOffset.length - 2]!;
    right = byOffset[byOffset.length - 1]!;
  } else if (progress > byOffset[0]!.offset) {
    for (var j = 0; j < byOffset.length - 1; j++) {
      if (progress >= byOffset[j]!.offset && progress <= byOffset[j + 1]!.offset) {
        left = byOffset[j]!;
        right = byOffset[j + 1]!;
        break;
      }
    }
  }
  if (left.offset === right.offset) return effective(right);
  var local = (progress - left.offset) / (right.offset - left.offset);
  if (local !== 1 && left.easing !== undefined && left.easing !== null && left.easing !== '') {
    local = parseEasing(left.easing)(local);
  }
  return interpolateValues(effective(left), effective(right), local, prop);
}
