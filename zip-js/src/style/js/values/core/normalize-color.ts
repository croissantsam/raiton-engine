import { host as zipHost } from 'zip:host';
import { CMS_KEYWORDS, COLOR_NAMES, CSS_COLOR_SET } from './state';
import type { StyleCtx, SvgDef } from './state';
import { fmtNum, normalizeLength, numericToken } from './normalize-length';
import { canonicalMathValue, mathValueKind } from './math-canonical';
import { evaluateMathNumberText } from './zoom-value';

export function normalizeAlpha(raw: unknown, mode: string): string | null {
  var text = String(raw).trim();
  var lower = text.toLowerCase();
  if (CMS_KEYWORDS[lower] === true) return lower;
  var number = null;
  if (text.slice(-1) === '%') {
    var percent = numericToken(text.slice(0, -1));
    if (percent === null || percent[2] !== '') return null;
    number = Number(percent[1]) / 100;
  } else {
    var match = numericToken(text);
    if (match === null || match[2] !== '') return null;
    number = Number(match[1]);
  }
  if (mode === 'computed') {
    if (number < 0) number = 0;
    if (number > 1) number = 1;
  }
  return fmtNum(number);
}

export function normalizeNumber(def: SvgDef, raw: unknown, mode: string): string | null {
  var text = String(raw).trim();
  var lower = text.toLowerCase();
  if (CMS_KEYWORDS[lower] === true) return lower;
  var match = numericToken(text);
  if (match === null || match[2] !== '') return null;
  var number = Number(match[1]);
  if (!isFinite(number) || (def.nonneg && number < 0)) return null;
  return fmtNum(number);
}

export function normalizeEnum(def: SvgDef, raw: unknown): string | null {
  var text = String(raw).trim();
  var lower = text.toLowerCase();
  if (CMS_KEYWORDS[lower] === true) return lower;
  return def.values!.indexOf(lower) === -1 ? null : lower;
}

export function formatRgbColor(r: number, g: number, b: number, alpha?: number | null): string {
  r = Math.round(Math.min(255, Math.max(0, r)));
  g = Math.round(Math.min(255, Math.max(0, g)));
  b = Math.round(Math.min(255, Math.max(0, b)));
  if (alpha === undefined || alpha! >= 1) {
    return 'rgb(' + r + ', ' + g + ', ' + b + ')';
  }
  return 'rgba(' + r + ', ' + g + ', ' + b + ', ' + fmtNum(alpha!) + ')';
}

export function parseAlphaPart(text: string): number | null {
  if (text.slice(-1) === '%') {
    var percent = numericToken(text.slice(0, -1));
    if (percent === null || percent[2] !== '') return null;
    var value = Number(percent[1]);
    if (!isFinite(value)) return null;
    return Math.min(1, Math.max(0, value / 100));
  }
  var match = numericToken(text);
  if (match === null || match[2] !== '') return null;
  var number = Number(match[1]);
  if (!isFinite(number)) return null;
  return Math.min(1, Math.max(0, number));
}

export function parseRgbFunction(
  inner: string,
  withAlpha: boolean,
  alphaRequired: boolean,
): string | null {
  var parts = inner.split(',');
  if (parts.length !== 3 && parts.length !== 4) return null;
  var channels: number[] = [];
  var percent: boolean | null = null;
  for (var index = 0; index < 3; index++) {
    var text = parts[index]!.trim();
    var isPercent = text.slice(-1) === '%';
    var token = numericToken(isPercent ? text.slice(0, -1) : text);
    if (token === null || token[2] !== '') return null;
    if (percent === null) percent = isPercent;
    else if (percent !== isPercent) return null;
    var value = Number(token[1]);
    if (!isFinite(value)) return null;
    if (isPercent) {
      channels.push(Math.min(100, Math.max(0, value)) * 2.55);
    } else {
      channels.push(Math.min(255, Math.max(0, value)));
    }
  }
  var alpha: number | null | undefined;
  if (parts.length === 4) {
    alpha = parseAlphaPart(parts[3]!.trim());
    if (alpha === null) return null;
  }
  return formatRgbColor(channels[0]!, channels[1]!, channels[2]!, alpha);
}

