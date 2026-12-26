// Registered custom properties from `@property` and `CSS.registerProperty()`.
//
// A registration gives a custom property a syntax, an inheritance flag and an
// optional initial value. The computed value of a registered property is the
// canonical value for its syntax, not a token sequence.

import { fmtNum } from './normalize-length';
import { namedColorToRgb, normalizeColor } from './normalize-color';
import {
  evaluateAngleDegrees,
  evaluateLengthText,
  evaluateMathNumberText,
  evaluateResolutionDpi,
  evaluateTimeSeconds,
} from './zoom-value';
import { parseTransformList } from './normalize-svg';

export interface SyntaxComponent {
  kind: string;
  multiplier: string;
  ident: string | null;
}

export interface ParsedSyntax {
  universal: boolean;
  components: SyntaxComponent[];
}

export interface PropertyRegistration {
  name: string;
  syntax: string;
  inherits: boolean;
  initialValue: string | null;
  universal: boolean;
  components: SyntaxComponent[];
  initialComputed: string | null;
}

export interface StyleContext {
  fontSize: number;
  rootFontSize: number;
  lineHeight?: number;
  rootLineHeight?: number;
  viewport?: { width: number; height: number };
}

const DATA_TYPES: Record<string, string> = {
  '<length>': 'length',
  '<length-percentage>': 'length-percentage',
  '<number>': 'number',
  '<integer>': 'integer',
  '<percentage>': 'percentage',
  '<color>': 'color',
  '<angle>': 'angle',
  '<time>': 'time',
  '<resolution>': 'resolution',
  '<string>': 'string',
  '<custom-ident>': 'custom-ident',
  '<url>': 'url',
  '<image>': 'image',
  '<transform-function>': 'transform-function',
  '<transform-list>': 'transform-list',
};

const CSS_WIDE = new Set(['initial', 'inherit', 'unset', 'revert', 'revert-layer']);

function decodeCssIdentifier(text: string): string {
  var out = '';
  var index = 0;
  while (index < text.length) {
    var ch = text.charAt(index);
    if (ch !== '\\') {
      out += ch;
      index++;
      continue;
    }
    index++;
    if (index >= text.length) break;
    var hex = '';
    while (index < text.length && hex.length < 6 && /[0-9a-fA-F]/.test(text.charAt(index))) {
      hex += text.charAt(index);
      index++;
    }
    if (hex !== '') {
      if (index < text.length && /\s/.test(text.charAt(index))) {
        if (text.charAt(index) === '\r' && text.charAt(index + 1) === '\n') index += 2;
        else index++;
      }
      var code = parseInt(hex, 16);
      if (code > 0 && code <= 0x10ffff) out += String.fromCodePoint(code);
      continue;
    }
    out += text.charAt(index);
    index++;
  }
  return out;
}

export function isValidPropertyName(name: string): boolean {
  if (typeof name !== 'string' || name.length < 3) return false;
  if (/^\s|\s$/.test(name)) return false;
  if (name.slice(0, 2) !== '--') return false;
  if (name.charAt(0) === '\\') return false;
  return true;
}

