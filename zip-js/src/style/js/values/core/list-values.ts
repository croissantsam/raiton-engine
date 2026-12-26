import { WIDE_KEYWORDS } from './declaration-grammars';
import { mathValueKind } from './math-canonical';
import { parseColor } from './normalize-color';
import { evaluateCalcNumber, evaluateMathNumberText } from './zoom-value';
import { computedContentFromRaw, scanTokens, serializeSymbols, splitArgs } from './content-values';
import type { CvToken } from './content-values';
import { find } from './properties';
import type { StyleItem } from './computed-values-types';
import type { StyleCtx } from './state';

var WIDE = /^(?:inherit|initial|unset|revert|revert-layer)$/;

var GRADIENT_NAMES: Record<string, boolean> = {
  'linear-gradient': true,
  'repeating-linear-gradient': true,
  'radial-gradient': true,
  'repeating-radial-gradient': true,
  'conic-gradient': true,
  'repeating-conic-gradient': true,
};

var PREDEFINED_COUNTER_STYLES: Record<string, boolean> = {
  disc: true,
  circle: true,
  square: true,
  'disclosure-open': true,
  'disclosure-closed': true,
  decimal: true,
  'decimal-leading-zero': true,
  'arabic-indic': true,
  armenian: true,
  'upper-armenian': true,
  'lower-armenian': true,
  bengali: true,
  cambodian: true,
  'cjk-decimal': true,
  devanagari: true,
  georgian: true,
  gujarati: true,
  gurmukhi: true,
  hebrew: true,
  kannada: true,
  khmer: true,
  lao: true,
  malayalam: true,
  mongolian: true,
  myanmar: true,
  oriya: true,
  persian: true,
  'lower-roman': true,
  'upper-roman': true,
  tamil: true,
  telugu: true,
  thai: true,
  tibetan: true,
  'lower-alpha': true,
  'lower-latin': true,
  'upper-alpha': true,
  'upper-latin': true,
  'lower-greek': true,
  hiragana: true,
  'hiragana-iroha': true,
  katakana: true,
  'katakana-iroha': true,
  'cjk-earthly-branch': true,
  'cjk-heavenly-stem': true,
  'ethiopic-numeric': true,
  'japanese-formal': true,
  'japanese-informal': true,
  'korean-hangul-formal': true,
  'korean-hanja-formal': true,
  'korean-hanja-informal': true,
  'simp-chinese-formal': true,
  'simp-chinese-informal': true,
  'trad-chinese-formal': true,
  'trad-chinese-informal': true,
};

var MATH_FUNCTION =
  /^(?:calc|min|max|clamp|progress|round|mod|rem|abs|sign|pow|sqrt|hypot|log|exp|sin|cos|tan|asin|acos|atan|atan2)$/i;

function isIntegerToken(token: CvToken): boolean {
  if (token.kind === 'string' || token.kind === 'comma' || token.kind === 'slash') return false;
  var raw = token.raw.trim();
  if (/^[+-]?\d+$/.test(raw)) return true;
  if (token.kind === 'function' && MATH_FUNCTION.test(token.name)) {
    return mathValueKind(raw) === 'number';
  }
  return false;
}

function canonicalIntegerToken(token: CvToken): string {
  var raw = token.raw.trim();
  if (/^[+-]?\d+$/.test(raw)) return String(parseInt(raw, 10));
  return raw;
}

function isReservedCounterName(raw: string): boolean {
  var lower = raw.toLowerCase();
  return WIDE_KEYWORDS[lower] === true || lower === 'none' || lower === 'default';
}

function isValidCounterName(token: CvToken): boolean {
  if (token.kind !== 'ident') return false;
  if (/^[+-]?\d+$/.test(token.raw.trim())) return false;
  return !isReservedCounterName(token.raw);
}

function canonicalListTypeIdent(token: CvToken): string {
  var lower = token.raw.toLowerCase();
  if (lower === 'none') return 'none';
  if (PREDEFINED_COUNTER_STYLES[lower] === true) return lower;
  return token.raw;
}

function checkCounterProperty(name: string, text: string, allowReversed: boolean): string | null {
  var lower = text.toLowerCase();
  if (WIDE_KEYWORDS[lower] === true) return lower;
  if (lower === 'none') return 'none';
  var tokens = scanTokens(text);
  if (tokens === null || tokens.length === 0) return null;
  var defaultValue = name === 'counter-increment' ? '1' : '0';
  var out: string[] = [];
  var index = 0;
  while (index < tokens.length) {
    var token = tokens[index]!;
    var label: string;
    var reversed = false;
    if (token.kind === 'function' && token.name === 'reversed') {
      if (!allowReversed) return null;
      var innerTokens = scanTokens(token.inner);
      if (innerTokens === null || innerTokens.length !== 1) return null;
      var innerToken = innerTokens[0]!;
      if (!isValidCounterName(innerToken)) return null;
      label = 'reversed(' + innerToken.raw + ')';
      reversed = true;
      index++;
    } else if (isValidCounterName(token)) {
      label = token.raw;
      index++;
    } else {
      return null;
    }
    var value: string | null = null;
    if (index < tokens.length && isIntegerToken(tokens[index]!)) {
      value = canonicalIntegerToken(tokens[index]!);
      index++;
    } else if (!reversed) {
      value = defaultValue;
    }
    out.push(value === null ? label : label + ' ' + value);
  }
  return out.join(' ');
}