export function parseHuePart(text: string): number | null {
  var match = /^([+-]?(?:\d+(?:\.\d+)?|\.\d+)(?:e[+-]?\d+)?)(deg|rad|grad|turn)?$/i.exec(text);
  if (match === null) return null;
  var value = Number(match[1]!);
  var unit = (match[2] || 'deg').toLowerCase();
  if (!isFinite(value)) return null;
  if (unit === 'rad') value = (value * 180) / Math.PI;
  else if (unit === 'grad') value = value * 0.9;
  else if (unit === 'turn') value = value * 360;
  value = value % 360;
  if (value < 0) value += 360;
  return value;
}

export function parsePercentPart(text: string): number | null {
  if (text.slice(-1) !== '%') return null;
  var match = numericToken(text.slice(0, -1));
  if (match === null || match[2] !== '') return null;
  var value = Number(match[1]!);
  if (!isFinite(value) || value < 0 || value > 100) return null;
  return value / 100;
}

export function parseHslFunction(
  inner: string,
  withAlpha: boolean,
  alphaRequired: boolean,
): string | null {
  var parts = inner.split(',');
  if (withAlpha) {
    if (parts.length !== 3 && parts.length !== 4) return null;
  } else if (parts.length !== 3) {
    return null;
  }
  var hue = parseHuePart(parts[0]!.trim());
  var saturation = parsePercentPart(parts[1]!.trim());
  var lightness = parsePercentPart(parts[2]!.trim());
  if (hue === null || saturation === null || lightness === null) return null;
  var alpha: number | null | undefined;
  if (parts.length === 4) {
    alpha = parseAlphaPart(parts[3]!.trim());
    if (alpha === null) return null;
  }
  var c = (1 - Math.abs(2 * lightness - 1)) * saturation;
  var x = c * (1 - Math.abs(((hue / 60) % 2) - 1));
  var m = lightness - c / 2;
  var r = 0,
    g = 0,
    b = 0;
  if (hue < 60) {
    r = c;
    g = x;
  } else if (hue < 120) {
    r = x;
    g = c;
  } else if (hue < 180) {
    g = c;
    b = x;
  } else if (hue < 240) {
    g = x;
    b = c;
  } else if (hue < 300) {
    r = x;
    b = c;
  } else {
    r = c;
    b = x;
  }
  return formatRgbColor((r + m) * 255, (g + m) * 255, (b + m) * 255, alpha);
}

function hasTopLevelCommaColor(text: string): boolean {
  var depth = 0;
  for (var index = 0; index < text.length; index++) {
    var ch = text.charAt(index);
    if (ch === '(') depth++;
    else if (ch === ')' && depth > 0) depth--;
    else if (ch === ',' && depth === 0) return true;
  }
  return false;
}

var SYSTEM_COLOR_SET: Record<string, boolean> = {
  activetext: true,
  buttonborder: true,
  buttonface: true,
  buttontext: true,
  canvas: true,
  canvastext: true,
  field: true,
  fieldtext: true,
  graytext: true,
  highlight: true,
  highlighttext: true,
  linktext: true,
  mark: true,
  marktext: true,
  visitedtext: true,
  selecteditem: true,
  selecteditemtext: true,
  accentcolor: true,
  accentcolortext: true,
};

function splitColorFunctionTokens(inner: string): string[] | null {
  var tokens: string[] = [];
  var current = '';
  var depth = 0;
  for (var index = 0; index < inner.length; index++) {
    var ch = inner.charAt(index);
    if (ch === '(') depth++;
    else if (ch === ')') {
      depth--;
      if (depth < 0) return null;
    }
    if (depth === 0 && (ch === ',' || /\s/.test(ch))) {
      if (current !== '') {
        tokens.push(current);
        current = '';
      }
      continue;
    }
    if (depth === 0 && ch === '/') {
      if (current !== '') tokens.push(current);
      tokens.push('/');
      current = '';
      continue;
    }
    current += ch;
  }
  if (depth !== 0) return null;
  if (current !== '') tokens.push(current);
  return tokens;
}