export function parseSyntax(syntax: string): ParsedSyntax | null {
  if (typeof syntax !== 'string') return null;
  var text = syntax.trim();
  if (text === '') return null;
  if (text === '*') return { universal: true, components: [] };
  if (text.indexOf('*') !== -1) return null;
  var alternatives = text.split('|');
  var components: SyntaxComponent[] = [];
  for (var index = 0; index < alternatives.length; index++) {
    var rawPiece = alternatives[index]!;
    var piece = rawPiece.trim();
    if (piece === '' || piece !== rawPiece.replace(/^\s+|\s+$/g, '')) {
      if (piece === '') return null;
    }
    if (/^\s/.test(rawPiece) || /\s$/.test(rawPiece)) {
      // Whitespace around `|` is allowed, so only trim is required here.
    }
    if (piece === '') return null;
    var multiplier = '';
    if (piece.length > 1 && (piece.endsWith('+') || piece.endsWith('#'))) {
      multiplier = piece.slice(-1);
      piece = piece.slice(0, -1);
    }
    if (piece === '' || piece.indexOf(' ') !== -1 || piece.indexOf('\t') !== -1) return null;
    if (piece.charAt(0) === '<') {
      if (piece.charAt(piece.length - 1) !== '>') return null;
      var kind = DATA_TYPES[piece];
      if (kind === undefined) return null;
      if (kind === 'transform-list' && multiplier !== '') return null;
      components.push({ kind: kind, multiplier: multiplier, ident: null });
      continue;
    }
    if (piece.charAt(0) === '*') return null;
    var decoded = decodeCssIdentifier(piece);
    if (decoded === '' || /^[0-9]/.test(decoded)) return null;
    if (CSS_WIDE.has(decoded.toLowerCase()) || decoded.toLowerCase() === 'default') return null;
    if (!/^-?[A-Za-z_\u0080-\uffff][A-Za-z0-9_\-\u0080-\uffff]*$/.test(decoded)) return null;
    components.push({ kind: 'ident', multiplier: multiplier, ident: decoded });
  }
  if (components.length === 0) return null;
  return { universal: false, components: components };
}

export function syntaxStringForRule(raw: string): string {
  var text = raw.trim();
  if (
    text.length >= 2 &&
    (text.charAt(0) === '"' || text.charAt(0) === "'") &&
    text.charAt(text.length - 1) === text.charAt(0)
  ) {
    var inner = text.slice(1, -1);
    var out = '';
    for (var index = 0; index < inner.length; index++) {
      var ch = inner.charAt(index);
      if (ch === '\\' && index + 1 < inner.length) {
        var next = inner.charAt(index + 1);
        if (next === '"' || next === '\\' || next === "'") {
          out += next;
          index++;
          continue;
        }
      }
      out += ch;
    }
    return out;
  }
  return null === null ? text : text;
}

function isComputationallyIndependent(text: string): boolean {
  var lower = text.toLowerCase();
  if (/%/.test(lower)) return false;
  if (
    /\b(?:em|rem|ex|ch|cap|ic|lh|rlh|vw|vh|vmin|vmax|svw|svh|lvw|lvh|dvw|dvh|vi|vb|svi|svb|lvi|lvb|dvi|dvb|cqw|cqh|cqi|cqb|cqmin|cqmax)\b/.test(
      lower,
    )
  ) {
    return false;
  }
  return true;
}

function splitTopLevel(text: string, separator: string): string[] {
  var parts: string[] = [];
  var depth = 0;
  var quote = '';
  var start = 0;
  for (var index = 0; index < text.length; index++) {
    var ch = text.charAt(index);
    if (quote !== '') {
      if (ch === '\\') index++;
      else if (ch === quote) quote = '';
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      continue;
    }
    if (ch === '(' || ch === '[' || ch === '{') depth++;
    else if (ch === ')' || ch === ']' || ch === '}') depth--;
    if (depth === 0 && ch === separator) {
      parts.push(text.slice(start, index).trim());
      start = index + 1;
    }
  }
  parts.push(text.slice(start).trim());
  return parts;
}