export function checkCounterReset(text: string): string | null {
  return checkCounterProperty('counter-reset', text, true);
}

export function checkCounterIncrement(text: string): string | null {
  return checkCounterProperty('counter-increment', text, false);
}

export function checkCounterSet(text: string): string | null {
  return checkCounterProperty('counter-set', text, false);
}

export function checkListStyleType(text: string): string | null {
  var lower = text.toLowerCase();
  if (WIDE_KEYWORDS[lower] === true) return lower;
  var tokens = scanTokens(text);
  if (tokens === null || tokens.length !== 1) return null;
  var token = tokens[0]!;
  if (token.kind === 'ident') {
    if (token.raw.toLowerCase() === 'none') return 'none';
    if (!isValidCounterName(token)) return null;
    return canonicalListTypeIdent(token);
  }
  if (token.kind === 'string') return token.raw;
  if (token.kind === 'function' && token.name === 'symbols') {
    return serializeSymbols(token.inner);
  }
  return null;
}

function normalizeGradientArg(arg: string): string | null {
  var tokens = scanTokens(arg);
  if (tokens === null || tokens.length === 0) return null;
  var parts: string[] = [];
  for (var index = 0; index < tokens.length; index++) {
    var token = tokens[index]!;
    if (token.kind === 'comma' || token.kind === 'slash') return null;
    var color = parseColor(token.raw.trim());
    if (color !== null) {
      parts.push(color);
      continue;
    }
    parts.push(token.raw);
  }
  return parts.join(' ');
}

function normalizeSpecifiedGradient(token: CvToken): string | null {
  var args = splitArgs(token.inner);
  if (args === null || args.length === 0) return null;
  var out: string[] = [];
  for (var index = 0; index < args.length; index++) {
    var normalized = normalizeGradientArg(args[index]!);
    if (normalized === null) return null;
    out.push(normalized);
  }
  return token.name + '(' + out.join(', ') + ')';
}

function normalizeListImageToken(token: CvToken): string | null {
  if (token.kind !== 'function') return null;
  if (token.name === 'url') {
    var inner = token.inner.trim();
    return inner === '' ? null : 'url(' + inner + ')';
  }
  if (GRADIENT_NAMES[token.name] === true) return normalizeSpecifiedGradient(token);
  return null;
}

export function checkListStyleImage(text: string): string | null {
  var lower = text.toLowerCase();
  if (WIDE_KEYWORDS[lower] === true) return lower;
  if (lower === 'none') return 'none';
  var tokens = scanTokens(text);
  if (tokens === null || tokens.length !== 1) return null;
  return normalizeListImageToken(tokens[0]!);
}

interface ListStyleParts {
  position: string | null;
  image: string | null;
  type: string | null;
}

interface ListStyleCandidate {
  role: 'position' | 'image' | 'type';
  value: string;
}

function listStyleCandidates(token: CvToken): ListStyleCandidate[] {
  var candidates: ListStyleCandidate[] = [];
  if (token.kind === 'ident') {
    var lower = token.raw.toLowerCase();
    if (lower === 'inside' || lower === 'outside') {
      candidates.push({ role: 'position', value: lower });
    }
    if (lower === 'none') {
      candidates.push({ role: 'type', value: 'none' });
      candidates.push({ role: 'image', value: 'none' });
    } else if (isValidCounterName(token)) {
      candidates.push({ role: 'type', value: canonicalListTypeIdent(token) });
    }
    return candidates;
  }
  if (token.kind === 'string') {
    candidates.push({ role: 'type', value: token.raw });
    return candidates;
  }
  if (token.kind === 'function') {
    if (token.name === 'symbols') {
      var symbols = serializeSymbols(token.inner);
      if (symbols !== null) candidates.push({ role: 'type', value: symbols });
      return candidates;
    }
    var image = normalizeListImageToken(token);
    if (image !== null) candidates.push({ role: 'image', value: image });
  }
  return candidates;
}

function assignListStyleTokens(
  tokens: CvToken[],
  index: number,
  parts: ListStyleParts,
): ListStyleParts | null {
  if (index >= tokens.length) return parts;
  var candidates = listStyleCandidates(tokens[index]!);
  for (var c = 0; c < candidates.length; c++) {
    var candidate = candidates[c]!;
    if (parts[candidate.role] !== null) continue;
    var next: ListStyleParts = {
      position: parts.position,
      image: parts.image,
      type: parts.type,
    };
    next[candidate.role] = candidate.value;
    var result = assignListStyleTokens(tokens, index + 1, next);
    if (result !== null) return result;
  }
  return null;
}

