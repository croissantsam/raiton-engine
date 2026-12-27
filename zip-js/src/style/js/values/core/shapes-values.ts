// CSS Shapes parsing and serialization for shape-outside and
// shape-image-threshold.

import { host as zipHost } from 'zip:host';
import { fmtNum } from './normalize-length';
import { evaluateLengthText, evaluateMathNumberText } from './zoom-value';
import { WIDE_KEYWORDS } from './declaration-grammars';
import { computedMathValue } from './math-canonical';
import { canonicalizeImageFunction } from './gradient-values';
import type { StyleCtx } from './state';

function splitTopLevel(text: string, separator: (ch: string) => boolean): string[] | null {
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
    if (ch === ')') {
      depth--;
      if (depth < 0) return null;
    }
    if (depth === 0 && separator(ch)) {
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

function splitWhitespace(text: string): string[] | null {
  var parts = splitTopLevel(text.trim(), function (ch) {
    return /\s/.test(ch);
  });
  if (parts === null) return null;
  var out: string[] = [];
  for (var i = 0; i < parts.length; i++) {
    var part = parts[i]!.trim();
    if (part !== '') out.push(part);
  }
  return out;
}

function splitCommas(text: string): string[] | null {
  var parts = splitTopLevel(text, function (ch) {
    return ch === ',';
  });
  if (parts === null) return null;
  var out: string[] = [];
  for (var i = 0; i < parts.length; i++) out.push(parts[i]!.trim());
  return out;
}

var NUMBER_PATTERN = /^[+-]?(?:\d+(?:\.\d+)?|\.\d+)(?:[eE][+-]?\d+)?$/;
var LENGTH_UNIT_PATTERN =
  /^([+-]?(?:\d+(?:\.\d+)?|\.\d+)(?:[eE][+-]?\d+)?)(%|px|em|rem|ex|ch|cap|ic|lh|rlh|vw|vh|vmin|vmax|vi|vb|svw|svh|svi|svb|lvw|lvh|lvi|lvb|dvw|dvh|dvi|dvb|cqw|cqh|cqi|cqb|cm|mm|q|in|pt|pc)$/i;
var ANGLE_PATTERN = /^[+-]?(?:\d+(?:\.\d+)?|\.\d+)(?:[eE][+-]?\d+)?(?:deg|rad|grad|turn)$/i;
var MATH_FUNCTION =
  /^(?:calc|min|max|clamp|abs|sign|round|mod|rem|sin|cos|tan|asin|acos|atan|atan2|pow|sqrt|hypot|exp|log|progress)\(/i;

function balancedToken(token: string): boolean {
  var depth = 0;
  var quote = '';
  for (var i = 0; i < token.length; i++) {
    var ch = token.charAt(i);
    if (quote !== '') {
      if (ch === '\\' && i + 1 < token.length) i++;
      else if (ch === quote) quote = '';
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      continue;
    }
    if (ch === '(') depth++;
    else if (ch === ')') {
      depth--;
      if (depth < 0) return false;
    }
  }
  return depth === 0 && quote === '';
}

function canonicalLengthToken(token: string): string | null {
  var text = token.trim();
  if (text === '') return null;
  if (/^(?:var|env)\(/i.test(text)) return balancedToken(text) ? text : null;
  if (MATH_FUNCTION.test(text)) return balancedToken(text) ? text : null;
  if (NUMBER_PATTERN.test(text)) {
    var number = Number(text);
    if (!isFinite(number) || number !== 0) return null;
    return '0px';
  }
  var match = LENGTH_UNIT_PATTERN.exec(text);
  if (match === null) return null;
  var value = Number(match[1]);
  if (!isFinite(value)) return null;
  return fmtNum(value) + match[2]!.toLowerCase();
}

function isRadiusKeyword(token: string): boolean {
  var lower = token.toLowerCase();
  return (
    lower === 'closest-side' ||
    lower === 'farthest-side' ||
    lower === 'closest-corner' ||
    lower === 'farthest-corner'
  );
}

function isBox(token: string): boolean {
  var lower = token.toLowerCase();
  return (
    lower === 'content-box' ||
    lower === 'padding-box' ||
    lower === 'border-box' ||
    lower === 'margin-box' ||
    lower === 'half-border-box' ||
    lower === 'view-box'
  );
}

function isHorizontalEdge(lower: string): boolean {
  return lower === 'left' || lower === 'right';
}

function isVerticalEdge(lower: string): boolean {
  return lower === 'top' || lower === 'bottom';
}

function canonicalPositionToken(token: string): string | null {
  var lower = token.toLowerCase();
  if (
    lower === 'left' ||
    lower === 'right' ||
    lower === 'top' ||
    lower === 'bottom' ||
    lower === 'center'
  ) {
    return lower;
  }
  return canonicalLengthToken(token);
}

function parsePositionTokens(text: string): string[] | null {
  var raw = splitWhitespace(text);
  if (raw === null || raw.length === 0 || raw.length > 4) return null;
  var tokens: string[] = [];
  for (var i = 0; i < raw.length; i++) {
    var token = canonicalPositionToken(raw[i]!);
    if (token === null) return null;
    tokens.push(token);
  }
  if (tokens.length === 1) {
    var one = tokens[0]!.toLowerCase();
    if (isHorizontalEdge(one)) return [tokens[0]!, 'center'];
    if (isVerticalEdge(one)) return ['center', tokens[0]!];
    if (one === 'center') return ['center', 'center'];
    return [tokens[0]!, 'center'];
  }
  if (tokens.length === 2) {
    var a = tokens[0]!;
    var b = tokens[1]!;
    var al = a.toLowerCase();
    var bl = b.toLowerCase();
    var aEdgeH = isHorizontalEdge(al);
    var aEdgeV = isVerticalEdge(al);
    var bEdgeH = isHorizontalEdge(bl);
    var bEdgeV = isVerticalEdge(bl);
    var aCenter = al === 'center';
    var bCenter = bl === 'center';
    var aLength = !aEdgeH && !aEdgeV && !aCenter;
    var bLength = !bEdgeH && !bEdgeV && !bCenter;
    if (aEdgeH) {
      if (bEdgeV || bCenter || bLength) return [a, b];
      return null;
    }
    if (aEdgeV) {
      if (bCenter || bEdgeH) return [b, a];
      return null;
    }
    if (aCenter) {
      if (bEdgeH) return [b, 'center'];
      if (bEdgeV || bLength || bCenter) return ['center', b];
      return null;
    }
    if (aLength) {
      if (bEdgeV || bCenter || bLength) return [a, b];
      return null;
    }
    return null;
  }
  if (tokens.length === 3) return null;
  var firstKeyword = tokens[0]!.toLowerCase();
  var firstOffset = tokens[1]!;
  var secondKeyword = tokens[2]!.toLowerCase();
  var secondOffset = tokens[3]!;
  var firstH = isHorizontalEdge(firstKeyword);
  var firstV = isVerticalEdge(firstKeyword);
  var secondH = isHorizontalEdge(secondKeyword);
  var secondV = isVerticalEdge(secondKeyword);
  if (!((firstH && secondV) || (firstV && secondH))) return null;
  if (canonicalLengthToken(firstOffset) === null || canonicalLengthToken(secondOffset) === null) {
    return null;
  }
  if (firstH) return [tokens[0]!, tokens[1]!, tokens[2]!, tokens[3]!];
  return [tokens[2]!, tokens[3]!, tokens[0]!, tokens[1]!];
}

function normalizePercentMath(token: string): string {
  return token
    .replace(/\s*[+-]\s*0(?:px|%|em|rem|vw|vh|vmin|vmax|cm|mm|in|pt|pc)\b/gi, '')
    .replace(/\bcalc\(\s*([^()]+?)\s*\)/gi, 'calc($1)');
}

function percentNumber(token: string, ctx: StyleCtx, element: Element | null): number | null {
  if (/%$/.test(token.trim())) {
    var simple = Number(token.trim().slice(0, -1));
    if (isFinite(simple)) return simple;
  }
  if (!MATH_FUNCTION.test(token.trim())) return null;
  var value = evaluateMathNumberText(normalizePercentMath(token), ctx, element, true);
  if (value === null || !isFinite(value)) return null;
  return value * 100;
}

function resolveLengthToken(token: string, ctx: StyleCtx, element: Element | null): string | null {
  var text = token.trim();
  if (/%$/.test(text)) {
    var percent = Number(text.slice(0, -1));
    return isFinite(percent) ? fmtNum(percent) + '%' : null;
  }
  if (NUMBER_PATTERN.test(text)) {
    var number = Number(text);
    return isFinite(number) && number === 0 ? '0px' : null;
  }
  var unitMatch = LENGTH_UNIT_PATTERN.exec(text);
  if (unitMatch !== null) {
    var value = evaluateLengthText(text, ctx, element);
    if (value === null || !isFinite(value)) return null;
    return fmtNum(value) + 'px';
  }
  if (!MATH_FUNCTION.test(text)) return null;
  var computedMath = computedMathValue(text, ctx);
  if (computedMath !== null) return computedMath;
  if (text.indexOf('%') !== -1) {
    var pct = percentNumber(text, ctx, element);
    if (pct === null) return null;
    return fmtNum(pct) + '%';
  }
  var length = evaluateLengthText(text, ctx, element);
  if (length === null || !isFinite(length)) return null;
  return fmtNum(length) + 'px';
}

function edgeCoordinate(
  edge: string,
  offset: string | null,
  horizontal: boolean,
  ctx: StyleCtx,
  element: Element | null,
): string | null {
  var lower = edge.toLowerCase();
  if (lower === 'center') return '50%';
  var isStart = horizontal ? lower === 'left' : lower === 'top';
  var isEnd = horizontal ? lower === 'right' : lower === 'bottom';
  if (!isStart && !isEnd) return null;
  if (offset === null) return isStart ? '0%' : '100%';
  if (isStart) return resolveLengthToken(offset, ctx, element);
  var pct = percentNumber(offset, ctx, element);
  if (pct !== null) return fmtNum(100 - pct) + '%';
  var resolved = resolveLengthToken(offset, ctx, element);
  if (resolved === null) return null;
  return 'calc(100% - ' + resolved + ')';
}

function computedPositionTokens(
  tokens: string[],
  ctx: StyleCtx,
  element: Element | null,
): string[] | null {
  if (tokens.length === 4) {
    var h = edgeCoordinate(tokens[0]!, tokens[1]!, true, ctx, element);
    var v = edgeCoordinate(tokens[2]!, tokens[3]!, false, ctx, element);
    if (h === null || v === null) return null;
    return [h, v];
  }
  if (tokens.length !== 2) return null;
  var xToken = tokens[0]!;
  var yToken = tokens[1]!;
  var xLower = xToken.toLowerCase();
  var yLower = yToken.toLowerCase();
  var x: string | null;
  var y: string | null;
  if (isHorizontalEdge(xLower)) x = edgeCoordinate(xLower, null, true, ctx, element);
  else if (xLower === 'center') x = '50%';
  else x = resolveLengthToken(xToken, ctx, element);
  if (isVerticalEdge(yLower)) y = edgeCoordinate(yLower, null, false, ctx, element);
  else if (yLower === 'center') y = '50%';
  else y = resolveLengthToken(yToken, ctx, element);
  if (x === null || y === null) return null;
  return [x, y];
}

export function formatPositionForMode(
  text: string,
  mode: 'specified' | 'computed',
  ctx: StyleCtx,
  element: Element | null,
): string | null {
  var tokens = parsePositionTokens(text);
  if (tokens === null) return null;
  if (mode === 'computed') {
    var computed = computedPositionTokens(tokens, ctx, element);
    if (computed === null) return null;
    return computed.join(' ');
  }
  return tokens.join(' ');
}

function escapePathString(text: string): string {
  return text.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
}

function parsePathFunction(inner: string, mode: 'specified' | 'computed'): string | null {
  var args = splitCommas(inner.trim());
  if (args === null) return null;
  var fillRule = 'nonzero';
  var quoted = '';
  if (args.length === 1) {
    quoted = args[0]!;
  } else if (args.length === 2) {
    var rule = args[0]!.trim().toLowerCase();
    if (rule !== 'evenodd' && rule !== 'nonzero') return null;
    fillRule = rule;
    quoted = args[1]!;
  } else {
    return null;
  }
  var quotedMatch = /^(['"])([\s\S]*)\1$/.exec(quoted.trim());
  if (quotedMatch === null) return null;
  var rawPath = quotedMatch[2]!;
  var formatter =
    mode === 'computed'
      ? (zipHost.__zipSvgPathAbsoluteString as unknown)
      : (zipHost.__zipSvgPathSpecifiedString as unknown);
  if (typeof formatter !== 'function') return null;
  var formatted = (formatter as (data: string) => string | null)(rawPath);
  if (formatted === null || formatted === undefined || formatted === '') return null;
  var prefix = fillRule === 'evenodd' ? 'path(evenodd, "' : 'path("';
  return prefix + escapePathString(formatted) + '")';
}

function parseRoundedPart(tokens: string[]): string[] | null {
  if (tokens.length === 0) return null;
  var slashSeen = false;
  var beforeSlash = 0;
  var afterSlash = 0;
  var normalized: string[] = [];
  for (var i = 0; i < tokens.length; i++) {
    var token = tokens[i]!;
    if (token === '/') {
      if (slashSeen || beforeSlash === 0) return null;
      slashSeen = true;
      normalized.push(token);
      continue;
    }
    var canonical = canonicalLengthToken(token);
    if (canonical === null) return null;
    if (/^-/.test(canonical) && !MATH_FUNCTION.test(canonical)) return null;
    normalized.push(canonical);
    if (slashSeen) afterSlash++;
    else beforeSlash++;
  }
  if (slashSeen && (afterSlash === 0 || beforeSlash > 4 || afterSlash > 4)) return null;
  if (beforeSlash > 4) return null;
  return normalized;
}

function parseInsetParts(inner: string): { values: string[]; round: string[] | null } | null {
  var tokens = splitWhitespace(inner);
  if (tokens === null || tokens.length === 0) return null;
  var roundIndex = -1;
  for (var i = 0; i < tokens.length; i++) {
    if (tokens[i]!.toLowerCase() === 'round') {
      roundIndex = i;
      break;
    }
  }
  var valueTokens = roundIndex === -1 ? tokens : tokens.slice(0, roundIndex);
  var roundTokens = roundIndex === -1 ? null : tokens.slice(roundIndex + 1);
  if (valueTokens.length < 1 || valueTokens.length > 4) return null;
  var values: string[] = [];
  for (var valueIndex = 0; valueIndex < valueTokens.length; valueIndex++) {
    var canonical = canonicalLengthToken(valueTokens[valueIndex]!);
    if (canonical === null) return null;
    values.push(canonical);
  }
  var round: string[] | null = null;
  if (roundTokens !== null) {
    round = parseRoundedPart(roundTokens);
    if (round === null) return null;
  }
  return { values: values, round: round };
}

function parseRectParts(inner: string): { values: string[]; round: string[] | null } | null {
  var tokens = splitWhitespace(inner);
  if (tokens === null || tokens.length === 0) return null;
  var roundIndex = -1;
  for (var i = 0; i < tokens.length; i++) {
    if (tokens[i]!.toLowerCase() === 'round') {
      roundIndex = i;
      break;
    }
  }
  var valueTokens = roundIndex === -1 ? tokens : tokens.slice(0, roundIndex);
  var roundTokens = roundIndex === -1 ? null : tokens.slice(roundIndex + 1);
  if (valueTokens.length !== 4) return null;
  var values: string[] = [];
  for (var valueIndex = 0; valueIndex < valueTokens.length; valueIndex++) {
    if (valueTokens[valueIndex]!.toLowerCase() === 'auto') {
      values.push('auto');
      continue;
    }
    var canonical = canonicalLengthToken(valueTokens[valueIndex]!);
    if (canonical === null) return null;
    values.push(canonical);
  }
  var round: string[] | null = null;
  if (roundTokens !== null) {
    round = parseRoundedPart(roundTokens);
    if (round === null) return null;
  }
  return { values: values, round: round };
}

function formatRound(round: string[] | null): string {
  if (round === null) return '';
  var allZero = true;
  for (var i = 0; i < round.length; i++) {
    var token = round[i]!;
    if (token === '/') {
      allZero = false;
      break;
    }
    var numeric = /^([+-]?(?:\d+(?:\.\d+)?|\.\d+))(%|px|em|rem|cm|mm|in|pt|pc)$/i.exec(token);
    if (numeric === null || Number(numeric[1]) !== 0) {
      allZero = false;
      break;
    }
  }
  if (allZero) return '';
  return ' round ' + round.join(' ');
}

function resolveRoundTokens(
  round: string[] | null,
  ctx: StyleCtx,
  element: Element | null,
): string[] | null {
  if (round === null) return null;
  var out: string[] = [];
  for (var i = 0; i < round.length; i++) {
    var token = round[i]!;
    if (token === '/') {
      out.push(token);
      continue;
    }
    if (token.indexOf('%') !== -1) {
      var pct = percentNumber(token, ctx, element);
      if (pct !== null) {
        out.push(fmtNum(pct) + '%');
        continue;
      }
    }
    var resolved = resolveLengthToken(token, ctx, element);
    if (resolved === null) return null;
    out.push(resolved);
  }
  return out;
}

function formatInset(
  parts: { values: string[]; round: string[] | null },
  mode: 'specified' | 'computed',
  ctx: StyleCtx,
  element: Element | null,
): string | null {
  var values: string[] = [];
  for (var i = 0; i < parts.values.length; i++) {
    var token = parts.values[i]!;
    if (mode === 'specified') {
      values.push(token);
    } else {
      var resolved = resolveLengthToken(token, ctx, element);
      if (resolved === null) return null;
      values.push(resolved);
    }
  }
  var round = parts.round;
  if (mode === 'computed' && round !== null) {
    round = resolveRoundTokens(round, ctx, element);
    if (round === null) return null;
  }
  return 'inset(' + values.join(' ') + formatRound(round) + ')';
}

function rectComputedValue(
  parts: { values: string[]; round: string[] | null },
  ctx: StyleCtx,
  element: Element | null,
): string | null {
  if (parts.values.length !== 4) return null;
  var raws = parts.values;
  var top: string;
  var right: string;
  var bottom: string;
  var left: string;
  if (raws[0]!.toLowerCase() === 'auto') top = '0%';
  else {
    var topResolved = resolveLengthToken(raws[0]!, ctx, element);
    if (topResolved === null) return null;
    top = topResolved;
  }
  if (raws[1]!.toLowerCase() === 'auto') right = '0%';
  else {
    var rightResolved = resolveLengthToken(raws[1]!, ctx, element);
    if (rightResolved === null) return null;
    right = combineInsetOffset(100, [rightResolved]);
  }
  if (raws[2]!.toLowerCase() === 'auto') bottom = '0%';
  else {
    var bottomResolved = resolveLengthToken(raws[2]!, ctx, element);
    if (bottomResolved === null) return null;
    bottom = combineInsetOffset(100, [bottomResolved]);
  }
  if (raws[3]!.toLowerCase() === 'auto') left = '0%';
  else {
    var leftResolved = resolveLengthToken(raws[3]!, ctx, element);
    if (leftResolved === null) return null;
    left = leftResolved;
  }
  var round = parts.round;
  if (round !== null) {
    round = resolveRoundTokens(round, ctx, element);
    if (round === null) return null;
  }
  var roundText = formatRound(round);
  if (top === '0%' && right === '0%' && bottom === '0%' && left === '0%') {
    return 'inset(0%' + roundText + ')';
  }
  return 'inset(' + top + ' ' + right + ' ' + bottom + ' ' + left + roundText + ')';
}

function resolveRadiusToken(
  raw: string,
  mode: 'specified' | 'computed',
  ctx: StyleCtx,
  element: Element | null,
): string | null {
  if (isRadiusKeyword(raw)) return raw.toLowerCase();
  if (mode !== 'computed') {
    var canonical = canonicalLengthToken(raw);
    if (canonical === null) return null;
    if (/^-/.test(canonical) && !MATH_FUNCTION.test(canonical)) return null;
    return canonical;
  }
  var resolved = resolveLengthToken(raw, ctx, element);
  if (resolved === null) return null;
  if (/^-/.test(resolved)) return '0px';
  return resolved;
}

function parseCircle(
  inner: string,
  mode: 'specified' | 'computed',
  ctx: StyleCtx,
  element: Element | null,
): string | null {
  var tokens = splitWhitespace(inner);
  if (tokens === null) return null;
  var atIndex = -1;
  for (var i = 0; i < tokens.length; i++) {
    if (tokens[i]!.toLowerCase() === 'at') {
      if (atIndex !== -1) return null;
      atIndex = i;
    }
  }
  var radiusTokens = atIndex === -1 ? tokens : tokens.slice(0, atIndex);
  if (radiusTokens.length > 1) return null;
  var radius: string | null = null;
  if (radiusTokens.length === 1) {
    radius = resolveRadiusToken(radiusTokens[0]!, mode, ctx, element);
    if (radius === null) return null;
    if (radius === 'closest-side') radius = null;
  }
  var position: string | null = null;
  if (atIndex !== -1) {
    var posText = tokens.slice(atIndex + 1).join(' ');
    position = formatPositionForMode(posText, mode, ctx, element);
    if (position === null) return null;
  }
  var args = '';
  if (radius !== null) args += radius;
  if (position !== null) {
    if (args !== '') args += ' ';
    args += 'at ' + position;
  }
  return 'circle(' + args + ')';
}

function parseEllipse(
  inner: string,
  mode: 'specified' | 'computed',
  ctx: StyleCtx,
  element: Element | null,
): string | null {
  var tokens = splitWhitespace(inner);
  if (tokens === null) return null;
  var atIndex = -1;
  for (var i = 0; i < tokens.length; i++) {
    if (tokens[i]!.toLowerCase() === 'at') {
      if (atIndex !== -1) return null;
      atIndex = i;
    }
  }
  var radiusTokens = atIndex === -1 ? tokens : tokens.slice(0, atIndex);
  if (radiusTokens.length > 2) return null;
  var radii: string[] = [];
  for (var r = 0; r < radiusTokens.length; r++) {
    var radius = resolveRadiusToken(radiusTokens[r]!, mode, ctx, element);
    if (radius === null) return null;
    radii.push(radius);
  }
  if (
    (radii.length === 1 && radii[0] === 'closest-side') ||
    (radii.length === 2 && radii[0] === 'closest-side' && radii[1] === 'closest-side')
  ) {
    radii = [];
  }
  var position: string | null = null;
  if (atIndex !== -1) {
    position = formatPositionForMode(tokens.slice(atIndex + 1).join(' '), mode, ctx, element);
    if (position === null) return null;
  }
  var args = radii.join(' ');
  if (position !== null) {
    if (args !== '') args += ' ';
    args += 'at ' + position;
  }
  return 'ellipse(' + args + ')';
}

function resolvePolygonPoint(
  point: string,
  mode: 'specified' | 'computed',
  ctx: StyleCtx,
  element: Element | null,
): string | null {
  var tokens = splitWhitespace(point);
  if (tokens === null || tokens.length !== 2) return null;
  var out: string[] = [];
  for (var i = 0; i < tokens.length; i++) {
    var token =
      mode === 'computed'
        ? resolveLengthToken(tokens[i]!, ctx, element)
        : canonicalLengthToken(tokens[i]!);
    if (token === null) return null;
    out.push(token);
  }
  return out.join(' ');
}

function parsePolygon(
  inner: string,
  mode: 'specified' | 'computed',
  ctx: StyleCtx,
  element: Element | null,
): string | null {
  var args = splitCommas(inner);
  if (args === null || args.length === 0) return null;
  var fillRule = '';
  var start = 0;
  var roundToken: string | null = null;
  var firstTokens = splitWhitespace(args[0]!);
  if (firstTokens === null || firstTokens.length === 0) return null;
  var headIndex = 0;
  if (headIndex < firstTokens.length) {
    var firstLower = firstTokens[headIndex]!.toLowerCase();
    if (firstLower === 'evenodd' || firstLower === 'nonzero') {
      fillRule = firstLower === 'evenodd' ? 'evenodd' : '';
      headIndex++;
    }
  }
  if (headIndex < firstTokens.length && firstTokens[headIndex]!.toLowerCase() === 'round') {
    headIndex++;
    if (headIndex !== firstTokens.length - 1) return null;
    var rawRound = firstTokens[headIndex]!;
    if (/%$/.test(rawRound)) return null;
    var parsedRound = toLengthForMode(rawRound, mode, ctx, element);
    if (parsedRound === null) return null;
    if (/^-/.test(parsedRound) && !MATH_FUNCTION.test(parsedRound)) return null;
    if (parsedRound === '0px' || parsedRound === '0') roundToken = null;
    else roundToken = parsedRound;
    start = 1;
  } else if (headIndex > 0 && firstTokens.length === 1) {
    start = 1;
  } else if (headIndex > 0) {
    return null;
  }
  if (start >= args.length) return null;
  var points: string[] = [];
  for (var i = start; i < args.length; i++) {
    if (args[i] === '') return null;
    var point = resolvePolygonPoint(args[i]!, mode, ctx, element);
    if (point === null) return null;
    points.push(point);
  }
  var headParts: string[] = [];
  if (fillRule === 'evenodd') headParts.push('evenodd');
  if (roundToken !== null) headParts.push('round ' + roundToken);
  var prefix = headParts.length === 0 ? '' : headParts.join(' ') + ', ';
  return 'polygon(' + prefix + points.join(', ') + ')';
}

function isAngleToken(token: string): boolean {
  return ANGLE_PATTERN.test(token.trim());
}

function toLengthForMode(
  token: string,
  mode: 'specified' | 'computed',
  ctx: StyleCtx,
  element: Element | null,
): string | null {
  return mode === 'computed'
    ? resolveLengthToken(token, ctx, element)
    : canonicalLengthToken(token);
}

function parseShapeCommand(
  commandText: string,
  mode: 'specified' | 'computed',
  ctx: StyleCtx,
  element: Element | null,
): string | null {
  var tokens = splitWhitespace(commandText);
  if (tokens === null || tokens.length === 0) return null;
  var first = tokens[0]!.toLowerCase();
  if (first === 'close') return tokens.length === 1 ? 'close' : null;
  if (first === 'move') {
    if (tokens.length < 3) return null;
    var moveDir = tokens[1]!.toLowerCase();
    if (moveDir !== 'to' && moveDir !== 'by') return null;
    var movePos = formatPositionForMode(tokens.slice(2).join(' '), mode, ctx, element);
    if (movePos === null) return null;
    return 'move ' + moveDir + ' ' + movePos;
  }
  if (first === 'line') {
    if (tokens.length < 3) return null;
    var lineDir = tokens[1]!.toLowerCase();
    if (lineDir !== 'to' && lineDir !== 'by') return null;
    var linePos = formatPositionForMode(tokens.slice(2).join(' '), mode, ctx, element);
    if (linePos === null) return null;
    return 'line ' + lineDir + ' ' + linePos;
  }
  if (first === 'smooth') {
    if (tokens.length < 3 || tokens[1]!.toLowerCase() !== 'to') return null;
    var smoothWith = -1;
    for (var swi = 2; swi < tokens.length; swi++) {
      if (tokens[swi]!.toLowerCase() === 'with') {
        smoothWith = swi;
        break;
      }
    }
    var smoothEnd = smoothWith === -1 ? tokens.length : smoothWith;
    var smoothPos = formatPositionForMode(tokens.slice(2, smoothEnd).join(' '), mode, ctx, element);
    if (smoothPos === null) return null;
    var smoothOut = 'smooth to ' + smoothPos;
    if (smoothWith !== -1) {
      var smoothControls = tokens.slice(smoothWith + 1);
      if (smoothControls.length < 1 || smoothControls.length > 2) return null;
      var smoothParts: string[] = [];
      for (var sci = 0; sci < smoothControls.length; sci++) {
        var smoothControl = toLengthForMode(smoothControls[sci]!, mode, ctx, element);
        if (smoothControl === null) return null;
        smoothParts.push(smoothControl);
      }
      smoothOut += ' with ' + smoothParts.join(' ');
    }
    return smoothOut;
  }
  if (first === 'hline' || first === 'vline') {
    if (tokens.length !== 3) return null;
    var lineDirWord = tokens[1]!.toLowerCase();
    if (lineDirWord !== 'to' && lineDirWord !== 'by') return null;
    var lineLength = toLengthForMode(tokens[2]!, mode, ctx, element);
    if (lineLength === null) return null;
    return first + ' ' + lineDirWord + ' ' + lineLength;
  }
  if (first === 'curve') {
    if (tokens.length < 5) return null;
    var curveDir = tokens[1]!.toLowerCase();
    if (curveDir !== 'to' && curveDir !== 'by') return null;
    var withIndex = -1;
    for (var wi = 2; wi < tokens.length; wi++) {
      if (tokens[wi]!.toLowerCase() === 'with') {
        withIndex = wi;
        break;
      }
    }
    if (withIndex === -1) return null;
    var curvePos = formatPositionForMode(tokens.slice(2, withIndex).join(' '), mode, ctx, element);
    if (curvePos === null) return null;
    var controls = tokens.slice(withIndex + 1);
    var slashIndex = -1;
    for (var si = 0; si < controls.length; si++) {
      if (controls[si] === '/') {
        if (slashIndex !== -1) return null;
        slashIndex = si;
      }
    }
    var firstControls = slashIndex === -1 ? controls : controls.slice(0, slashIndex);
    var secondControls = slashIndex === -1 ? [] : controls.slice(slashIndex + 1);
    if (firstControls.length !== 2) return null;
    if (slashIndex !== -1 && secondControls.length !== 2) return null;
    var controlParts: string[] = [];
    for (var ci = 0; ci < firstControls.length; ci++) {
      var control = toLengthForMode(firstControls[ci]!, mode, ctx, element);
      if (control === null) return null;
      controlParts.push(control);
    }
    var secondParts: string[] = [];
    for (var cj = 0; cj < secondControls.length; cj++) {
      var secondControl = toLengthForMode(secondControls[cj]!, mode, ctx, element);
      if (secondControl === null) return null;
      secondParts.push(secondControl);
    }
    var curveOut = 'curve ' + curveDir + ' ' + curvePos + ' with ' + controlParts.join(' ');
    if (slashIndex !== -1) curveOut += ' / ' + secondParts.join(' ');
    return curveOut;
  }
  if (first === 'arc') {
    if (tokens.length < 6) return null;
    var arcDir = tokens[1]!.toLowerCase();
    if (arcDir !== 'by' && arcDir !== 'to') return null;
    var ofIndex = -1;
    for (var oi = 2; oi < tokens.length; oi++) {
      if (tokens[oi]!.toLowerCase() === 'of') {
        ofIndex = oi;
        break;
      }
    }
    if (ofIndex === -1) return null;
    var arcPos = formatPositionForMode(tokens.slice(2, ofIndex).join(' '), mode, ctx, element);
    if (arcPos === null) return null;
    var rest = tokens.slice(ofIndex + 1);
    if (rest.length === 0) return null;
    var radiusCount = 0;
    var restIndex = 0;
    var resolvedRest: string[] = [];
    while (restIndex < rest.length && radiusCount < 2) {
      var radiusToken = toLengthForMode(rest[restIndex]!, mode, ctx, element);
      if (radiusToken === null) break;
      resolvedRest.push(radiusToken);
      restIndex++;
      radiusCount++;
    }
    if (radiusCount === 0) return null;
    var directionSeen = false;
    var sizeSeen = false;
    while (restIndex < rest.length) {
      var word = rest[restIndex]!.toLowerCase();
      if (word === 'cw' || word === 'ccw') {
        if (directionSeen) return null;
        directionSeen = true;
        resolvedRest.push(word);
        restIndex++;
        continue;
      }
      if (word === 'small' || word === 'large') {
        if (sizeSeen) return null;
        sizeSeen = true;
        resolvedRest.push(word);
        restIndex++;
        continue;
      }
      if (word === 'rotate') {
        if (restIndex + 1 >= rest.length) return null;
        var angle = rest[restIndex + 1]!;
        if (!isAngleToken(angle)) return null;
        resolvedRest.push('rotate');
        resolvedRest.push(angle);
        restIndex += 2;
        if (restIndex !== rest.length) return null;
        continue;
      }
      return null;
    }
    var canonicalRest: string[] = [];
    for (var ari = 0; ari < resolvedRest.length; ari++) {
      var arcWord = resolvedRest[ari]!;
      if (arcWord === 'small') continue;
      if (arcWord === 'rotate') {
        var arcAngle = resolvedRest[ari + 1] || '';
        var angleMatch = /^([+-]?(?:\d+(?:\.\d+)?|\.\d+))(deg|rad|grad|turn)$/i.exec(arcAngle);
        if (angleMatch !== null) {
          var degValue =
            Number(angleMatch[1]) *
            (angleMatch[2]!.toLowerCase() === 'rad'
              ? 180 / Math.PI
              : angleMatch[2]!.toLowerCase() === 'grad'
                ? 0.9
                : angleMatch[2]!.toLowerCase() === 'turn'
                  ? 360
                  : 1);
          if (degValue === 0) {
            ari++;
            continue;
          }
        }
      }
      canonicalRest.push(arcWord);
    }
    return 'arc ' + arcDir + ' ' + arcPos + ' of ' + canonicalRest.join(' ');
  }
  return null;
}

function parseShapeFunction(
  inner: string,
  mode: 'specified' | 'computed',
  ctx: StyleCtx,
  element: Element | null,
): string | null {
  var parts = splitCommas(inner);
  if (parts === null || parts.length < 2) return null;
  var fromTokens = splitWhitespace(parts[0]!);
  if (fromTokens === null) return null;
  var fillRule = '';
  var fromStart = 0;
  if (fromTokens.length > 0) {
    var ruleWord = fromTokens[0]!.toLowerCase();
    if (ruleWord === 'evenodd' || ruleWord === 'nonzero') {
      fillRule = ruleWord === 'evenodd' ? 'evenodd ' : '';
      fromStart = 1;
    }
  }
  if (fromTokens.length - fromStart !== 3) return null;
  if (fromTokens[fromStart]!.toLowerCase() !== 'from') return null;
  var fromPos = formatPositionForMode(
    fromTokens.slice(fromStart + 1).join(' '),
    mode,
    ctx,
    element,
  );
  if (fromPos === null) return null;
  var out = ['shape(' + fillRule + 'from ' + fromPos];
  for (var i = 1; i < parts.length; i++) {
    if (parts[i] === '') return null;
    var command = parseShapeCommand(parts[i]!, mode, ctx, element);
    if (command === null) return null;
    out.push(command);
  }
  return out.join(', ') + ')';
}

function functionTokenParts(token: string): { name: string; inner: string } | null {
  var open = token.indexOf('(');
  if (open <= 0 || token.charAt(token.length - 1) !== ')') return null;
  var depth = 0;
  var quote = '';
  for (var i = open; i < token.length; i++) {
    var ch = token.charAt(i);
    if (quote !== '') {
      if (ch === '\\' && i + 1 < token.length) i++;
      else if (ch === quote) quote = '';
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      continue;
    }
    if (ch === '(') depth++;
    else if (ch === ')') {
      depth--;
      if (depth === 0 && i !== token.length - 1) return null;
      if (depth < 0) return null;
    }
  }
  if (depth !== 0) return null;
  return { name: token.slice(0, open).toLowerCase(), inner: token.slice(open + 1, -1) };
}

function parseXywhParts(inner: string): { values: string[]; round: string[] | null } | null {
  var tokens = splitWhitespace(inner);
  if (tokens === null || tokens.length === 0) return null;
  var roundIndex = -1;
  for (var i = 0; i < tokens.length; i++) {
    if (tokens[i]!.toLowerCase() === 'round') {
      roundIndex = i;
      break;
    }
  }
  var valueTokens = roundIndex === -1 ? tokens : tokens.slice(0, roundIndex);
  var roundTokens = roundIndex === -1 ? null : tokens.slice(roundIndex + 1);
  if (valueTokens.length !== 4) return null;
  var values: string[] = [];
  for (var valueIndex = 0; valueIndex < valueTokens.length; valueIndex++) {
    var canonical = canonicalLengthToken(valueTokens[valueIndex]!);
    if (canonical === null) return null;
    values.push(canonical);
  }
  var round: string[] | null = null;
  if (roundTokens !== null) {
    round = parseRoundedPart(roundTokens);
    if (round === null) return null;
  }
  return { values: values, round: round };
}

function decomposeOffsetTerm(term: string): {
  percent: number;
  lengths: Array<{ value: number; unit: string }>;
} {
  var out = { percent: 0, lengths: [] as Array<{ value: number; unit: string }> };
  var text = term.trim();
  if (/%$/.test(text) && !MATH_FUNCTION.test(text)) {
    out.percent = Number(text.slice(0, -1));
    return out;
  }
  var pxMatch = /^([+-]?(?:\d+(?:\.\d+)?|\.\d+))px$/i.exec(text);
  if (pxMatch !== null) {
    var pxValue = Number(pxMatch[1]);
    if (pxValue !== 0) out.lengths.push({ value: pxValue, unit: 'px' });
    return out;
  }
  if (MATH_FUNCTION.test(text)) {
    var inner = text.replace(/^calc\(/i, '').replace(/\)$/i, '');
    var re = /([+-]?)\s*(\d+(?:\.\d+)?|\.\d+)(px|%)?/gi;
    var match: RegExpExecArray | null;
    while ((match = re.exec(inner)) !== null) {
      var sign = match[1] === '-' ? -1 : 1;
      var num = Number(match[2]) * sign;
      var unit = (match[3] || '').toLowerCase();
      if (unit === '%') out.percent += num;
      else if (unit === 'px' && num !== 0) out.lengths.push({ value: num, unit: 'px' });
    }
  }
  return out;
}

function combineInsetOffset(percentBase: number, terms: string[]): string {
  var totalPercent = percentBase;
  var lengthTotal = 0;
  for (var i = 0; i < terms.length; i++) {
    var part = decomposeOffsetTerm(terms[i]!);
    totalPercent -= part.percent;
    for (var j = 0; j < part.lengths.length; j++) {
      lengthTotal -= part.lengths[j]!.value;
    }
  }
  if (lengthTotal === 0 || Math.abs(lengthTotal) < 1e-9) return fmtNum(totalPercent) + '%';
  var lengthText = fmtNum(Math.abs(lengthTotal)) + 'px';
  if (totalPercent === 0) {
    return lengthTotal < 0 ? 'calc(-' + lengthText + ')' : lengthText;
  }
  var percentText = fmtNum(totalPercent) + '%';
  return 'calc(' + percentText + (lengthTotal < 0 ? ' - ' : ' + ') + lengthText + ')';
}

function xywhComputedValue(
  parts: { values: string[]; round: string[] | null },
  ctx: StyleCtx,
  element: Element | null,
): string | null {
  var resolved: string[] = [];
  for (var i = 0; i < parts.values.length; i++) {
    var value = resolveLengthToken(parts.values[i]!, ctx, element);
    if (value === null) return null;
    resolved.push(value);
  }
  var x = resolved[0]!;
  var y = resolved[1]!;
  var w = resolved[2]!;
  var h = resolved[3]!;
  var right = combineInsetOffset(100, [x, w]);
  var bottom = combineInsetOffset(100, [y, h]);
  var top = y === '0px' ? '0px' : y;
  var left = x === '0px' ? '0px' : x;
  var round = parts.round;
  if (round !== null) {
    round = resolveRoundTokens(round, ctx, element);
    if (round === null) return null;
  }
  return 'inset(' + top + ' ' + right + ' ' + bottom + ' ' + left + formatRound(round) + ')';
}

function parseShapeToken(
  token: string,
  mode: 'specified' | 'computed',
  ctx: StyleCtx,
  element: Element | null,
): string | null {
  var parts = functionTokenParts(token);
  if (parts === null) return null;
  if (parts.name === 'circle') return parseCircle(parts.inner, mode, ctx, element);
  if (parts.name === 'ellipse') return parseEllipse(parts.inner, mode, ctx, element);
  if (parts.name === 'polygon') return parsePolygon(parts.inner, mode, ctx, element);
  if (parts.name === 'path') return parsePathFunction(parts.inner, mode);
  if (parts.name === 'shape') return parseShapeFunction(parts.inner, mode, ctx, element);
  if (parts.name === 'inset') {
    var insetParts = parseInsetParts(parts.inner);
    if (insetParts === null) return null;
    return formatInset(insetParts, mode, ctx, element);
  }
  if (parts.name === 'rect') {
    var rectParts = parseRectParts(parts.inner);
    if (rectParts === null) return null;
    if (mode === 'computed') return rectComputedValue(rectParts, ctx, element);
    return 'rect(' + rectParts.values.join(' ') + formatRound(rectParts.round) + ')';
  }
  if (parts.name === 'xywh') {
    var xywhParts = parseXywhParts(parts.inner);
    if (xywhParts === null) return null;
    if (mode === 'computed') return xywhComputedValue(xywhParts, ctx, element);
    return 'xywh(' + xywhParts.values.join(' ') + formatRound(xywhParts.round) + ')';
  }
  return null;
}

var SPECIFIED_CTX: StyleCtx = { fontSize: 16 };

function parseShapeOutside(
  text: string,
  mode: 'specified' | 'computed',
  ctx: StyleCtx,
  element: Element | null,
): string | null {
  var trimmed = text.trim();
  if (trimmed === '') return null;
  if (trimmed.toLowerCase() === 'none') return mode === 'computed' ? 'none' : 'none';
  var tokens = splitWhitespace(trimmed);
  if (tokens === null || tokens.length === 0 || tokens.length > 2) return null;
  if (tokens.length === 1) {
    if (isBox(tokens[0]!)) return tokens[0]!.toLowerCase();
    if (tokens[0]!.toLowerCase().slice(0, 6) === 'image(') {
      return canonicalizeImageFunction(tokens[0]!, mode, ctx, element);
    }
    return parseShapeToken(tokens[0]!, mode, ctx, element);
  }
  var firstIsBox = isBox(tokens[0]!);
  var secondIsBox = isBox(tokens[1]!);
  if (firstIsBox === secondIsBox) return null;
  var boxToken = firstIsBox ? tokens[0]! : tokens[1]!;
  var shapeToken = firstIsBox ? tokens[1]! : tokens[0]!;
  var shape = parseShapeToken(shapeToken, mode, ctx, element);
  if (shape === null) return null;
  var box = boxToken.toLowerCase();
  if (box === 'margin-box') return shape;
  return shape + ' ' + box;
}

function isClipGeometryBox(token: string): boolean {
  var lower = token.toLowerCase();
  return (
    lower === 'border-box' ||
    lower === 'padding-box' ||
    lower === 'content-box' ||
    lower === 'margin-box' ||
    lower === 'fill-box' ||
    lower === 'stroke-box' ||
    lower === 'view-box' ||
    lower === 'half-border-box'
  );
}

function parseClipPath(
  text: string,
  mode: 'specified' | 'computed',
  ctx: StyleCtx,
  element: Element | null,
): string | null {
  var trimmed = text.trim();
  if (trimmed === '') return null;
  var lower = trimmed.toLowerCase();
  if (lower === 'none') return 'none';
  if (lower.slice(0, 4) === 'url(' && balancedToken(trimmed)) return trimmed;
  var tokens = splitWhitespace(trimmed);
  if (tokens === null || tokens.length === 0 || tokens.length > 2) return null;
  if (tokens.length === 1) {
    if (isClipGeometryBox(tokens[0]!)) return tokens[0]!.toLowerCase();
    return parseShapeToken(tokens[0]!, mode, ctx, element);
  }
  var firstIsBox = isClipGeometryBox(tokens[0]!);
  var secondIsBox = isClipGeometryBox(tokens[1]!);
  if (firstIsBox === secondIsBox) return null;
  var boxToken = firstIsBox ? tokens[0]! : tokens[1]!;
  var shapeToken = firstIsBox ? tokens[1]! : tokens[0]!;
  var shape = parseShapeToken(shapeToken, mode, ctx, element);
  if (shape === null) return null;
  var box = boxToken.toLowerCase();
  if (box === 'border-box') return shape;
  return shape + ' ' + box;
}

export function normalizeMaskPositionLayer(
  text: string,
  mode: 'specified' | 'computed',
  ctx: StyleCtx,
  element: Element | null,
): string | null {
  return formatPositionForMode(text, mode, ctx, element);
}

export function canonicalMaskLength(token: string): string | null {
  return canonicalLengthToken(token);
}

export function resolveMaskLength(
  token: string,
  ctx: StyleCtx,
  element: Element | null,
): string | null {
  return resolveLengthToken(token, ctx, element);
}

export function prepareClipPathValue(text: string): string | null {
  var trimmed = text.trim();
  if (WIDE_KEYWORDS[trimmed.toLowerCase()] === true) return trimmed.toLowerCase();
  return parseClipPath(trimmed, 'specified', SPECIFIED_CTX, null);
}

export function computeClipPathValue(
  specified: string,
  ctx: StyleCtx,
  element: Element | null,
): string {
  var computed = parseClipPath(specified, 'computed', ctx, element);
  return computed === null ? specified : computed;
}

function parseClipFunction(
  text: string,
  mode: 'specified' | 'computed',
  ctx: StyleCtx,
  element: Element | null,
): string | null {
  var trimmed = text.trim();
  if (trimmed === '') return null;
  if (trimmed.toLowerCase() === 'auto') return 'auto';
  var parts = functionTokenParts(trimmed);
  if (parts === null || parts.name !== 'rect') return null;
  var args = splitCommas(parts.inner);
  if (args === null || args.length !== 4) return null;
  var out: string[] = [];
  for (var i = 0; i < args.length; i++) {
    var token = args[i]!.trim();
    if (token === '') return null;
    if (token.toLowerCase() === 'auto') {
      out.push('auto');
      continue;
    }
    if (/%$/.test(token) || token.indexOf('%') !== -1) return null;
    if (mode === 'computed') {
      var resolved = resolveLengthToken(token, ctx, element);
      if (resolved === null) return null;
      out.push(resolved);
    } else {
      var canonical = canonicalLengthToken(token);
      if (canonical === null) return null;
      out.push(canonical);
    }
  }
  return 'rect(' + out.join(', ') + ')';
}

export function prepareClipValue(text: string): string | null {
  var trimmed = text.trim();
  if (WIDE_KEYWORDS[trimmed.toLowerCase()] === true) return trimmed.toLowerCase();
  return parseClipFunction(trimmed, 'specified', SPECIFIED_CTX, null);
}

export function computeClipValue(
  specified: string,
  ctx: StyleCtx,
  element: Element | null,
): string {
  var computed = parseClipFunction(specified, 'computed', ctx, element);
  return computed === null ? specified : computed;
}

export function prepareShapeOutsideValue(text: string): string | null {
  var trimmed = text.trim();
  if (WIDE_KEYWORDS[trimmed.toLowerCase()] === true) return trimmed.toLowerCase();
  return parseShapeOutside(trimmed, 'specified', SPECIFIED_CTX, null);
}

interface BorderShapePair {
  shape: string;
  box: string | undefined;
}

function parseBorderShape(
  text: string,
  mode: 'specified' | 'computed',
  ctx: StyleCtx,
  element: Element | null,
): string | null {
  var trimmed = text.trim();
  if (trimmed === '') return null;
  if (trimmed.toLowerCase() === 'none') return 'none';
  var tokens = splitWhitespace(trimmed);
  if (tokens === null || tokens.length === 0) return null;
  var pairs: BorderShapePair[] = [];
  var index = 0;
  while (index < tokens.length && pairs.length < 2) {
    var shape = parseShapeToken(tokens[index]!, mode, ctx, element);
    if (shape === null) return null;
    index++;
    var box: string | undefined = undefined;
    if (index < tokens.length && isBox(tokens[index]!)) {
      box = tokens[index]!.toLowerCase();
      index++;
    }
    pairs.push({ shape: shape, box: box });
  }
  if (index !== tokens.length || pairs.length === 0) return null;
  if (
    pairs.length === 2 &&
    pairs[0]!.shape === pairs[1]!.shape &&
    pairs[0]!.box !== undefined &&
    pairs[0]!.box === pairs[1]!.box
  ) {
    pairs = [pairs[0]!];
  }
  if (pairs.length === 1) {
    var single = pairs[0]!;
    if (single.box !== undefined && single.box !== 'half-border-box') {
      return single.shape + ' ' + single.box;
    }
    return single.shape;
  }
  var first = pairs[0]!;
  var second = pairs[1]!;
  var firstText = first.shape;
  if (first.box !== undefined && first.box !== 'border-box') firstText += ' ' + first.box;
  var secondText = second.shape;
  if (second.box !== undefined && second.box !== 'padding-box') secondText += ' ' + second.box;
  return firstText + ' ' + secondText;
}

export function prepareBorderShapeValue(text: string): string | null {
  var trimmed = text.trim();
  if (WIDE_KEYWORDS[trimmed.toLowerCase()] === true) return trimmed.toLowerCase();
  return parseBorderShape(trimmed, 'specified', SPECIFIED_CTX, null);
}

export function computeBorderShapeValue(
  specified: string,
  ctx: StyleCtx,
  element: Element | null,
): string {
  var trimmed = specified.trim();
  if (WIDE_KEYWORDS[trimmed.toLowerCase()] === true) return trimmed;
  var computed = parseBorderShape(trimmed, 'computed', ctx, element);
  return computed === null ? specified : computed;
}

export function prepareShapeImageThresholdValue(text: string): string | null {
  var trimmed = text.trim();
  if (WIDE_KEYWORDS[trimmed.toLowerCase()] === true) return trimmed.toLowerCase();
  if (trimmed === '') return null;
  if (/%$/.test(trimmed)) {
    var percentText = trimmed.slice(0, -1);
    if (!NUMBER_PATTERN.test(percentText)) return null;
    var percent = Number(percentText) / 100;
    if (!isFinite(percent)) return null;
    return fmtNum(percent);
  }
  if (!NUMBER_PATTERN.test(trimmed)) return null;
  var value = Number(trimmed);
  if (!isFinite(value)) return null;
  return fmtNum(value);
}

export function computeShapeOutsideValue(
  specified: string,
  ctx: StyleCtx,
  element: Element | null,
): string {
  var computed = parseShapeOutside(specified, 'computed', ctx, element);
  return computed === null ? specified : computed;
}

export function computeShapeImageThresholdValue(specified: string): string {
  var value = Number(specified);
  if (!isFinite(value)) return '0';
  if (value < 0) value = 0;
  if (value > 1) value = 1;
  return fmtNum(value);
}
