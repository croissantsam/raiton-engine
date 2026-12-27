// CSS Images parsing and computed values for gradients and image().

import { checkColorToken, WIDE_KEYWORDS } from './declaration-grammars';
import { scanTokens, splitArgs } from './content-values';
import type { CvToken } from './content-values';
import { fmtNum, isLengthUnit, lengthFactor, numericToken } from './normalize-length';
import { canonicalMathValue, computedMathValue, mathValueKind } from './math-canonical';
import { tokenize, parseNode } from './math-canonical-parse';
import type { MathNode } from './math-canonical-types';
import { normalizeColor, namedColorToRgb, parseRelativeRgbColor } from './normalize-color';
import { computedColorOf } from './computed-values-color';
import { formatPositionForMode } from './shapes-values';
import { evaluateLengthText } from './zoom-value';
import type { StyleCtx } from './state';

var GRADIENT_NAMES: Record<string, boolean> = {
  'linear-gradient': true,
  'repeating-linear-gradient': true,
  'radial-gradient': true,
  'repeating-radial-gradient': true,
  'conic-gradient': true,
  'repeating-conic-gradient': true,
};

var ANGLE_UNITS: Record<string, number> = {
  deg: 1,
  rad: 180 / Math.PI,
  grad: 0.9,
  turn: 360,
};

var COLOR_SPACES: Record<string, boolean> = {
  lab: true,
  oklab: true,
  srgb: true,
  'srgb-linear': true,
  xyz: true,
  'xyz-d50': true,
  'xyz-d65': true,
  hsl: true,
  hwb: true,
  lch: true,
  oklch: true,
};

var HUE_SPACES: Record<string, boolean> = {
  hsl: true,
  hwb: true,
  lch: true,
  oklch: true,
};

var HUE_METHODS: Record<string, boolean> = {
  shorter: true,
  longer: true,
  increasing: true,
  decreasing: true,
};

var LEGACY_COLOR_FUNCTIONS: Record<string, boolean> = {
  rgb: true,
  rgba: true,
  hsl: true,
  hsla: true,
};

var NONLEGACY_COLOR_FUNCTIONS: Record<string, boolean> = {
  color: true,
  lab: true,
  lch: true,
  oklab: true,
  oklch: true,
  hwb: true,
  'color-mix': true,
  'light-dark': true,
  'device-cmyk': true,
};

function splitTopLevel(text: string): string[] | null {
  var parts: string[] = [];
  var current = '';
  var depth = 0;
  var quote = '';
  for (var i = 0; i < text.length; i++) {
    var ch = text.charAt(i);
    if (quote !== '') {
      current += ch;
      if (ch === '\\' && i + 1 < text.length) {
        i++;
        current += text.charAt(i);
      } else if (ch === quote) {
        quote = '';
      }
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      current += ch;
      continue;
    }
    if (ch === '(') depth++;
    else if (ch === ')') {
      depth--;
      if (depth < 0) return null;
    } else if (ch === ',' && depth === 0) {
      parts.push(current);
      current = '';
      continue;
    }
    current += ch;
  }
  if (depth !== 0 || quote !== '') return null;
  parts.push(current);
  return parts;
}

function isColorToken(token: CvToken): boolean {
  if (token.kind === 'string' || token.kind === 'comma' || token.kind === 'slash') return false;
  if (token.kind === 'function' && GRADIENT_NAMES[token.name] === true) return false;
  return checkColorToken(token.raw) !== null;
}

