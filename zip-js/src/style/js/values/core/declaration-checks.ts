import {
  calcExpression,
  fmtNum,
  isLengthUnit,
  lengthFactor,
  numericToken,
} from './normalize-length';
import { canonicalMathValue, mathValueKind } from './math-canonical';
import { evaluateMathNumberText, isValidLengthMath, simplifyMathNumberText } from './zoom-value';
import { mathType } from './shorthands';
import { MATH_FUNCTION, WIDE_KEYWORDS, balanced, colorTokens } from './declaration-grammars';
import { prepareBackgroundImageValue } from './gradient-values';

export function checkOpacity(text: string): string | null {
  var lower = text.toLowerCase();
  if (WIDE_KEYWORDS[lower] === true) return lower;
  if (/var\(|env\(|attr\(/.test(lower)) return text;
  if (MATH_FUNCTION.test(lower)) {
    var closed = text;
    var openParens = 0;
    for (var charIndex = 0; charIndex < closed.length; charIndex++) {
      if (closed.charAt(charIndex) === '(') openParens++;
      else if (closed.charAt(charIndex) === ')') openParens--;
    }
    while (openParens-- > 0) closed += ')';
    if (!balanced(closed)) return null;
    var opacityKind = mathValueKind(closed);
    if (opacityKind !== 'number' && opacityKind !== 'percentage') return null;
    return canonicalMathValue(closed);
  }
  var match = /^[+]?(?:\d+(?:\.\d+)?|\.\d+)(?:e[+-]?\d+)?%?$/i.exec(lower);
  if (match === null) return null;
  var isPercent = lower.charAt(lower.length - 1) === '%';
  var amount = Number(isPercent ? lower.slice(0, -1) : lower);
  if (!isFinite(amount)) return null;
  return fmtNum(isPercent ? amount / 100 : amount);
}

// `text-size-adjust` takes `auto`, `none` or a non-negative percentage. A
// math function must resolve to a percentage.
export function checkTextSizeAdjust(text: string): string | null {
  var lower = text.toLowerCase();
  if (WIDE_KEYWORDS[lower] === true) return lower;
  if (/var\(|env\(|attr\(/.test(lower)) return text;
  if (lower === 'auto' || lower === 'none') return lower;
  if (MATH_FUNCTION.test(lower)) {
    if (!balanced(text) || mathValueKind(text) !== 'percentage') return null;
    var percentValue = evaluateMathNumberText(text, { fontSize: 16 }, null, true);
    if (percentValue !== null && percentValue < 0) return null;
    return canonicalMathValue(text);
  }
  var match = /^([+]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?)%$/i.exec(lower);
  if (match === null) return null;
  var amount = Number(match[1]);
  if (!isFinite(amount) || amount < 0) return null;
  return fmtNum(amount) + '%';
}

var LINK_PARAM_TYPES: Record<string, boolean> = {
  color: true,
  length: true,
  percentage: true,
  number: true,
  integer: true,
  angle: true,
  time: true,
  resolution: true,
  string: true,
  url: true,
  image: true,
  'custom-ident': true,
  'dashed-ident': true,
  ident: true,
  frequency: true,
  flex: true,
  'length-percentage': true,
};

function linkParamName(name: string): boolean {
  if (name === 'color' || name === 'accent-color') return true;
  return /^--[A-Za-z0-9_\-\u0080-\uffff]*$/.test(name);
}

function bareLinkParamType(token: string): string | null {
  var trimmed = token.trim();
  if (trimmed.charAt(0) !== '<' || trimmed.charAt(trimmed.length - 1) !== '>') return null;
  var name = trimmed.slice(1, -1).trim().toLowerCase();
  if (LINK_PARAM_TYPES[name] !== true) return null;
  return '<' + name + '>';
}

function linkParamType(text: string): string | null {
  var trimmed = text.trim();
  if (trimmed === '') return '';
  if (trimmed.slice(0, 5).toLowerCase() === 'type(' && trimmed.charAt(trimmed.length - 1) === ')') {
    var inner = trimmed.slice(5, -1).trim();
    if (inner === '') return null;
    var parts = inner.split('|');
    var components: string[] = [];
    for (var index = 0; index < parts.length; index++) {
      var component = bareLinkParamType(parts[index]!);
      if (component === null) return null;
      components.push(component);
    }
    if (components.length === 1) return components[0];
    return 'type(' + components.join(' | ') + ')';
  }
  return bareLinkParamType(trimmed);
}

function matchingLinkParen(text: string, open: number): number {
  var depth = 0;
  var quote = '';
  for (var index = open; index < text.length; index++) {
    var ch = text.charAt(index);
    if (quote !== '') {
      if (ch === '\\') index++;
      else if (ch === quote) quote = '';
      continue;
    }
    if (ch === '"' || ch === "'") quote = ch;
    else if (ch === '(') depth++;
    else if (ch === ')') {
      depth--;
      if (depth === 0) return index;
    }
  }
  return -1;
}

function linkParamColon(text: string): number {
  var depth = 0;
  var quote = '';
  for (var index = 0; index < text.length; index++) {
    var ch = text.charAt(index);
    if (quote !== '') {
      if (ch === '\\') index++;
      else if (ch === quote) quote = '';
      continue;
    }
    if (ch === '"' || ch === "'") quote = ch;
    else if (ch === '(') depth++;
    else if (ch === ')') depth--;
    else if (ch === ':' && depth === 0) return index;
  }
  return -1;
}

function linkParamFunction(
  text: string,
  start: number,
): { end: number; canonical: string } | null {
  if (text.slice(start, start + 6).toLowerCase() !== 'param(') return null;
  var close = matchingLinkParen(text, start + 5);
  if (close === -1) return null;
  var inner = text.slice(start + 6, close).trim();
  var colon = linkParamColon(inner);
  if (colon === -1) return null;
  var head = inner.slice(0, colon).trim();
  var value = inner.slice(colon + 1).trim();
  var name = '';
  var rest = '';
  if (head.slice(0, 6).toLowerCase() === 'ident(') {
    var nameClose = matchingLinkParen(head, 5);
    if (nameClose === -1) return null;
    var quoted = head.slice(6, nameClose).trim();
    var quote = quoted.charAt(0);
    if (
      (quote !== '"' && quote !== "'") ||
      quoted.length < 2 ||
      quoted.charAt(quoted.length - 1) !== quote
    ) {
      return null;
    }
    name = quoted.slice(1, -1);
    rest = head.slice(nameClose + 1).trim();
  } else {
    var space = head.search(/\s/);
    if (space === -1) name = head;
    else {
      name = head.slice(0, space);
      rest = head.slice(space).trim();
    }
  }
  if (!linkParamName(name)) return null;
  var type = linkParamType(rest);
  if (type === null) return null;
  var canonical = 'param(' + name + (type === '' ? '' : ' ' + type) + ': ' + value + ')';
  return { end: close + 1, canonical: canonical };
}

function splitLinkParamList(text: string): string[] | null {
  var parts: string[] = [];
  var current = '';
  var depth = 0;
  var quote = '';
  for (var index = 0; index < text.length; index++) {
    var ch = text.charAt(index);
    current += ch;
    if (quote !== '') {
      if (ch === '\\' && index + 1 < text.length) {
        index++;
        current += text.charAt(index);
      } else if (ch === quote) quote = '';
      continue;
    }
    if (ch === '"' || ch === "'") quote = ch;
    else if (ch === '(') depth++;
    else if (ch === ')') {
      depth--;
      if (depth < 0) return null;
    } else if (ch === ',' && depth === 0) {
      parts.push(current.slice(0, -1));
      current = '';
    }
  }
  if (depth !== 0 || quote !== '') return null;
  parts.push(current);
  return parts;
}

// `link-parameters` takes `none` or a comma-separated list of `param()`
// functions. Each has a dashed-ident or `ident()` name, an optional type and a
// colon before its value; the value may be empty.
export function checkLinkParameters(text: string): string | null {
  if (text.toLowerCase() === 'none') return 'none';
  var parts = splitLinkParamList(text);
  if (parts === null || parts.length === 0) return null;
  var out: string[] = [];
  for (var index = 0; index < parts.length; index++) {
    var part = parts[index]!.trim();
    if (part === '') return null;
    var parsed = linkParamFunction(part, 0);
    if (parsed === null || parsed.end !== part.length) return null;
    out.push(parsed.canonical);
  }
  return out.join(', ');
}

// Canonicalizes `param()` URL modifiers and rejects an invalid modifier.
export function normalizeLinkParamModifiers(text: string): string | null {
  var out = '';
  var index = 0;
  var quote = '';
  while (index < text.length) {
    var ch = text.charAt(index);
    if (quote !== '') {
      out += ch;
      if (ch === '\\' && index + 1 < text.length) {
        index++;
        out += text.charAt(index);
      } else if (ch === quote) quote = '';
      index++;
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      out += ch;
      index++;
      continue;
    }
    if (text.slice(index, index + 6).toLowerCase() === 'param(') {
      var parsed = linkParamFunction(text, index);
      if (parsed === null) return null;
      out += parsed.canonical;
      index = parsed.end;
      continue;
    }
    out += ch;
    index++;
  }
  return out;
}

// `will-change` takes `auto`, or a comma-separated list of animateable
// features: `scroll-position`, `contents` or a `<custom-ident>`. The list
// excludes the CSS-wide keywords, `default` and the property's own keywords.
var WILL_CHANGE_KEYWORDS: Record<string, boolean> = {
  initial: true,
  inherit: true,
  unset: true,
  revert: true,
  'revert-layer': true,
  'revert-rule': true,
  default: true,
  'will-change': true,
  none: true,
  all: true,
  auto: true,
  'scroll-position': true,
  contents: true,
};

export function checkWillChange(text: string): string | null {
  var lower = text.toLowerCase();
  if (WIDE_KEYWORDS[lower] === true) return lower;
  if (/var\(|env\(|attr\(/.test(lower)) return text;
  if (lower === 'auto') return 'auto';
  var parts: string[] = [];
  var current = '';
  for (var index = 0; index <= text.length; index++) {
    var ch = index < text.length ? text.charAt(index) : ',';
    if (ch === ',') {
      parts.push(current.trim());
      current = '';
      continue;
    }
    current += ch;
  }
  if (parts.length === 0) return null;
  var out: string[] = [];
  for (var partIndex = 0; partIndex < parts.length; partIndex++) {
    var token = parts[partIndex]!;
    if (token === '' || /[ \t\n\r\f]/.test(token)) return null;
    var tokenLower = token.toLowerCase();
    if (tokenLower === 'scroll-position' || tokenLower === 'contents') {
      out.push(tokenLower);
      continue;
    }
    if (WILL_CHANGE_KEYWORDS[tokenLower] === true) return null;
    if (!/^(?:--|-?[A-Za-z_])[A-Za-z0-9_-]*$/.test(token)) return null;
    out.push(token);
  }
  return out.length === 0 ? null : out.join(', ');
}

// `color-scheme` takes `normal`, or a list of scheme idents with an optional
// `only` keyword at the start or the end. CSS-wide keywords, `default` and
// `normal` cannot join a list. Serialization moves `only` to the end.
var COLOR_SCHEME_RESERVED: Record<string, boolean> = {
  initial: true,
  inherit: true,
  unset: true,
  revert: true,
  'revert-layer': true,
  'revert-rule': true,
  default: true,
};

export function checkColorScheme(text: string): string | null {
  var lower = text.toLowerCase();
  if (WIDE_KEYWORDS[lower] === true) return lower;
  if (/var\(|env\(|attr\(/i.test(lower)) return text;
  var tokens = colorTokens(text);
  if (tokens.length === 0) return null;
  var onlyCount = 0;
  var onlyIndex = -1;
  var parts: string[] = [];
  for (var index = 0; index < tokens.length; index++) {
    var raw = tokens[index]!;
    var tokenLower = raw.toLowerCase();
    if (tokenLower === 'only') {
      onlyCount++;
      onlyIndex = index;
      continue;
    }
    if (COLOR_SCHEME_RESERVED[tokenLower] === true) return null;
    if (tokenLower === 'normal') {
      return tokens.length === 1 ? 'normal' : null;
    }
    if (!/^-?[A-Za-z_][A-Za-z0-9_-]*$/.test(raw)) return null;
    parts.push(tokenLower === 'light' || tokenLower === 'dark' ? tokenLower : raw);
  }
  if (parts.length === 0 || onlyCount > 1) return null;
  if (onlyCount === 1 && onlyIndex !== 0 && onlyIndex !== tokens.length - 1) return null;
  return onlyCount === 1 ? parts.join(' ') + ' only' : parts.join(' ');
}

// `tab-size` takes a non-negative number or length, and a `calc()` of one of
// those. A percentage and a mixed sum are invalid.
export function checkTabSize(text: string): string | null {
  var lower = text.toLowerCase();
  if (WIDE_KEYWORDS[lower] === true) return lower;
  if (/var\(|env\(|attr\(/.test(lower)) return text;
  if (MATH_FUNCTION.test(lower)) {
    if (!balanced(text)) return null;
    var tabKind = mathValueKind(text);
    if (tabKind !== 'number' && tabKind !== 'length') return null;
    return canonicalMathValue(text);
  }
  var match = /^([+]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?)(%?|[a-z]*)$/i.exec(lower);
  if (match === null) return null;
  var number = Number(match[1]);
  if (!isFinite(number) || number < 0) return null;
  var unit = match[2]!;
  if (unit === '%') return null;
  if (unit !== '' && lengthFactor(unit, { fontSize: 16 }) === null) return null;
  return text;
}

// `letter-spacing` takes `normal`, a length, a percentage or a `calc()` of a
// length or percentage. A mixed sum with a number is invalid.
export function checkLetterSpacing(text: string): string | null {
  var lower = text.toLowerCase();
  if (WIDE_KEYWORDS[lower] === true) return lower;
  if (/var\(|env\(|attr\(/.test(lower)) return text;
  if (lower === 'normal') return lower;
  if (
    /^(?:calc|min|max|clamp|progress|abs|sign|round|mod|rem|pow|sqrt|hypot|log|exp|sin|cos|tan|asin|acos|atan|atan2)\(/i.test(
      lower,
    )
  ) {
    var closedSpacing = text;
    var openSpacing = 0;
    for (var spacingIndex = 0; spacingIndex < closedSpacing.length; spacingIndex++) {
      if (closedSpacing.charAt(spacingIndex) === '(') openSpacing++;
      else if (closedSpacing.charAt(spacingIndex) === ')') openSpacing--;
    }
    while (openSpacing-- > 0) closedSpacing += ')';
    if (!balanced(closedSpacing)) return null;
    var spacingType = mathValueKind(closedSpacing);
    if (spacingType === 'length' || spacingType === 'percentage' || spacingType === 'mixed') {
      return canonicalMathValue(closedSpacing);
    }
    return null;
  }
  var spacingMatch = /^([+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?)(%?|[a-z]*)$/i.exec(lower);
  if (spacingMatch === null) return null;
  var spacingNumber = Number(spacingMatch[1]);
  if (!isFinite(spacingNumber)) return null;
  var spacingUnit = spacingMatch[2]!;
  if (spacingUnit === '') return spacingNumber === 0 ? '0px' : null;
  if (spacingUnit !== '%' && lengthFactor(spacingUnit, { fontSize: 16 }) === null) return null;
  return text;
}

// `outline-offset` takes one length, a `calc()` or a math function. A
// percentage, a mixed type and an invalid math call are rejected.
export function checkOutlineOffset(text: string): string | null {
  var lower = text.toLowerCase();
  if (WIDE_KEYWORDS[lower] === true) return lower;
  if (/var\(|env\(|attr\(/i.test(lower)) return text;
  if (lower === 'inset') return 'inset';
  if (MATH_FUNCTION.test(lower)) {
    if (!balanced(text)) return null;
    if (mathType(text) !== 'length') return null;
    if (!isValidLengthMath(text, { fontSize: 16 })) return null;
    return canonicalMathValue(text) ?? text;
  }
  var match = numericToken(text);
  if (match === null) return null;
  var number = Number(match[1]);
  var unit = match[2]!.toLowerCase();
  if (!isFinite(number)) return null;
  if (unit === '') return number === 0 ? '0px' : null;
  if (unit === '%') return null;
  if (unit !== 'px' && lengthFactor(unit, { fontSize: 16 }) === null) return null;
  return text;
}

// `scale` takes `none`, one to three numbers or percentages. A math function
// with constant arguments folds to its numeric value in `calc()`.
function translateComponent(token: string, allowPercent: boolean): string | null {
  if (/^(?:calc|min|max|clamp)\(/i.test(token)) {
    if (!balanced(token) || token.charAt(token.length - 1) !== ')') return null;
    var kind = mathValueKind(token);
    if (kind === 'length' || (allowPercent && (kind === 'percentage' || kind === 'mixed'))) {
      return canonicalMathValue(token);
    }
    return null;
  }
  var match = numericToken(token);
  if (match === null) return null;
  var number = Number(match[1]);
  if (!isFinite(number)) return null;
  var unit = match[2]!.toLowerCase();
  if (unit === '') return number === 0 ? '0px' : null;
  if (unit === '%') return allowPercent ? fmtNum(number) + '%' : null;
  if (!isLengthUnit(unit)) return null;
  return fmtNum(number) + unit;
}

// `translate` takes `none` or one to three length-percentage values, with a
// length-only third value. A trailing zero px value is omitted in serialization.
export function checkTranslate(text: string): string | null {
  var lower = text.toLowerCase();
  if (WIDE_KEYWORDS[lower] === true) return lower;
  if (lower === 'none') return 'none';
  if (/var\(|env\(|attr\(/i.test(lower)) return text;
  var tokens = colorTokens(text);
  if (tokens.length < 1 || tokens.length > 3) return null;
  var x = translateComponent(tokens[0]!, true);
  if (x === null) return null;
  if (tokens.length === 1) return x;
  var y = translateComponent(tokens[1]!, true);
  if (y === null) return null;
  if (tokens.length === 2) return y === '0px' ? x : x + ' ' + y;
  var z = translateComponent(tokens[2]!, false);
  if (z === null) return null;
  if (z === '0px') return y === '0px' ? x : x + ' ' + y;
  return x + ' ' + y + ' ' + z;
}

// Positional offsets take `auto` or a length-percentage value; `calc()`
// nesting folds to its canonical form.
export function checkInsetOffset(text: string): string | null {
  var lower = text.toLowerCase();
  if (WIDE_KEYWORDS[lower] === true) return lower;
  if (/var\(|env\(|attr\(/.test(lower)) return text;
  if (lower === 'auto') return 'auto';
  if (/^(?:calc|min|max|clamp|progress)\(/i.test(text)) {
    if (!balanced(text) || text.charAt(text.length - 1) !== ')') return null;
    var kind = mathValueKind(text);
    if (kind !== 'length' && kind !== 'percentage' && kind !== 'mixed') return null;
    return canonicalMathValue(text);
  }
  var match = numericToken(text);
  if (match === null) return null;
  var number = Number(match[1]);
  if (!isFinite(number)) return null;
  var unit = match[2]!.toLowerCase();
  if (unit === '') return number === 0 ? '0px' : null;
  if (unit !== '%' && !isLengthUnit(unit)) return null;
  return fmtNum(number) + unit;
}

// Time properties accept a time or a math function of time. Only a math value
// is normalized here; other values keep the previous pass-through behavior.
export function checkTimeMath(text: string): string | null {
  var lower = text.toLowerCase();
  if (WIDE_KEYWORDS[lower] === true) return lower;
  if (/var\(|env\(|attr\(/.test(lower)) return text;
  if (!/(?:calc|min|max|clamp)\(/i.test(text)) return text;
  var closed = text;
  var openParens = 0;
  for (var charIndex = 0; charIndex < closed.length; charIndex++) {
    if (closed.charAt(charIndex) === '(') openParens++;
    else if (closed.charAt(charIndex) === ')') openParens--;
    if (openParens < 0) return null;
  }
  while (openParens-- > 0) closed += ')';
  if (mathValueKind(closed) !== 'time') return null;
  return canonicalMathValue(closed);
}

function rewriteResolutionMath(text: string): string | null {
  var out = '';
  var index = 0;
  while (index < text.length) {
    var ch = text.charAt(index);
    if (ch === '"' || ch === "'") {
      var end = index + 1;
      while (end < text.length && text.charAt(end) !== ch) {
        if (text.charAt(end) === '\\') end++;
        end++;
      }
      if (end < text.length) end++;
      out += text.slice(index, end);
      index = end;
      continue;
    }
    if (/[a-z-]/i.test(ch) && (index === 0 || !/[a-z0-9-]/i.test(text.charAt(index - 1)))) {
      var nameMatch = /^[a-z][a-z0-9-]*/i.exec(text.slice(index));
      if (nameMatch !== null && text.charAt(index + nameMatch[0].length) === '(') {
        var lowerName = nameMatch[0].toLowerCase();
        if (
          lowerName === 'calc' ||
          lowerName === 'min' ||
          lowerName === 'max' ||
          lowerName === 'clamp'
        ) {
          var depth = 0;
          var close = index + nameMatch[0].length;
          for (; close < text.length; close++) {
            var symbol = text.charAt(close);
            if (symbol === '(') depth++;
            else if (symbol === ')') {
              depth--;
              if (depth === 0) break;
            }
          }
          if (close < text.length) {
            var token = text.slice(index, close + 1);
            if (balanced(token) && mathType(token) === 'resolution') {
              var canonical = canonicalMathValue(token);
              if (canonical === null) return null;
              out += canonical;
              index = close + 1;
              continue;
            }
          }
        }
      }
      if (nameMatch === null) {
        out += ch;
        index++;
      } else {
        out += nameMatch[0];
        index += nameMatch[0].length;
      }
      continue;
    }
    out += ch;
    index++;
  }
  return out;
}

// Canonicalizes `url(...)` tokens: surrounding whitespace is removed and an
// unclosed url token at EOF gets its closing parenthesis.
function normalizeUrlTokens(text: string): string {
  if (text.toLowerCase().indexOf('url(') === -1) return text;
  var lower = text.toLowerCase();
  var out = '';
  var index = 0;
  while (index < text.length) {
    var at = lower.indexOf('url(', index);
    if (at === -1) {
      out += text.slice(index);
      break;
    }
    out += text.slice(index, at);
    var cursor = at + 4;
    var quote = '';
    var close = -1;
    while (cursor < text.length) {
      var ch = text.charAt(cursor);
      if (quote !== '') {
        if (ch === '\\') {
          cursor += 2;
          continue;
        }
        if (ch === quote) quote = '';
        cursor++;
        continue;
      }
      if (ch === '"' || ch === "'") quote = ch;
      else if (ch === ')') {
        close = cursor;
        break;
      }
      cursor++;
    }
    var inner = text.slice(at + 4, close === -1 ? text.length : close).trim();
    out += 'url(' + inner + ')';
    index = close === -1 ? text.length : close + 1;
  }
  return out;
}

function normalizePaintFunctions(text: string): string {
  var out = '';
  var index = 0;
  var lower = text.toLowerCase();
  while (index < text.length) {
    var at = lower.indexOf('paint(', index);
    if (at === -1) {
      out += text.slice(index);
      break;
    }
    out += text.slice(index, at);
    var cursor = at + 6;
    var depth = 1;
    while (cursor < text.length && depth > 0) {
      var ch = text.charAt(cursor);
      if (ch === '(') depth++;
      else if (ch === ')') depth--;
      cursor++;
    }
    var closed = depth === 0;
    var bodyEnd = closed ? cursor - 1 : text.length;
    var body = text.slice(at + 6, bodyEnd);
    var comma = -1;
    var innerDepth = 0;
    for (var bodyIndex = 0; bodyIndex < body.length; bodyIndex++) {
      var bodyChar = body.charAt(bodyIndex);
      if (bodyChar === '(' || bodyChar === '[' || bodyChar === '{') innerDepth++;
      else if (bodyChar === ')' || bodyChar === ']' || bodyChar === '}') innerDepth--;
      else if (bodyChar === ',' && innerDepth === 0) {
        comma = bodyIndex;
        break;
      }
    }
    var name = (comma === -1 ? body : body.slice(0, comma)).trim();
    var rest = comma === -1 ? '' : body.slice(comma).replace(/\s+$/, '');
    out += 'paint(' + name + rest + ')';
    if (!closed) break;
    index = cursor;
  }
  return out;
}

// `background-image` keeps its written value, but a resolution math function
// inside `image-set()` serializes in canonical form.
export function prepareBackgroundImage(text: string): string | null {
  var result = text;
  if (/(?:calc|min|max|clamp)\(/i.test(text)) {
    var rewritten = rewriteResolutionMath(text);
    if (rewritten === null) return null;
    result = rewritten;
  }
  var normalized = normalizePaintFunctions(normalizeUrlTokens(result));
  var modifiers = normalizeLinkParamModifiers(normalized);
  if (modifiers === null) return null;
  return prepareBackgroundImageValue(modifiers);
}

export function checkScale(text: string): string | null {
  var lower = text.toLowerCase();
  if (WIDE_KEYWORDS[lower] === true) return lower;
  if (/var\(|env\(|attr\(/i.test(lower)) return text;
  if (lower === 'none') return lower;
  if (MATH_FUNCTION.test(lower)) {
    var closed = text;
    var openParens = 0;
    for (var charIndex = 0; charIndex < closed.length; charIndex++) {
      if (closed.charAt(charIndex) === '(') openParens++;
      else if (closed.charAt(charIndex) === ')') openParens--;
    }
    while (openParens-- > 0) closed += ')';
    if (!balanced(closed)) return null;
    var simplifiedScale = simplifyMathNumberText(closed);
    if (simplifiedScale !== null) return simplifiedScale;
    var scaleKind = mathType(closed);
    if (scaleKind === 'percentage' || scaleKind === 'number') {
      return canonicalMathValue(closed);
    }
    return null;
  }
  return text;
}

// `zoom` takes `normal`, a non-negative number or a non-negative percentage.
// Negative values and other keywords are invalid.
export function checkZoom(text: string): string | null {
  var lower = text.toLowerCase();
  if (WIDE_KEYWORDS[lower] === true) return lower;
  if (/var\(|env\(|attr\(/.test(lower)) return text;
  if (lower === 'normal') return lower;
  if (MATH_FUNCTION.test(lower)) return balanced(lower) ? text : null;
  var match = /^(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?%?$/.exec(lower);
  return match === null ? null : lower;
}