export function expandListStyleShorthand(text: string): Array<[string, string]> | null {
  var trimmed = text.trim();
  if (trimmed === '') return null;
  var lower = trimmed.toLowerCase();
  if (WIDE.test(lower)) {
    return [
      ['list-style-position', lower],
      ['list-style-image', lower],
      ['list-style-type', lower],
    ];
  }
  if (/var\(|env\(|attr\(/i.test(trimmed)) return null;
  var tokens = scanTokens(trimmed);
  if (tokens === null || tokens.length === 0) return null;
  var parts = assignListStyleTokens(tokens, 0, { position: null, image: null, type: null });
  if (parts === null) return null;
  return [
    ['list-style-position', parts.position === null ? 'outside' : parts.position],
    ['list-style-image', parts.image === null ? 'none' : parts.image],
    ['list-style-type', parts.type === null ? 'disc' : parts.type],
  ];
}

export function listStyleShorthandValue(get: (longhand: string) => string): string {
  var position = get('list-style-position');
  var image = get('list-style-image');
  var type = get('list-style-type');
  if (position === '' || image === '' || type === '') return '';
  var positionLower = position.toLowerCase();
  var imageLower = image.toLowerCase();
  var typeLower = type.toLowerCase();
  if (WIDE.test(positionLower) && positionLower === imageLower && positionLower === typeLower) {
    return positionLower;
  }
  if (WIDE.test(positionLower) || WIDE.test(imageLower) || WIDE.test(typeLower)) return '';
  if (typeLower === 'none' && imageLower === 'none') {
    if (positionLower === 'inside') return 'inside none';
    if (positionLower === 'outside') return 'none';
    return position + ' none';
  }
  var parts: string[] = [];
  var typeLooksLikePosition = typeLower === 'inside' || typeLower === 'outside';
  if (
    positionLower === 'inside' ||
    (positionLower === 'outside' && typeLooksLikePosition) ||
    (positionLower !== 'inside' && positionLower !== 'outside')
  ) {
    parts.push(position);
  }
  if (imageLower !== 'none') parts.push(image);
  if (typeLower === 'none') {
    if (imageLower !== 'none') parts.push('none');
  } else if (typeLower !== 'disc') {
    parts.push(type);
  }
  if (parts.length === 0) return 'outside';
  return parts.join(' ');
}

function computedCounterInteger(raw: string, ctx: StyleCtx, element: Element): string | null {
  if (/^[+-]?\d+$/.test(raw)) return String(parseInt(raw, 10));
  var value = evaluateCalcNumber(raw, ctx, element);
  if (value === null) value = evaluateMathNumberText(raw, ctx, element);
  if (value === null || !isFinite(value)) return null;
  return String(Math.round(value));
}

function finalizeCounterProperty(
  items: StyleItem[],
  name: string,
  defaultNumber: string,
  ctx: StyleCtx,
  element: Element,
): void {
  var position = find(items, name);
  if (position === -1) return;
  var raw = String(items[position]!.value).trim();
  var lower = raw.toLowerCase();
  if (lower === 'none' || WIDE.test(lower)) return;
  var tokens = scanTokens(raw);
  if (tokens === null || tokens.length === 0) return;
  var out: string[] = [];
  var index = 0;
  while (index < tokens.length) {
    var token = tokens[index]!;
    var label: string;
    var reversed = false;
    if (token.kind === 'function' && token.name === 'reversed') {
      label = 'reversed(' + token.inner.trim() + ')';
      reversed = true;
    } else if (token.kind === 'ident') {
      label = token.raw;
    } else {
      return;
    }
    index++;
    if (index < tokens.length && isIntegerToken(tokens[index]!)) {
      var rawValue = tokens[index]!.raw.trim();
      index++;
      var computed = computedCounterInteger(rawValue, ctx, element);
      out.push(label + ' ' + (computed === null ? rawValue : computed));
    } else if (!reversed) {
      out.push(label + ' ' + defaultNumber);
    } else {
      out.push(label);
    }
  }
  if (out.length > 0) items[position]!.value = out.join(' ');
}

export function finalizeListValues(items: StyleItem[], ctx: StyleCtx, element: Element): void {
  finalizeCounterProperty(items, 'counter-reset', '0', ctx, element);
  finalizeCounterProperty(items, 'counter-increment', '1', ctx, element);
  finalizeCounterProperty(items, 'counter-set', '0', ctx, element);
  var imagePosition = find(items, 'list-style-image');
  if (imagePosition !== -1) {
    var imageRaw = String(items[imagePosition]!.value).trim();
    var imageLower = imageRaw.toLowerCase();
    if (imageLower !== 'none' && !WIDE.test(imageLower) && /gradient\(/i.test(imageRaw)) {
      items[imagePosition]!.value = computedContentFromRaw(imageRaw, ctx);
    }
  }
}