function formatHdrChannel(
  text: string,
  isAlpha: boolean,
  computed: boolean,
  element?: Element | null,
): string | null {
  var lower = text.toLowerCase();
  if (lower === 'none') return 'none';
  if (lower.indexOf('(') !== -1) {
    if (computed) {
      var evaluated = evaluateMathNumberText(text, { fontSize: 16 }, element, true);
      if (evaluated === null) return null;
      if (!isFinite(evaluated)) evaluated = 0;
      if (isAlpha) return fmtNum(Math.min(1, Math.max(0, evaluated)));
      return fmtNum(evaluated);
    }
    var canonical = canonicalMathValue(text);
    if (canonical !== null) return canonical;
    if (/^calc\(\s*(?:nan|[+-]?infinity)\s*\)$/i.test(text)) {
      return 'calc(' + lower.replace(/^calc\(\s*/, '').replace(/\s*\)$/, '') + ')';
    }
    return null;
  }
  var isPercent = text.slice(-1) === '%';
  var token = numericToken(isPercent ? text.slice(0, -1) : text);
  if (token === null || token[2] !== '') return null;
  var number = Number(token[1]);
  if (!isFinite(number)) return null;
  if (isPercent) number /= 100;
  if (isAlpha) number = Math.min(1, Math.max(0, number));
  return fmtNum(number);
}

function parseHdrColor(
  text: string,
  space: string,
  inner: string,
  computed: boolean,
  element?: Element | null,
): string | null {
  var tokens = splitColorFunctionTokens(inner);
  if (tokens === null || (tokens.length !== 4 && tokens.length !== 6)) return null;
  var channelTokens: string[];
  var alphaToken: string | null = null;
  if (tokens.length === 4) {
    channelTokens = tokens.slice(1);
  } else {
    if (tokens[4] !== '/') return null;
    channelTokens = [tokens[1]!, tokens[2]!, tokens[3]!];
    alphaToken = tokens[5]!;
  }
  var channels: string[] = [];
  for (var index = 0; index < channelTokens.length; index++) {
    var channel = formatHdrChannel(channelTokens[index]!, false, computed, element);
    if (channel === null) return null;
    channels.push(channel);
  }
  var alpha: string | null = null;
  if (alphaToken !== null) {
    alpha = formatHdrChannel(alphaToken, true, computed, element);
    if (alpha === null) return null;
  }
  var out = 'color(' + space + ' ' + channels.join(' ');
  if (alpha !== null && alpha !== '1') out += ' / ' + alpha;
  return out + ')';
}