function validUniversalInitial(text: string): boolean {
  var tokens = text.trim();
  if (tokens === '') return true;
  if (CSS_WIDE.has(tokens.toLowerCase())) return false;
  if (/\bvar\s*\(/i.test(tokens)) return false;
  // Balanced brackets, braces and parentheses.
  var stack: string[] = [];
  var quote = '';
  for (var index = 0; index < tokens.length; index++) {
    var ch = tokens.charAt(index);
    if (quote !== '') {
      if (ch === '\\') index++;
      else if (ch === quote) quote = '';
      else if (ch === '\n' || ch === '\r' || ch === '\f') return false;
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      continue;
    }
    if (ch === '(') stack.push(')');
    else if (ch === '[') stack.push(']');
    else if (ch === '{') stack.push('}');
    else if (ch === ')' || ch === ']' || ch === '}') {
      if (stack.length === 0 || stack.pop() !== ch) return false;
    }
  }
  if (quote !== '') return false;
  if (stack.length !== 0) return false;
  if (/;/.test(tokens)) return false;
  return true;
}

function parseTimeValue(text: string): number | null {
  return evaluateTimeSeconds(text, { fontSize: 16 });
}

function computeColorValue(text: string, colorScheme?: string): string | null {
  var trimmed = text.trim();
  var lightDark = /^light-dark\(\s*([\s\S]+?)\s*,\s*([\s\S]+?)\s*\)$/i.exec(trimmed);
  if (lightDark !== null) {
    var chosen = colorScheme === 'dark' ? lightDark[2]! : lightDark[1]!;
    return computeColorValue(chosen, colorScheme);
  }
  var normalized = normalizeColor(trimmed);
  if (normalized === null || normalized === 'currentcolor') return null;
  var named = namedColorToRgb(normalized);
  return named !== null ? named : normalized;
}

function computeStringValue(text: string): string | null {
  var trimmed = text.trim();
  if (trimmed === '') return null;
  var quote = trimmed.charAt(0);
  if (quote !== '"' && quote !== "'") return null;
  var out = '"';
  var closed = false;
  for (var index = 1; index < trimmed.length; index++) {
    var ch = trimmed.charAt(index);
    if (ch === '\\' && index + 1 < trimmed.length) {
      index++;
      var escaped = trimmed.charAt(index);
      if (escaped === quote) out += escaped;
      else if (escaped === '\\') out += '\\\\';
      else out += '\\' + escaped;
      continue;
    }
    if (ch === quote) {
      closed = true;
      if (trimmed.slice(index + 1).trim() !== '') return null;
      break;
    }
    if (ch === '"') out += '\\"';
    else if (ch === '\n' || ch === '\r' || ch === '\f') return null;
    else out += ch;
  }
  if (!closed) out += '"';
  else out += '"';
  return out;
}

function computeSingleValue(
  component: SyntaxComponent,
  text: string,
  ctx: StyleContext,
  options: { initial?: boolean; element?: Element | null; colorScheme?: string },
): string | null {
  var trimmed = text.trim();
  if (trimmed === '') return null;
  switch (component.kind) {
    case 'ident': {
      var decoded = decodeCssIdentifier(trimmed);
      if (decoded !== component.ident) return null;
      return decoded;
    }
    case 'custom-ident': {
      if (trimmed.indexOf(' ') !== -1 || trimmed.indexOf('(') !== -1) return null;
      var custom = decodeCssIdentifier(trimmed);
      if (
        custom === '' ||
        CSS_WIDE.has(custom.toLowerCase()) ||
        custom.toLowerCase() === 'default'
      ) {
        return null;
      }
      if (!/^-?[A-Za-z_\u0080-\uffff][A-Za-z0-9_\-\u0080-\uffff]*$/.test(custom)) return null;
      return custom;
    }
    case 'color':
      return computeColorValue(trimmed, options.colorScheme);
    case 'length': {
      if (options.initial && !isComputationallyIndependent(trimmed)) return null;
      if (/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(trimmed)) {
        if (Number(trimmed) !== 0) return null;
        return '0px';
      }
      if (/%/.test(trimmed)) return null;
      var length = evaluateLengthText(trimmed, ctx, options.element || null);
      if (length === null || !isFinite(length)) return null;
      return fmtNum(length) + 'px';
    }
    case 'percentage': {
      if (/%$/.test(trimmed)) {
        var plainPercent = /^([+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?)%$/i.exec(trimmed);
        if (plainPercent !== null) return fmtNum(Number(plainPercent[1])) + '%';
      }
      if (!/^(?:calc|min|max|clamp)\(/i.test(trimmed)) return null;
      var pct = evaluateMathNumberText(trimmed, ctx, options.element || null, true);
      if (pct === null || !isFinite(pct)) return null;
      return fmtNum(pct * 100) + '%';
    }
    case 'length-percentage': {
      if (options.initial && !isComputationallyIndependent(trimmed)) return null;
      if (/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(trimmed)) {
        if (Number(trimmed) !== 0) return null;
        return '0px';
      }
      if (/%$/.test(trimmed)) {
        var directPercent = /^([+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?)%$/i.exec(trimmed);
        if (directPercent !== null) return fmtNum(Number(directPercent[1])) + '%';
      }
      if (!/^(?:calc|min|max|clamp)\(/i.test(trimmed)) {
        if (/%/.test(trimmed)) return null;
        var directLength = evaluateLengthText(trimmed, ctx, options.element || null);
        if (directLength === null || !isFinite(directLength)) return null;
        return fmtNum(directLength) + 'px';
      }
      // calc() with percentages stays a calc expression.
      if (/[a-z%]/i.test(trimmed) && /%/.test(trimmed)) {
        var percentMath = evaluateMathNumberText(trimmed, ctx, options.element || null, true);
        if (
          percentMath !== null &&
          !/[a-z]/i.test(
            trimmed.replace(
              /(?:calc|min|max|clamp|abs|sign|round|mod|rem|sqrt|pow|exp|log|sin|cos|tan|asin|acos|atan|atan2|pi|e|infinity|nan)\b/gi,
              '',
            ),
          )
        ) {
          return fmtNum(percentMath * 100) + '%';
        }
        return null;
      }
      var lengthMath = evaluateLengthText(trimmed, ctx, options.element || null);
      if (lengthMath === null || !isFinite(lengthMath)) return null;
      return fmtNum(lengthMath) + 'px';
    }
    case 'number': {
      if (/[a-z%]/i.test(trimmed) && !/^[a-z]+\(/i.test(trimmed)) return null;
      var number = evaluateMathNumberText(trimmed, ctx, options.element || null, false);
      if (number === null || !isFinite(number)) return null;
      return fmtNum(number);
    }
    case 'integer': {
      if (/^(?:[\d.+-]|calc\()/i.test(trimmed) === false) return null;
      var integer = evaluateMathNumberText(trimmed, ctx, options.element || null, false);
      if (integer === null || !isFinite(integer)) return null;
      return String(Math.round(integer));
    }
    case 'angle': {
      if (/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(trimmed)) return null;
      var degrees = evaluateAngleDegrees(trimmed, ctx, options.element || null);
      if (degrees === null || !isFinite(degrees)) return null;
      return fmtNum(degrees) + 'deg';
    }
    case 'time': {
      var seconds = parseTimeValue(trimmed);
      if (seconds === null || !isFinite(seconds)) return null;
      return fmtNum(seconds) + 's';
    }
    case 'resolution': {
      var dpi = evaluateResolutionDpi(trimmed, ctx, options.element || null);
      if (dpi === null || !isFinite(dpi) || dpi < 0) return null;
      return fmtNum(dpi / 96) + 'dppx';
    }
    case 'string':
      return computeStringValue(trimmed);
    case 'url': {
      if (!/^url\(/i.test(trimmed) || trimmed.charAt(trimmed.length - 1) !== ')') return null;
      return trimmed;
    }
    case 'image': {
      if (/^url\(/i.test(trimmed)) {
        if (trimmed.charAt(trimmed.length - 1) !== ')') return null;
        return trimmed;
      }
      if (/^(?:linear|radial|conic)-gradient\(/i.test(trimmed)) return trimmed;
      if (/^light-dark\(/i.test(trimmed)) return trimmed;
      if (/^(?:image|image-set|cross-fade|element|paint)\(/i.test(trimmed)) return trimmed;
      return null;
    }
    case 'transform-function':
    case 'transform-list': {
      if (options.initial && !isComputationallyIndependent(trimmed)) return null;
      return parseTransformList(trimmed, 'specified');
    }
    default:
      return null;
  }
}

function computeComponentList(
  component: SyntaxComponent,
  text: string,
  ctx: StyleContext,
  options: { initial?: boolean; element?: Element | null; colorScheme?: string },
): string | null {
  var trimmed = text.trim();
  if (trimmed === '') return null;
  if (component.kind === 'transform-list') {
    return computeSingleValue(component, trimmed, ctx, options);
  }
  if (component.kind === 'string' && component.multiplier === '#') {
    var stringParts = splitTopLevel(trimmed, ',');
    var quoted: string[] = [];
    for (var si = 0; si < stringParts.length; si++) {
      var single = computeSingleValue(component, stringParts[si]!, ctx, options);
      if (single === null) return null;
      quoted.push(single);
    }
    return quoted.join(', ');
  }
  if (component.kind === 'string' && component.multiplier === '+') {
    var spaceParts: string[] = [];
    var current = '';
    var quote = '';
    for (var pi = 0; pi <= trimmed.length; pi++) {
      var ch = pi < trimmed.length ? trimmed.charAt(pi) : ' ';
      if (quote !== '') {
        if (ch === '\\' && pi + 1 < trimmed.length) {
          current += ch + trimmed.charAt(pi + 1);
          pi++;
          continue;
        }
        current += ch;
        if (ch === quote) quote = '';
        continue;
      }
      if (ch === '"' || ch === "'") {
        quote = ch;
        current += ch;
        continue;
      }
      if (/\s/.test(ch)) {
        if (current !== '') {
          spaceParts.push(current);
          current = '';
        }
        continue;
      }
      current += ch;
    }
    if (spaceParts.length === 0) return null;
    var plusQuoted: string[] = [];
    for (var qi = 0; qi < spaceParts.length; qi++) {
      var one = computeSingleValue(component, spaceParts[qi]!, ctx, options);
      if (one === null) return null;
      plusQuoted.push(one);
    }
    return plusQuoted.join(' ');
  }
  if (component.multiplier === '#') {
    var commaParts = splitTopLevel(trimmed, ',');
    if (commaParts.length === 0) return null;
    var commaValues: string[] = [];
    for (var ci = 0; ci < commaParts.length; ci++) {
      var commaValue = computeSingleValue(component, commaParts[ci]!, ctx, options);
      if (commaValue === null) return null;
      commaValues.push(commaValue);
    }
    return commaValues.join(', ');
  }
  if (component.multiplier === '+') {
    var tokens = splitTopLevel(trimmed, ' ');
    var spaceValues: string[] = [];
    for (var ti = 0; ti < tokens.length; ti++) {
      var tokenText = tokens[ti]!;
      if (tokenText === '') continue;
      // Keep function arguments together when they contain spaces.
      if (tokenText.indexOf('(') !== -1 && tokenText.indexOf(')') === -1) {
        var joined = tokenText;
        for (var look = ti + 1; look < tokens.length; look++) {
          joined += ' ' + tokens[look]!;
          ti = look;
          var depth = 0;
          for (var d = 0; d < joined.length; d++) {
            if (joined.charAt(d) === '(') depth++;
            else if (joined.charAt(d) === ')') depth--;
          }
          if (depth === 0) break;
        }
        tokenText = joined;
      }
      var spaceValue = computeSingleValue(component, tokenText, ctx, options);
      if (spaceValue === null) return null;
      spaceValues.push(spaceValue);
    }
    if (spaceValues.length === 0) return null;
    return spaceValues.join(' ');
  }
  return computeSingleValue(component, trimmed, ctx, options);
}

export function computeRegisteredValue(
  registration: PropertyRegistration,
  raw: string,
  ctx: StyleContext,
  options?: { initial?: boolean; element?: Element | null; colorScheme?: string },
): string | null {
  var text = raw.trim();
  if (text === '') return null;
  var effective = options || {};
  if (registration.universal) {
    if (effective.initial && !validUniversalInitial(text)) return null;
    return text;
  }
  for (var index = 0; index < registration.components.length; index++) {
    var component = registration.components[index]!;
    var value = computeComponentList(component, text, ctx, effective);
    if (value !== null) return value;
  }
  return null;
}

export function atPropertyDefinition(
  name: string,
  syntaxRaw: string | null,
  inheritsRaw: string | null,
  initialRaw: string | null,
  ctx?: StyleContext,
): PropertyRegistration | null {
  if (!isValidPropertyName(name)) return null;
  var syntaxText = syntaxRaw === null ? '*' : syntaxRaw;
  if (syntaxText.trim() === '') return null;
  var parsed = parseSyntax(syntaxText.trim());
  if (parsed === null) return null;
  var inherits = true;
  if (inheritsRaw !== null) {
    var lowerInherits = inheritsRaw.trim().toLowerCase();
    if (lowerInherits === 'true') inherits = true;
    else if (lowerInherits === 'false') inherits = false;
    else return null;
  }
  var baseCtx = ctx || { fontSize: 16, rootFontSize: 16, viewport: { width: 1024, height: 768 } };
  var initialComputed: string | null = null;
  if (initialRaw !== null) {
    var trimmedInitial = initialRaw.trim();
    if (parsed.universal) {
      if (!validUniversalInitial(trimmedInitial)) return null;
      initialComputed = trimmedInitial === '' ? ' ' : trimmedInitial;
    } else {
      var registration: PropertyRegistration = {
        name: name,
        syntax: syntaxText,
        inherits: inherits,
        initialValue: initialRaw,
        universal: false,
        components: parsed.components,
        initialComputed: null,
      };
      initialComputed = computeRegisteredValue(registration, trimmedInitial, baseCtx, {
        initial: true,
      });
      if (initialComputed === null) return null;
    }
  }
  return {
    name: name,
    syntax: syntaxText,
    inherits: inherits,
    initialValue: initialRaw,
    universal: parsed.universal,
    components: parsed.components,
    initialComputed: initialComputed,
  };
}

// JavaScript registrations from `CSS.registerProperty()`. They win over
// `@property` rules for the same name.
var JS_REGISTRATIONS = new WeakMap<object, Map<string, PropertyRegistration>>();
var JS_REGISTRATION_EPOCH = 0;

export function registeredPropertyEpoch(): number {
  return JS_REGISTRATION_EPOCH;
}

export function registerPropertyForDocument(
  document_: object | null | undefined,
  registration: PropertyRegistration,
): void {
  var target = document_ && typeof document_ === 'object' ? document_ : globalThis;
  var map = JS_REGISTRATIONS.get(target);
  if (map === undefined) {
    map = new Map<string, PropertyRegistration>();
    JS_REGISTRATIONS.set(target, map);
  }
  map.set(registration.name, registration);
  JS_REGISTRATION_EPOCH += 1;
}

export function javascriptRegistration(
  document_: object | null | undefined,
  name: string,
): PropertyRegistration | null {
  var target = document_ && typeof document_ === 'object' ? document_ : globalThis;
  var map = JS_REGISTRATIONS.get(target);
  if (map === undefined) return null;
  var found = map.get(name);
  return found === undefined ? null : found;
}

export function hasJavascriptRegistration(
  document_: object | null | undefined,
  name: string,
): boolean {
  var target = document_ && typeof document_ === 'object' ? document_ : globalThis;
  var map = JS_REGISTRATIONS.get(target);
  return map !== undefined && map.has(name);
}

export function javascriptRegistrationsList(
  document_: object | null | undefined,
): PropertyRegistration[] {
  var target = document_ && typeof document_ === 'object' ? document_ : globalThis;
  var map = JS_REGISTRATIONS.get(target);
  if (map === undefined) return [];
  var out: PropertyRegistration[] = [];
  map.forEach(function (value) {
    out.push(value);
  });
  return out;
}

export function cssWideKeyword(text: string): string {
  var lower = text.trim().toLowerCase();
  return CSS_WIDE.has(lower) ? lower : '';
}

export function isCssWideKeyword(text: string): boolean {
  return CSS_WIDE.has(text.trim().toLowerCase());
}