function isNonLegacyColorToken(token: CvToken): boolean {
  if (token.kind === 'function') {
    if (NONLEGACY_COLOR_FUNCTIONS[token.name] === true) return true;
    if (LEGACY_COLOR_FUNCTIONS[token.name] === true) {
      return /^\s*(?:rgb|rgba|hsl|hsla)\s*\(\s*from\b/i.test(token.raw);
    }
    return false;
  }
  return false;
}

function normalizeUrlToken(token: CvToken): string | null {
  if (token.kind !== 'function' || token.name !== 'url') return null;
  var inner = token.inner.trim();
  if (inner === '') return null;
  if (inner.charAt(0) === '"' || inner.charAt(0) === "'") return 'url(' + inner + ')';
  return 'url("' + inner + '")';
}

function computedStopColor(raw: string, element: Element | null): string | null {
  var trimmed = raw.trim();
  var lower = trimmed.toLowerCase();
  if (lower === 'currentcolor') return computedColorOf(element, 0);
  if (/^color-mix\s*\(/i.test(trimmed)) return computeColorMix(trimmed);
  if (/^(?:rgb|rgba)\s*\(\s*from\b/i.test(trimmed)) {
    var relative = parseRelativeRgbColor(trimmed);
    if (relative !== null) return relative;
  }
  var normalized = normalizeColor(trimmed, true, element);
  if (normalized === null) return null;
  if (normalized === 'transparent') return 'rgba(0, 0, 0, 0)';
  if (normalized === 'currentcolor') return computedColorOf(element, 0);
  var named = namedColorToRgb(normalized);
  if (named !== null) return named;
  return normalized;
}

function parseRgbaNumbers(color: string): [number, number, number, number] | null {
  var trimmed = color.trim();
  var rgb = /^rgb\(\s*([0-9.]+)\s*,\s*([0-9.]+)\s*,\s*([0-9.]+)\s*\)$/i.exec(trimmed);
  if (rgb !== null) {
    return [Number(rgb[1]) / 255, Number(rgb[2]) / 255, Number(rgb[3]) / 255, 1];
  }
  var rgba = /^rgba\(\s*([0-9.]+)\s*,\s*([0-9.]+)\s*,\s*([0-9.]+)\s*,\s*([0-9.]+)\s*\)$/i.exec(
    trimmed,
  );
  if (rgba !== null) {
    return [Number(rgba[1]) / 255, Number(rgba[2]) / 255, Number(rgba[3]) / 255, Number(rgba[4])];
  }
  var srgb =
    /^color\(\s*srgb\s+([0-9.+-]+)\s+([0-9.+-]+)\s+([0-9.+-]+)(?:\s*\/\s*([0-9.+-]+))?\s*\)$/i.exec(
      trimmed,
    );
  if (srgb !== null) {
    return [
      Number(srgb[1]),
      Number(srgb[2]),
      Number(srgb[3]),
      srgb[4] === undefined ? 1 : Number(srgb[4]),
    ];
  }
  return null;
}

function colorToRgba(raw: string): [number, number, number, number] | null {
  var text = raw.trim();
  var lower = text.toLowerCase();
  if (lower === 'transparent') return [0, 0, 0, 0];
  var normalized = normalizeColor(text, true);
  if (normalized === null) return null;
  if (normalized === 'transparent') return [0, 0, 0, 0];
  var named = namedColorToRgb(normalized);
  if (named !== null) {
    var parsedNamed = parseRgbaNumbers(named);
    if (parsedNamed !== null) return parsedNamed;
  }
  return parseRgbaNumbers(normalized);
}

export function computeColorMix(text: string): string | null {
  var open = text.indexOf('(');
  if (open === -1 || text.charAt(text.length - 1) !== ')') return null;
  var args = splitArgs(text.slice(open + 1, -1));
  if (args === null || args.length < 1) return null;
  var space = args[0]!.trim().toLowerCase().replace(/\s+/g, ' ');
  if (space !== 'in srgb') return null;
  var components: Array<{ color: [number, number, number, number]; percent: number | null }> = [];
  for (var i = 1; i < args.length; i++) {
    var tokens = scanTokens(args[i]!);
    if (tokens === null || tokens.length === 0) return null;
    var percent: number | null = null;
    var colorTokens = tokens;
    var last = tokens[tokens.length - 1]!;
    if (last.kind === 'delim') {
      var numeric = numericToken(last.raw);
      if (numeric !== null && numeric[2] === '%') {
        var p = Number(numeric[1]);
        if (!isFinite(p) || p < 0 || p > 100) return null;
        percent = p;
        colorTokens = tokens.slice(0, -1);
      }
    }
    if (colorTokens.length === 0) return null;
    var colorText = colorTokens
      .map(function (token) {
        return token.raw;
      })
      .join(' ');
    var rgba = colorToRgba(colorText);
    if (rgba === null) return null;
    components.push({ color: rgba, percent: percent });
  }
  if (components.length === 0) return null;
  if (components.length === 1) {
    var single = components[0]!.color;
    return formatSrgbComponent(single);
  }
  var specifiedSum = 0;
  var unspecified = 0;
  for (var c = 0; c < components.length; c++) {
    if (components[c]!.percent === null) unspecified++;
    else specifiedSum += components[c]!.percent as number;
  }
  var weights: number[] = [];
  for (var w = 0; w < components.length; w++) {
    var component = components[w]!;
    if (component.percent !== null) weights.push(component.percent);
    else {
      var remaining = specifiedSum >= 100 ? 0 : (100 - specifiedSum) / unspecified;
      weights.push(remaining);
    }
  }
  var total = 0;
  for (var t = 0; t < weights.length; t++) total += weights[t]!;
  if (total <= 0) return null;
  var alpha = 0;
  var red = 0;
  var green = 0;
  var blue = 0;
  for (var k = 0; k < components.length; k++) {
    var weight = weights[k]! / total;
    var color = components[k]!.color;
    alpha += weight * color[3];
    red += weight * color[3] * color[0];
    green += weight * color[3] * color[1];
    blue += weight * color[3] * color[2];
  }
  if (alpha > 0) {
    red /= alpha;
    green /= alpha;
    blue /= alpha;
  }
  return formatSrgbComponent([red, green, blue, alpha]);
}

function formatSrgbComponent(color: [number, number, number, number]): string {
  var out = 'color(srgb ' + fmtNum(color[0]) + ' ' + fmtNum(color[1]) + ' ' + fmtNum(color[2]);
  if (color[3] < 1) out += ' / ' + fmtNum(color[3]);
  return out + ')';
}

function mathTerms(token: string): Array<{ sign: number; value: number; unit: string }> | null {
  var trimmed = token.trim();
  if (trimmed.toLowerCase().slice(0, 5) !== 'calc(' || trimmed.charAt(trimmed.length - 1) !== ')') {
    return null;
  }
  var lexed = tokenize(trimmed.slice(5, -1));
  if (lexed === null || lexed.length === 0) return null;
  var node = parseNode(lexed);
  if (node === null) return null;
  return flattenMathTerms(node);
}

function flattenMathTerms(
  node: MathNode,
): Array<{ sign: number; value: number; unit: string }> | null {
  if (node.kind === 'num') return [{ sign: 1, value: node.value, unit: node.unit.toLowerCase() }];
  if (node.kind === 'group') return flattenMathTerms(node.node);
  if (node.kind === 'neg') {
    var negated = flattenMathTerms(node.node);
    if (negated === null) return null;
    for (var n = 0; n < negated.length; n++) negated[n]!.sign = -negated[n]!.sign;
    return negated;
  }
  if (node.kind === 'op' && (node.op === '+' || node.op === '-')) {
    var left = flattenMathTerms(node.left);
    var right = flattenMathTerms(node.right);
    if (left === null || right === null) return null;
    var sign = node.op === '-' ? -1 : 1;
    for (var r = 0; r < right.length; r++) right[r]!.sign *= sign;
    return left.concat(right);
  }
  return null;
}

function canonicalMixedAnglePercentage(token: string): string | null {
  var terms = mathTerms(token);
  if (terms === null || terms.length === 0) return null;
  var hasAngle = false;
  var hasPercent = false;
  var normalized: Array<{ sign: number; value: number; unit: string }> = [];
  for (var i = 0; i < terms.length; i++) {
    var term = terms[i]!;
    if (term.unit === '%') {
      hasPercent = true;
      normalized.push(term);
    } else if (ANGLE_UNITS[term.unit] !== undefined) {
      hasAngle = true;
      normalized.push({
        sign: term.sign,
        value: term.value * ANGLE_UNITS[term.unit]!,
        unit: 'deg',
      });
    } else {
      return null;
    }
  }
  if (!hasPercent) return null;
  normalized.sort(function (left, right) {
    var leftRank = left.unit === '%' ? 0 : 1;
    var rightRank = right.unit === '%' ? 0 : 1;
    return leftRank - rightRank;
  });
  var out = '';
  for (var index = 0; index < normalized.length; index++) {
    var item = normalized[index]!;
    if (index === 0) out = (item.sign < 0 ? '-' : '') + fmtNum(item.value) + item.unit;
    else out += (item.sign < 0 ? ' - ' : ' + ') + fmtNum(item.value) + item.unit;
  }
  if (!hasAngle) return null;
  return 'calc(' + out + ')';
}

function canonicalStopPosition(
  token: CvToken,
  conic: boolean,
  mode: 'specified' | 'computed',
  ctx: StyleCtx,
  element: Element | null,
): string | null {
  if (token.kind === 'function') {
    if (conic) {
      var mixed = canonicalMixedAnglePercentage(token.raw);
      if (mixed !== null) return mixed;
      if (mathValueKind(token.raw) === 'angle') {
        return mode === 'computed'
          ? computedMathValue(token.raw, ctx)
          : canonicalMathValue(token.raw);
      }
      if (mathValueKind(token.raw) === 'percentage') {
        return mode === 'computed'
          ? computedMathValue(token.raw, ctx)
          : canonicalMathValue(token.raw);
      }
      return null;
    }
    var kind = mathValueKind(token.raw);
    if (kind !== 'length' && kind !== 'percentage' && kind !== 'mixed') return null;
    if (mode === 'computed') {
      var computed = computedMathValue(token.raw, ctx);
      if (computed !== null) return computed;
    }
    return canonicalMathValue(token.raw);
  }
  if (token.kind === 'delim') {
    var numeric = numericToken(token.raw);
    if (numeric === null) return null;
    var value = Number(numeric[1]);
    var unit = numeric[2]!.toLowerCase();
    if (!isFinite(value)) return null;
    if (conic) {
      if (unit === '%') return fmtNum(value) + '%';
      if (ANGLE_UNITS[unit] !== undefined) {
        return fmtNum(value * ANGLE_UNITS[unit]!) + 'deg';
      }
      return null;
    }
    if (unit === '%') return fmtNum(value) + '%';
    if (unit === '') return value === 0 ? '0px' : null;
    if (!isLengthUnit(unit)) return null;
    if (mode === 'computed') {
      var factor = lengthFactor(unit, ctx);
      if (factor === null) return null;
      return fmtNum(value * factor) + 'px';
    }
    return fmtNum(value) + unit;
  }
  return null;
}

function canonicalAngle(
  token: CvToken,
  mode: 'specified' | 'computed',
  ctx: StyleCtx,
): string | null {
  if (token.kind === 'function') {
    if (mathValueKind(token.raw) !== 'angle') return null;
    if (mode === 'computed') {
      if (kind === 'length') {
        var resolvedSize = evaluateLengthText(token.raw, ctx, null);
        if (resolvedSize !== null && isFinite(resolvedSize)) {
          return fmtNum(Math.max(0, resolvedSize)) + 'px';
        }
      }
      var computed = computedMathValue(token.raw, ctx);
      if (computed !== null) return computed;
    }
    return canonicalMathValue(token.raw);
  }
  if (token.kind !== 'delim') return null;
  var numeric = numericToken(token.raw);
  if (numeric === null) return null;
  var value = Number(numeric[1]);
  var unit = numeric[2]!.toLowerCase();
  if (!isFinite(value)) return null;
  if (unit === '' && value === 0) return '0deg';
  if (ANGLE_UNITS[unit] === undefined) return null;
  return fmtGradientAngleDegrees(value * ANGLE_UNITS[unit]!) + 'deg';
}

function fmtGradientAngleDegrees(value: number): string {
  if (!isFinite(value) || value === 0) return '0';
  var abs = Math.abs(value);
  var decimals = Math.max(0, 6 - Math.floor(Math.log10(abs)) - 1);
  var factor = Math.pow(10, decimals);
  var rounded = Math.round(value * factor) / factor;
  if (Object.is(rounded, -0)) rounded = 0;
  return String(rounded);
}

function canonicalRadialSize(
  token: CvToken,
  mode: 'specified' | 'computed',
  ctx: StyleCtx,
): string | null {
  if (token.kind === 'function') {
    var kind = mathValueKind(token.raw);
    if (kind !== 'length' && kind !== 'percentage' && kind !== 'mixed') return null;
    if (mode === 'computed') {
      if (kind === 'length') {
        var resolvedSize = evaluateLengthText(token.raw, ctx, null);
        if (resolvedSize !== null && isFinite(resolvedSize)) {
          return fmtNum(Math.max(0, resolvedSize)) + 'px';
        }
      }
      var computed = computedMathValue(token.raw, ctx);
      if (computed !== null) return computed;
    }
    return canonicalMathValue(token.raw);
  }
  if (token.kind !== 'delim') return null;
  var numeric = numericToken(token.raw);
  if (numeric === null) return null;
  var value = Number(numeric[1]);
  var unit = numeric[2]!.toLowerCase();
  if (!isFinite(value) || value < 0) return null;
  if (unit === '%') return fmtNum(value) + '%';
  if (unit === '') return value === 0 ? '0px' : null;
  if (!isLengthUnit(unit)) return null;
  if (mode === 'computed') {
    var factor = lengthFactor(unit, ctx);
    if (factor === null) return null;
    return fmtNum(value * factor) + 'px';
  }
  return fmtNum(value) + unit;
}

interface InterpolationMethod {
  canonical: string;
}

function parseInterpolationMethodTokens(
  tokens: CvToken[],
  start: number,
): { method: InterpolationMethod; consumed: number } | null {
  if (start >= tokens.length) return null;
  var first = tokens[start]!;
  if (first.kind !== 'ident' || COLOR_SPACES[first.name] !== true) return null;
  var space = first.name === 'xyz' ? 'xyz-d65' : first.name;
  if (tokens.length >= start + 3) {
    var hueMethod = tokens[start + 1]!;
    var hueWord = tokens[start + 2]!;
    if (
      hueMethod.kind === 'ident' &&
      HUE_METHODS[hueMethod.name] === true &&
      hueWord.kind === 'ident' &&
      hueWord.name === 'hue' &&
      HUE_SPACES[space] === true
    ) {
      var canonical = hueMethod.name === 'shorter' ? space : space + ' ' + hueMethod.name + ' hue';
      return { method: { canonical: canonical }, consumed: 3 };
    }
  }
  return { method: { canonical: space }, consumed: 1 };
}

function parseInterpolationMethodFromPrefix(tokens: CvToken[]): {
  method: InterpolationMethod | null;
  rest: CvToken[];
} | null {
  var parsed = parseInterpolationMethodTokens(tokens, 0);
  if (parsed === null) return null;
  var first = tokens[0]!;
  var rest = tokens.slice(parsed.consumed);
  if (HUE_SPACES[first.name === 'xyz' ? 'xyz-d65' : first.name] === true) {
    if (rest.length >= 2) {
      var maybeMethod = rest[0]!;
      var maybeHue = rest[1]!;
      if (
        maybeMethod.kind === 'ident' &&
        (HUE_METHODS[maybeMethod.name] === true || maybeMethod.name === 'hue') &&
        maybeHue.kind === 'ident' &&
        (maybeHue.name === 'hue' || HUE_METHODS[maybeHue.name] === true)
      ) {
        return null;
      }
    }
    if (rest.length === 1 && rest[0]!.kind === 'ident') {
      if (rest[0]!.name === 'hue' || HUE_METHODS[rest[0]!.name] === true) return null;
    }
  }
  return { method: parsed.method, rest: rest };
}

function parseFirstArgMethod(
  tokens: CvToken[],
): { method: InterpolationMethod | null; specifier: CvToken[] } | null {
  var inIndex = -1;
  for (var i = 0; i < tokens.length; i++) {
    if (tokens[i]!.kind === 'ident' && tokens[i]!.name === 'in') {
      if (inIndex !== -1) return null;
      inIndex = i;
    }
  }
  if (inIndex === -1) return { method: null, specifier: tokens };
  var before = tokens.slice(0, inIndex);
  var after = tokens.slice(inIndex + 1);
  if (before.length > 0) {
    var whole = parseInterpolationMethodTokens(after, 0);
    if (whole === null || whole.consumed !== after.length) return null;
    return { method: whole.method, specifier: before };
  }
  var prefix = parseInterpolationMethodFromPrefix(after);
  if (prefix === null) return null;
  return { method: prefix.method, specifier: prefix.rest };
}

function parseLinearSpecifier(
  tokens: CvToken[],
  mode: 'specified' | 'computed',
  ctx: StyleCtx,
): string | null {
  if (tokens.length === 0) return null;
  if (tokens[0]!.kind === 'ident' && tokens[0]!.name === 'to') {
    var horizontal = '';
    var vertical = '';
    for (var i = 1; i < tokens.length; i++) {
      var token = tokens[i]!;
      if (token.kind !== 'ident') return null;
      if (token.name === 'left' || token.name === 'right') {
        if (horizontal !== '') return null;
        horizontal = token.name;
      } else if (token.name === 'top' || token.name === 'bottom') {
        if (vertical !== '') return null;
        vertical = token.name;
      } else {
        return null;
      }
    }
    if (horizontal === '' && vertical === '') return null;
    if (horizontal !== '' && vertical !== '') return 'to ' + horizontal + ' ' + vertical;
    return 'to ' + (horizontal !== '' ? horizontal : vertical);
  }
  if (tokens.length !== 1) return null;
  return canonicalAngle(tokens[0]!, mode, ctx);
}

function parseRadialHead(
  tokens: CvToken[],
  mode: 'specified' | 'computed',
  ctx: StyleCtx,
  element: Element | null,
): string | null {
  if (tokens.length === 0) return null;
  var atIndex = -1;
  for (var i = 0; i < tokens.length; i++) {
    var token = tokens[i]!;
    if (token.kind === 'ident' && token.name === 'at') {
      if (atIndex !== -1) return null;
      atIndex = i;
    }
  }
  var before = atIndex === -1 ? tokens : tokens.slice(0, atIndex);
  var after = atIndex === -1 ? [] : tokens.slice(atIndex + 1);
  var shape = '';
  var extent = '';
  var sizes: string[] = [];
  for (var b = 0; b < before.length; b++) {
    var part = before[b]!;
    if (part.kind === 'ident') {
      if (part.name === 'circle' || part.name === 'ellipse') {
        if (shape !== '') return null;
        shape = part.name;
      } else if (
        part.name === 'closest-side' ||
        part.name === 'closest-corner' ||
        part.name === 'farthest-side' ||
        part.name === 'farthest-corner'
      ) {
        if (extent !== '' || sizes.length > 0) return null;
        extent = part.name;
      } else {
        return null;
      }
    } else if (part.kind === 'function' || part.kind === 'delim') {
      if (extent !== '') return null;
      var size = canonicalRadialSize(part, mode, ctx);
      if (size === null) return null;
      sizes.push(size);
    } else {
      return null;
    }
  }
  if (sizes.length > 2) return null;
  if (shape === 'circle' && sizes.length > 1) return null;
  if (shape === 'ellipse' && sizes.length === 1) return null;
  if (shape === 'circle') {
    for (var cs = 0; cs < sizes.length; cs++) {
      if (sizes[cs]!.indexOf('%') !== -1) return null;
    }
  }
  var position: string | null = null;
  if (after.length > 0) {
    position = formatPositionForMode(
      after
        .map(function (part) {
          return part.raw;
        })
        .join(' '),
      mode,
      ctx,
      element,
    );
    if (position === null) return null;
    if (mode === 'computed' && position === '50% 50%') position = null;
  }
  var headParts: string[] = [];
  if (shape === 'circle' && sizes.length === 0) headParts.push('circle');
  if (extent !== '' && extent !== 'farthest-corner') headParts.push(extent);
  if (sizes.length > 0) headParts.push(sizes.join(' '));
  if (position !== null) headParts.push('at ' + position);
  return headParts.join(' ');
}

function parseConicHead(
  tokens: CvToken[],
  mode: 'specified' | 'computed',
  ctx: StyleCtx,
  element: Element | null,
): string | null {
  if (tokens.length === 0) return null;
  var fromValue: string | null = null;
  var position: string | null = null;
  var index = 0;
  while (index < tokens.length) {
    var token = tokens[index]!;
    if (token.kind === 'ident' && token.name === 'from') {
      if (fromValue !== null || index + 1 >= tokens.length) return null;
      var angle = canonicalAngle(tokens[index + 1]!, mode, ctx);
      if (angle === null) return null;
      fromValue = angle;
      index += 2;
      continue;
    }
    if (token.kind === 'ident' && token.name === 'at') {
      if (position !== null || index + 1 >= tokens.length) return null;
      var after = tokens.slice(index + 1);
      position = formatPositionForMode(
        after
          .map(function (part) {
            return part.raw;
          })
          .join(' '),
        mode,
        ctx,
        element,
      );
      if (position === null) return null;
      if (mode === 'computed' && position === '50% 50%') position = null;
      index = tokens.length;
      continue;
    }
    return null;
  }
  var parts: string[] = [];
  if (fromValue !== null && fromValue !== '0deg') parts.push('from ' + fromValue);
  if (position !== null) parts.push('at ' + position);
  return parts.join(' ');
}

function parseGradientStops(
  args: string[],
  conic: boolean,
  mode: 'specified' | 'computed',
  ctx: StyleCtx,
  element: Element | null,
): { stops: string[]; nonLegacy: boolean; colorCount: number } | null {
  var stops: string[] = [];
  var nonLegacy = false;
  var colorCount = 0;
  for (var argIndex = 0; argIndex < args.length; argIndex++) {
    var tokens = scanTokens(args[argIndex]!);
    if (tokens === null || tokens.length === 0) return null;
    var colorPart: string | null = null;
    var positions: string[] = [];
    for (var t = 0; t < tokens.length; t++) {
      var token = tokens[t]!;
      if (token.kind === 'comma' || token.kind === 'slash' || token.kind === 'string') return null;
      if (isColorToken(token)) {
        if (colorPart !== null) return null;
        if (isNonLegacyColorToken(token)) nonLegacy = true;
        if (mode === 'computed') {
          var computedColor = computedStopColor(token.raw, element);
          if (computedColor === null) return null;
          colorPart = computedColor;
        } else {
          var specifiedColor = checkColorToken(token.raw);
          if (specifiedColor === null) return null;
          colorPart = specifiedColor;
        }
        colorCount++;
        continue;
      }
      var position = canonicalStopPosition(token, conic, mode, ctx, element);
      if (position === null) return null;
      positions.push(position);
    }
    if (colorPart === null && positions.length === 0) return null;
    if (colorPart !== null) {
      if (positions.length > 2) return null;
      if (positions.length === 2) {
        stops.push(colorPart + ' ' + positions[0]);
        stops.push(colorPart + ' ' + positions[1]);
      } else if (positions.length === 1) {
        stops.push(colorPart + ' ' + positions[0]);
      } else {
        stops.push(colorPart);
      }
    } else {
      if (positions.length !== 1) return null;
      stops.push(positions[0]!);
    }
  }
  if (colorCount < 1) return null;
  return { stops: stops, nonLegacy: nonLegacy, colorCount: colorCount };
}

function parseGradient(
  token: CvToken,
  mode: 'specified' | 'computed',
  ctx: StyleCtx,
  element: Element | null,
): string | null {
  var args = splitArgs(token.inner);
  if (args === null || args.length < 1) return null;
  var name = token.name;
  var conic = name.indexOf('conic-gradient') !== -1;
  var radial = name.indexOf('radial-gradient') !== -1;
  var linear = name.indexOf('linear-gradient') !== -1;
  var firstTokens = scanTokens(args[0]!);
  if (firstTokens === null || firstTokens.length === 0) return null;
  var methodInfo = parseFirstArgMethod(firstTokens);
  if (methodInfo === null) return null;
  var method = methodInfo.method;
  var head = '';
  var stopStart = 0;
  if (method !== null) {
    if (methodInfo.specifier.length > 0) {
      var specifier: string | null;
      if (linear) specifier = parseLinearSpecifier(methodInfo.specifier, mode, ctx);
      else if (radial) specifier = parseRadialHead(methodInfo.specifier, mode, ctx, element);
      else specifier = parseConicHead(methodInfo.specifier, mode, ctx, element);
      if (specifier === null) return null;
      head = specifier;
    }
    stopStart = 1;
  } else if (firstTokens.length > 0 && isColorToken(firstTokens[0]!)) {
    stopStart = 0;
  } else {
    var parsedHead: string | null;
    if (linear) parsedHead = parseLinearSpecifier(firstTokens, mode, ctx);
    else if (radial) parsedHead = parseRadialHead(firstTokens, mode, ctx, element);
    else parsedHead = parseConicHead(firstTokens, mode, ctx, element);
    if (parsedHead === null) return null;
    head = parsedHead;
    stopStart = 1;
  }
  if (stopStart >= args.length) return null;
  var parsedStops = parseGradientStops(args.slice(stopStart), conic, mode, ctx, element);
  if (parsedStops === null) return null;
  var defaultMethod = parsedStops.nonLegacy ? 'oklab' : 'srgb';
  var methodText = '';
  if (method !== null && method.canonical !== defaultMethod) methodText = method.canonical;
  var outArgs: string[] = [];
  if (head !== '' || methodText !== '') {
    if (head !== '') {
      outArgs.push(head + (methodText !== '' ? ' in ' + methodText : ''));
    } else {
      outArgs.push('in ' + methodText);
    }
  }
  outArgs = outArgs.concat(parsedStops.stops);
  return name + '(' + outArgs.join(', ') + ')';
}

function canonicalImageArgument(
  arg: string,
  mode: 'specified' | 'computed',
  ctx: StyleCtx,
  element: Element | null,
): string | null {
  var tokens = scanTokens(arg.trim());
  if (tokens === null || tokens.length !== 1) return null;
  var token = tokens[0]!;
  if (token.kind === 'function' && token.name === 'url') {
    return normalizeUrlToken(token);
  }
  if (!isColorToken(token)) return null;
  if (mode === 'computed') return computedStopColor(token.raw, element);
  return checkColorToken(token.raw);
}

export function canonicalizeImageFunction(
  raw: string,
  mode: 'specified' | 'computed',
  ctx: StyleCtx,
  element: Element | null,
): string | null {
  var tokens = scanTokens(raw);
  if (tokens === null || tokens.length !== 1) return null;
  var token = tokens[0]!;
  if (token.kind !== 'function' || token.name !== 'image') return null;
  var args = splitArgs(token.inner);
  if (args === null || args.length !== 1) return null;
  var inner = canonicalImageArgument(args[0]!, mode, ctx, element);
  if (inner === null) return null;
  return 'image(' + inner + ')';
}

function canonicalizeImageValueToken(
  token: CvToken,
  mode: 'specified' | 'computed',
  ctx: StyleCtx,
  element: Element | null,
): string | null {
  if (token.raw.charAt(token.raw.length - 1) !== ')') return null;
  if (GRADIENT_NAMES[token.name] === true) return parseGradient(token, mode, ctx, element);
  if (token.name === 'image') return canonicalizeImageFunction(token.raw, mode, ctx, element);
  if (token.name === 'url') return normalizeUrlToken(token);
  if (token.name === 'image-set') return canonicalizeImageSet(token, mode, ctx, element);
  if (token.name === 'cross-fade') return canonicalizeCrossFade(token, mode, ctx, element);
  if (token.name === 'light-dark') return canonicalizeLightDark(token, mode, ctx, element);
  return null;
}

function canonicalizeImageSetArg(
  arg: string,
  mode: 'specified' | 'computed',
  ctx: StyleCtx,
  element: Element | null,
): string | null {
  var tokens = scanTokens(arg.trim());
  if (tokens === null || tokens.length < 1) return null;
  var end = tokens.length;
  if (end > 1) {
    var last = tokens[end - 1]!;
    if (
      (last.kind === 'delim' && /^\d*\.?\d+(?:x|dppx|dpi|dpcm)$/i.test(last.raw)) ||
      (last.kind === 'function' && last.name === 'type')
    ) {
      end--;
    }
  }
  if (end !== 1) return null;
  var imageToken = tokens[0]!;
  var image: string | null;
  if (imageToken.kind === 'string') image = imageToken.raw;
  else if (imageToken.kind === 'function') {
    image = canonicalizeImageValueToken(imageToken, mode, ctx, element);
  } else {
    image = null;
  }
  if (image === null) return null;
  if (end < tokens.length) {
    return image + ' ' + tokens[tokens.length - 1]!.raw;
  }
  return image;
}

function canonicalizeImageSet(
  token: CvToken,
  mode: 'specified' | 'computed',
  ctx: StyleCtx,
  element: Element | null,
): string | null {
  var args = splitArgs(token.inner);
  if (args === null || args.length < 1) return null;
  var out: string[] = [];
  for (var i = 0; i < args.length; i++) {
    var item = canonicalizeImageSetArg(args[i]!, mode, ctx, element);
    if (item === null) return null;
    out.push(item);
  }
  return 'image-set(' + out.join(', ') + ')';
}

function canonicalizeCrossFadeItem(
  token: CvToken,
  mode: 'specified' | 'computed',
  ctx: StyleCtx,
  element: Element | null,
): string | null {
  if (token.kind === 'function') {
    var image = canonicalizeImageValueToken(token, mode, ctx, element);
    if (image !== null) return image;
  }
  if (mode === 'computed') return computedStopColor(token.raw, element);
  return checkColorToken(token.raw);
}

function canonicalizeCrossFade(
  token: CvToken,
  mode: 'specified' | 'computed',
  ctx: StyleCtx,
  element: Element | null,
): string | null {
  var args = splitArgs(token.inner);
  if (args === null || args.length < 2) return null;
  var out: string[] = [];
  for (var i = 0; i < args.length; i++) {
    var tokens = scanTokens(args[i]!.trim());
    if (tokens === null || tokens.length < 1 || tokens.length > 2) return null;
    var image: string | null = null;
    var percentage: string | null = null;
    for (var t = 0; t < tokens.length; t++) {
      var part = tokens[t]!;
      var percentMatch = /^\+?(?:\d+(?:\.\d+)?|\.\d+)%$/.exec(part.raw);
      if (part.kind === 'delim' && percentMatch !== null) {
        if (percentage !== null) return null;
        var value = Number(part.raw.slice(0, -1));
        if (!isFinite(value) || value < 0 || value > 100) return null;
        percentage = fmtNum(value) + '%';
        continue;
      }
      var canonical = canonicalizeCrossFadeItem(part, mode, ctx, element);
      if (canonical === null || image !== null) return null;
      image = canonical;
    }
    if (image === null) return null;
    out.push(image + (percentage === null ? '' : ' ' + percentage));
  }
  return 'cross-fade(' + out.join(', ') + ')';
}

function canonicalizeLightDark(
  token: CvToken,
  mode: 'specified' | 'computed',
  ctx: StyleCtx,
  element: Element | null,
): string | null {
  var args = splitArgs(token.inner);
  if (args === null || args.length !== 2) return null;
  var images: string[] = [];
  for (var i = 0; i < args.length; i++) {
    var tokens = scanTokens(args[i]!.trim());
    if (tokens === null || tokens.length !== 1) return null;
    var part = tokens[0]!;
    if (part.kind === 'ident' && part.name === 'none') {
      images.push('none');
      continue;
    }
    if (part.kind !== 'function') return null;
    var image = canonicalizeImageValueToken(part, mode, ctx, element);
    if (image === null) return null;
    images.push(image);
  }
  if (mode === 'computed' && images[0] === 'none' && images[1] === 'none') {
    return 'image(rgba(0, 0, 0, 0))';
  }
  return 'light-dark(' + images.join(', ') + ')';
}

function rewriteBackgroundLayer(
  layer: string,
  mode: 'specified' | 'computed',
  ctx: StyleCtx,
  element: Element | null,
): { text: string; changed: boolean } | null {
  var trimmed = layer.trim();
  if (trimmed === '') return null;
  var tokens = scanTokens(trimmed);
  if (tokens === null || tokens.length !== 1) return null;
  var token = tokens[0]!;
  if (token.kind === 'ident' && token.name === 'none') {
    return { text: 'none', changed: trimmed !== 'none' };
  }
  if (token.kind !== 'function') return null;
  var canonical = canonicalizeImageValueToken(token, mode, ctx, element);
  if (canonical === null) return null;
  return { text: canonical, changed: canonical !== trimmed };
}

export function prepareBackgroundImageValue(text: string): string | null {
  var trimmed = text.trim();
  if (trimmed === '') return null;
  var lower = trimmed.toLowerCase();
  if (WIDE_KEYWORDS[lower] === true) return lower;
  if (/var\(|env\(|attr\(/i.test(trimmed)) return trimmed;
  var layers = splitTopLevel(trimmed);
  if (layers === null) return null;
  var out: string[] = [];
  var changed = false;
  for (var i = 0; i < layers.length; i++) {
    var rewritten = rewriteBackgroundLayer(layers[i]!, 'specified', { fontSize: 16 }, null);
    if (rewritten === null) return null;
    if (rewritten.changed) changed = true;
    out.push(rewritten.text);
  }
  return changed ? out.join(', ') : trimmed;
}

export function computeBackgroundImageValue(
  value: string,
  ctx: StyleCtx,
  element: Element | null,
): string {
  var trimmed = value.trim();
  if (trimmed === '') return value;
  var lower = trimmed.toLowerCase();
  if (WIDE_KEYWORDS[lower] === true) return value;
  var layers = splitTopLevel(trimmed);
  if (layers === null) return value;
  var out: string[] = [];
  var changed = false;
  for (var i = 0; i < layers.length; i++) {
    var rewritten = rewriteBackgroundLayer(layers[i]!, 'computed', ctx, element);
    if (rewritten === null) return value;
    if (rewritten.changed) changed = true;
    out.push(rewritten.text);
  }
  return changed ? out.join(', ') : value;
}