export function parseColor(
  text: string,
  computed?: boolean,
  element?: Element | null,
): string | null {
  var lower = text.toLowerCase();
  if (lower === 'currentcolor' || lower === 'transparent') return lower;
  if (SYSTEM_COLOR_SET[lower] === true) return lower;
  if (CSS_COLOR_SET[lower] === true) return lower;
  if (text.charAt(0) === '#') {
    var hex = text.slice(1);
    if (!/^[0-9a-f]+$/i.test(hex)) return null;
    if (hex.length === 3 || hex.length === 4) {
      var r = parseInt(hex.charAt(0) + hex.charAt(0), 16);
      var g = parseInt(hex.charAt(1) + hex.charAt(1), 16);
      var b = parseInt(hex.charAt(2) + hex.charAt(2), 16);
      var a = hex.length === 4 ? parseInt(hex.charAt(3) + hex.charAt(3), 16) / 255 : 1;
      return formatRgbColor(r, g, b, a);
    }
    if (hex.length === 6 || hex.length === 8) {
      var r2 = parseInt(hex.slice(0, 2), 16);
      var g2 = parseInt(hex.slice(2, 4), 16);
      var b2 = parseInt(hex.slice(4, 6), 16);
      var a2 = hex.length === 8 ? parseInt(hex.slice(6, 8), 16) / 255 : 1;
      return formatRgbColor(r2, g2, b2, a2);
    }
    return null;
  }
  var openIndex = text.indexOf('(');
  if (openIndex === -1 || text.charAt(text.length - 1) !== ')') return null;
  var name = text.slice(0, openIndex).toLowerCase();
  if (name !== 'rgb' && name !== 'rgba' && name !== 'hsl' && name !== 'hsla' && name !== 'color') {
    return null;
  }
  var inner = text.slice(openIndex + 1, -1).trim();
  if (name === 'color') {
    var colorTokensList = splitColorFunctionTokens(inner);
    if (colorTokensList === null || colorTokensList.length < 1) return null;
    var colorSpace = colorTokensList[0]!.toLowerCase();
    if (
      colorSpace === 'rec2100-pq' ||
      colorSpace === 'rec2100-hlg' ||
      colorSpace === 'rec2100-linear'
    ) {
      return parseHdrColor(text, colorSpace, inner, computed === true, element);
    }
    var colorParts = inner.split(/\s+/);
    if (colorParts.length < 4) return null;
    if (
      colorSpace !== 'srgb' &&
      colorSpace !== 'srgb-linear' &&
      colorSpace !== 'display-p3' &&
      colorSpace !== 'a98-rgb' &&
      colorSpace !== 'prophoto-rgb' &&
      colorSpace !== 'rec2020' &&
      colorSpace !== 'xyz' &&
      colorSpace !== 'xyz-d50' &&
      colorSpace !== 'xyz-d65'
    ) {
      return null;
    }
    var validated: string[] = [colorSpace];
    var slashSeen = false;
    for (var cpi = 1; cpi < colorParts.length; cpi++) {
      var cpart = colorParts[cpi]!;
      if (cpart === '/') {
        if (slashSeen || cpi < 4) return null;
        slashSeen = true;
        validated.push('/');
        continue;
      }
      var cbody = cpart.slice(-1) === '%' ? cpart.slice(0, -1) : cpart;
      var cnum = numericToken(cbody);
      if (cnum === null || cnum[2] !== '' || !isFinite(Number(cnum[1]))) return null;
      validated.push(cpart.toLowerCase());
    }
    if (validated.length < 4) return null;
    if (validated.length > 4 && validated[4] !== '/') return null;
    if (validated.length === 5) return null;
    return 'color(' + validated.join(' ') + ')';
  }
  if (hasTopLevelCommaColor(inner)) {
    if (name === 'rgb' || name === 'rgba') return parseRgbFunction(inner, name === 'rgba', false);
    return parseHslFunction(inner, name === 'hsla', false);
  }
  var tokens: string[] = [];
  var currentToken = '';
  var depth = 0;
  var seenSlash = false;
  for (var ti = 0; ti < inner.length; ti++) {
    var ch = inner.charAt(ti);
    if (ch === '(') depth++;
    else if (ch === ')') {
      depth--;
      if (depth < 0) return null;
    }
    if (depth === 0 && (ch === ',' || /\s/.test(ch))) {
      if (currentToken !== '') {
        if (seenSlash) return null;
        tokens.push(currentToken);
        currentToken = '';
      }
      continue;
    }
    if (depth === 0 && ch === '/') {
      if (currentToken !== '' || seenSlash || tokens.length !== 3) return null;
      seenSlash = true;
      continue;
    }
    currentToken += ch;
  }
  if (depth !== 0) return null;
  if (currentToken !== '') tokens.push(currentToken);
  if (tokens.length !== 3 && tokens.length !== 4) return null;
  if ((name === 'rgb' || name === 'hsl') && tokens.length !== 3) {
    if (!seenSlash && inner.indexOf('/') === -1) return null;
  }
  if (name === 'hsl' || name === 'hsla') {
    return parseHslFunction(tokens.join(', '), true, false);
  }
  var rgbChannels: number[] = [];
  var rgbPercent: boolean | null = null;
  for (var ci = 0; ci < 3; ci++) {
    var channelText = tokens[ci]!;
    var isPercent = false;
    var channelValue: number | null;
    if (channelText.indexOf('(') !== -1) {
      var channelKind = mathValueKind(channelText);
      if (channelKind !== 'number' && channelKind !== 'percentage' && channelKind !== 'mixed') {
        return null;
      }
      channelValue = evaluateMathNumberText(channelText, { fontSize: 16 });
      if (channelValue === null || !isFinite(channelValue)) return null;
      isPercent = channelKind === 'percentage' || channelKind === 'mixed';
    } else {
      isPercent = channelText.slice(-1) === '%';
      var token =
        channelText === 'none'
          ? null
          : numericToken(isPercent ? channelText.slice(0, -1) : channelText);
      if (token === null || token[2] !== '') return null;
      channelValue = Number(token[1]);
      if (!isFinite(channelValue) || channelValue < 0) return null;
    }
    if (isPercent) {
      if (channelValue < 0 || channelValue > 100) return null;
      channelValue *= 2.55;
    } else if (channelValue < 0 || channelValue > 255) {
      return null;
    }
    if (rgbPercent === null) rgbPercent = isPercent;
    else if (rgbPercent !== isPercent) return null;
    rgbChannels.push(channelValue);
  }
  var rgbAlpha: number | null | undefined;
  if (tokens.length === 4) {
    var alphaText = tokens[3]!;
    if (alphaText.indexOf('(') !== -1) {
      var alphaKind = mathValueKind(alphaText);
      if (alphaKind !== 'number' && alphaKind !== 'percentage' && alphaKind !== 'mixed') {
        return null;
      }
      rgbAlpha = evaluateMathNumberText(alphaText, { fontSize: 16 });
      if (rgbAlpha === null || rgbAlpha < 0 || rgbAlpha > 1) return null;
    } else {
      rgbAlpha = parseAlphaPart(alphaText);
    }
    if (rgbAlpha === null) return null;
  }
  return formatRgbColor(rgbChannels[0]!, rgbChannels[1]!, rgbChannels[2]!, rgbAlpha);
}

export function namedColorToRgb(name: string): string | null {
  if (COLOR_NAMES[name] !== undefined) return COLOR_NAMES[name];
  if (
    CSS_COLOR_SET[name] === true &&
    typeof zipHost.__zipParseColorValue === 'function' &&
    typeof zipHost.__zipSerializeCssColor === 'function'
  ) {
    try {
      var parsed = zipHost.__zipParseColorValue(name, null);
      if (parsed !== null && parsed !== undefined) {
        var out = zipHost.__zipSerializeCssColor(parsed, true);
        if (typeof out === 'string' && out !== '') {
          var srgb = /^color\(srgb\s+([0-9.]+)\s+([0-9.]+)\s+([0-9.]+)\)$/.exec(out);
          if (srgb !== null) {
            return (
              'rgb(' +
              Math.round(Number(srgb[1]!) * 255) +
              ', ' +
              Math.round(Number(srgb[2]!) * 255) +
              ', ' +
              Math.round(Number(srgb[3]!) * 255) +
              ')'
            );
          }
          return out;
        }
      }
    } catch (error) {}
  }
  return null;
}

export function parseRelativeRgbColor(raw: unknown): string | null {
  var text = String(raw).trim();
  if (!/^rgba?\(\s*from\b/i.test(text) || text.charAt(text.length - 1) !== ')') {
    return null;
  }
  var openIndex = text.indexOf('(');
  if (openIndex === -1) return null;
  var inner = text.slice(openIndex + 1, -1).trim();
  var tokens: string[] = [];
  var currentToken = '';
  var depth = 0;
  var sawSlash = false;
  for (var ti = 0; ti < inner.length; ti++) {
    var ch = inner.charAt(ti);
    if (ch === '(') depth++;
    else if (ch === ')') {
      depth--;
      if (depth < 0) return null;
    }
    if (depth === 0 && (ch === ',' || /\s/.test(ch))) {
      if (currentToken !== '') {
        tokens.push(currentToken);
        currentToken = '';
      }
      continue;
    }
    if (depth === 0 && ch === '/') {
      if (currentToken !== '' || sawSlash) return null;
      sawSlash = true;
      continue;
    }
    currentToken += ch;
  }
  if (depth !== 0) return null;
  if (currentToken !== '') tokens.push(currentToken);
  if (tokens.length < 5 || tokens[0]!.toLowerCase() !== 'from') return null;
  var originText = tokens[1]!;
  var origin = /^[a-z]+$/i.test(originText)
    ? namedColorToRgb(originText.toLowerCase()) || parseColor(originText)
    : parseColor(originText);
  if (origin === null) return null;
  var originMatch = /^rgba?\(\s*(\d+(?:\.\d+)?)\s*,\s*(\d+(?:\.\d+)?)\s*,\s*(\d+(?:\.\d+)?)/i.exec(
    origin,
  );
  if (originMatch === null) return null;
  var channels = {
    r: Number(originMatch[1]),
    g: Number(originMatch[2]),
    b: Number(originMatch[3]),
  };
  var results: number[] = [];
  for (var ci = 0; ci < 3; ci++) {
    var channelToken = tokens[2 + ci]!;
    var lowerChannel = channelToken.toLowerCase();
    var channelValue: number | null;
    if (lowerChannel === 'r') channelValue = channels.r;
    else if (lowerChannel === 'g') channelValue = channels.g;
    else if (lowerChannel === 'b') channelValue = channels.b;
    else if (channelToken.indexOf('(') !== -1) {
      var substituted = channelToken.replace(/\b([rgb])\b/gi, function (match, name: string) {
        var key = name.toLowerCase();
        if (key === 'r') return String(channels.r);
        if (key === 'g') return String(channels.g);
        return String(channels.b);
      });
      var kind = mathValueKind(substituted);
      if (kind !== 'number' && kind !== 'percentage' && kind !== 'mixed') return null;
      channelValue = evaluateMathNumberText(substituted, { fontSize: 16 });
      if (channelValue === null || !isFinite(channelValue)) return null;
      if (kind === 'percentage' || kind === 'mixed') channelValue *= 2.55;
    } else {
      var match = numericToken(lowerChannel);
      if (match === null || match[2] !== '') return null;
      channelValue = Number(match[1]);
      if (!isFinite(channelValue)) return null;
    }
    results.push(Math.min(255, Math.max(0, channelValue)) / 255);
  }
  return (
    'color(srgb ' +
    fmtNum(results[0]!) +
    ' ' +
    fmtNum(results[1]!) +
    ' ' +
    fmtNum(results[2]!) +
    ')'
  );
}

export function normalizeColor(
  raw: unknown,
  computed?: boolean,
  element?: Element | null,
): string | null {
  var text = String(raw).trim();
  var lower = text.toLowerCase();
  if (CMS_KEYWORDS[lower] === true) return lower;
  return parseColor(text, computed, element);
}

export function normalizePaint(raw: unknown, def: SvgDef | null): string | null {
  var text = String(raw).trim();
  var lower = text.toLowerCase();
  if (CMS_KEYWORDS[lower] === true) return lower;
  if (lower === 'none' || lower === 'context-fill' || lower === 'context-stroke') {
    return lower;
  }
  if (def && def.single) {
    var single = /^url\(\s*(.*?)\s*\)$/i.exec(text);
    if (single !== null && single[1] !== '') return 'url(' + single[1] + ')';
    return null;
  }
  var match = /^url\(\s*(.*?)\s*\)\s*(.*)$/i.exec(text);
  if (match !== null) {
    if (match[1] === '') return null;
    var rest = match[2]!.trim();
    if (rest === '') return 'url(' + match[1] + ')';
    var fallback = rest.toLowerCase() === 'none' ? 'none' : normalizeColor(rest);
    if (fallback === null) return null;
    return 'url(' + match[1] + ') ' + fallback;
  }
  return normalizeColor(text);
}

export function normalizeDasharray(
  raw: unknown,
  mode: string,
  ctx?: StyleCtx | null,
): string | null {
  var text = String(raw).trim();
  var lower = text.toLowerCase();
  if (CMS_KEYWORDS[lower] === true) return lower;
  if (lower === 'none') return 'none';
  var parts: string[] = [];
  var current = '';
  var depth = 0;
  for (var cursor = 0; cursor < text.length; cursor++) {
    var ch = text.charAt(cursor);
    if (ch === '(') depth++;
    else if (ch === ')' && depth > 0) depth--;
    if (depth === 0 && (ch === ',' || /\s/.test(ch))) {
      if (current !== '') {
        parts.push(current);
        current = '';
      }
      continue;
    }
    current += ch;
  }
  if (current !== '') parts.push(current);
  if (parts.length === 0) return null;
  var def: SvgDef = { kind: 'length', unitless: 'number', nonneg: true, initial: 'none' };
  var out: string[] = [];
  for (var index = 0; index < parts.length; index++) {
    var value = normalizeLength(def, parts[index], mode, ctx);
    if (value === null) return null;
    out.push(value);
  }
  return out.join(', ');
}

export function normalizePaintOrder(raw: unknown): string | null {
  var text = String(raw).trim();
  var lower = text.toLowerCase();
  if (CMS_KEYWORDS[lower] === true) return lower;
  if (lower === 'normal') return 'normal';
  var parts = lower.split(/\s+/);
  var defaultOrder = ['fill', 'stroke', 'markers'];
  var seen: Record<string, boolean> = {};
  for (var index = 0; index < parts.length; index++) {
    var part = parts[index]!;
    if (defaultOrder.indexOf(part) === -1 || seen[part] === true) return null;
    seen[part] = true;
  }
  var full = parts.slice();
  for (var d = 0; d < defaultOrder.length; d++) {
    if (seen[defaultOrder[d]!] !== true) full.push(defaultOrder[d]!);
  }
  for (var length = 1; length <= parts.length; length++) {
    var prefix = parts.slice(0, length);
    var expanded = prefix.slice();
    for (var e = 0; e < defaultOrder.length; e++) {
      if (prefix.indexOf(defaultOrder[e]!) === -1) expanded.push(defaultOrder[e]!);
    }
    if (expanded.join(' ') === full.join(' ')) return prefix.join(' ');
  }
  return full.join(' ');
}
