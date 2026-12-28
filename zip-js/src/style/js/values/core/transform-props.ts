// Parsing and computed values for CSS Transforms properties.
//
// Covers `backface-visibility`, `perspective`, `perspective-origin`,
// `transform-origin`, the individual `rotate`/`scale` properties and the
// `-webkit-transform` / `-webkit-perspective` aliases.

import {
  calcExpression,
  fmtNum,
  isLengthUnit,
  lengthFactor,
  numericToken,
} from './normalize-length';
import { canonicalMathValue, mathValueKind } from './math-canonical';
import { evaluateAngleDegrees, evaluateLengthText, evaluateMathNumberText, simplifyMathNumberText } from './zoom-value';
import { mathType } from './shorthands';
import { MATH_FUNCTION, WIDE_KEYWORDS, balanced, colorTokens } from './declaration-grammars';
import type { StyleCtx } from './state';
import { specifiedBoxSizeForElement } from './trees';

function closeParens(text: string): string | null {
  var out = text;
  var depth = 0;
  for (var i = 0; i < out.length; i++) {
    var ch = out.charAt(i);
    if (ch === '(') depth++;
    else if (ch === ')') {
      depth--;
      if (depth < 0) return null;
    }
  }
  while (depth > 0) {
    out += ')';
    depth--;
  }
  return out;
}

function isWide(text: string): string | null {
  var lower = text.toLowerCase();
  return WIDE_KEYWORDS[lower] === true ? lower : null;
}

// ---------------------------------------------------------------------------
// backface-visibility

export function prepareBackfaceVisibility(text: string): string | null {
  var wide = isWide(text);
  if (wide !== null) return wide;
  var lower = text.toLowerCase();
  return lower === 'visible' || lower === 'hidden' ? lower : null;
}

// ---------------------------------------------------------------------------
// perspective / -webkit-perspective

function canonicalLengthOnly(token: string): string | null {
  var text = token.trim();
  if (text === '') return null;
  if (MATH_FUNCTION.test(text)) {
    var closed = closeParens(text);
    if (closed === null || !balanced(closed)) return null;
    var kind = mathType(closed);
    if (kind !== 'length') return null;
    return canonicalMathValue(closed);
  }
  var match = numericToken(text);
  if (match === null) return null;
  var number = Number(match[1]);
  if (!isFinite(number)) return null;
  var unit = match[2]!.toLowerCase();
  if (unit === '') return number === 0 ? '0px' : null;
  if (!isLengthUnit(unit)) return null;
  return fmtNum(number) + unit;
}

export function preparePerspective(text: string, webkit: boolean = false): string | null {
  var wide = isWide(text);
  if (wide !== null) return wide;
  if (text.toLowerCase() === 'none') return 'none';
  if (MATH_FUNCTION.test(text)) {
    var closed = closeParens(text);
    if (closed === null || !balanced(closed)) return null;
    var kind = mathType(closed);
    if (kind !== 'length') return null;
    return canonicalMathValue(closed);
  }
  var match = numericToken(text);
  if (match === null) return null;
  var number = Number(match[1]);
  if (!isFinite(number)) return null;
  var unit = match[2]!.toLowerCase();
  if (unit === '') {
    if (!webkit) return null;
    if (number < 0) return null;
    return fmtNum(number) + 'px';
  }
  if (unit === '%' || !isLengthUnit(unit)) return null;
  if (number < 0) return null;
  return fmtNum(number) + unit;
}

export function computePerspective(
  raw: string,
  ctx: StyleCtx,
  element: Element | null,
  webkit: boolean = false,
): string | null {
  var text = String(raw).trim();
  var lower = text.toLowerCase();
  if (lower === 'none' || WIDE_KEYWORDS[lower] === true) return null;
  var value = evaluateLengthText(text, ctx, element);
  if (value === null) return null;
  if (!isFinite(value)) value = 0;
  if (value < 0) value = 0;
  return fmtNum(value) + 'px';
}

// ---------------------------------------------------------------------------
// positions (perspective-origin and transform-origin)

type AxisValue =
  | { kind: 'keyword'; keyword: string; offset: string | null }
  | { kind: 'length'; text: string };

type OriginValue = { x: AxisValue; y: AxisValue; z: string | null };

function isHorizontalKeyword(keyword: string): boolean {
  return keyword === 'left' || keyword === 'right';
}

function isVerticalKeyword(keyword: string): boolean {
  return keyword === 'top' || keyword === 'bottom';
}

function canonicalLengthPercentage(token: string): string | null {
  var text = token.trim();
  if (text === '') return null;
  if (MATH_FUNCTION.test(text)) {
    var closed = closeParens(text);
    if (closed === null || !balanced(closed)) return null;
    var kind = mathValueKind(closed) || mathType(closed);
    if (kind !== 'length' && kind !== 'percentage' && kind !== 'mixed') return null;
    var canonical = canonicalMathValue(closed);
    return canonical === null ? closed : canonical;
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

function parseAxisToken(token: string): AxisValue | null {
  var lower = token.toLowerCase();
  if (
    lower === 'left' ||
    lower === 'right' ||
    lower === 'top' ||
    lower === 'bottom' ||
    lower === 'center'
  ) {
    return { kind: 'keyword', keyword: lower, offset: null };
  }
  var length = canonicalLengthPercentage(token);
  if (length === null) return null;
  return { kind: 'length', text: length };
}

function axisString(value: AxisValue): string {
  if (value.kind === 'length') return value.text;
  return value.offset === null ? value.keyword : value.keyword + ' ' + value.offset;
}

function pairOrigins(first: AxisValue, second: AxisValue): { x: AxisValue; y: AxisValue } | null {
  if (first.kind === 'length' && second.kind === 'length') {
    return { x: first, y: second };
  }
  if (first.kind === 'keyword' && second.kind === 'keyword') {
    var a = first.keyword;
    var b = second.keyword;
    var aH = isHorizontalKeyword(a);
    var aV = isVerticalKeyword(a);
    var bH = isHorizontalKeyword(b);
    var bV = isVerticalKeyword(b);
    var aC = a === 'center';
    var bC = b === 'center';
    if (aH && (bV || bC)) return { x: first, y: second };
    if (aV && (bH || bC)) return { x: second, y: first };
    if (aC && bH) return { x: second, y: first };
    if (aC && (bV || bC)) return { x: first, y: second };
    return null;
  }
  if (first.kind === 'keyword' && second.kind === 'length') {
    if (isHorizontalKeyword(first.keyword) || first.keyword === 'center') {
      return { x: first, y: second };
    }
    return null;
  }
  if (first.kind === 'length' && second.kind === 'keyword') {
    if (isVerticalKeyword(second.keyword) || second.keyword === 'center') {
      return { x: first, y: second };
    }
    return null;
  }
  return null;
}

function singleOrigin(token: string): OriginValue | null {
  var part = parseAxisToken(token);
  if (part === null) return null;
  if (part.kind === 'length') {
    return { x: part, y: { kind: 'keyword', keyword: 'center', offset: null }, z: null };
  }
  if (isVerticalKeyword(part.keyword)) {
    return { x: { kind: 'keyword', keyword: 'center', offset: null }, y: part, z: null };
  }
  if (part.keyword === 'center') {
    return {
      x: { kind: 'keyword', keyword: 'center', offset: null },
      y: { kind: 'keyword', keyword: 'center', offset: null },
      z: null,
    };
  }
  return { x: part, y: { kind: 'keyword', keyword: 'center', offset: null }, z: null };
}

function parsePerspectiveOrigin(text: string): OriginValue | null {
  var tokens = colorTokens(text);
  if (tokens.length === 0 || tokens.length === 3 || tokens.length > 4) return null;
  if (tokens.length === 1) return singleOrigin(tokens[0]!);
  if (tokens.length === 2) {
    var first = parseAxisToken(tokens[0]!);
    if (first === null) return null;
    var second = parseAxisToken(tokens[1]!);
    if (second === null) return null;
    var pair = pairOrigins(first, second);
    if (pair === null) return null;
    return { x: pair.x, y: pair.y, z: null };
  }
  var firstEdge = parseAxisToken(tokens[0]!);
  var secondEdge = parseAxisToken(tokens[2]!);
  if (firstEdge === null || secondEdge === null) return null;
  if (firstEdge.kind !== 'keyword' || secondEdge.kind !== 'keyword') return null;
  if (firstEdge.keyword === 'center' || secondEdge.keyword === 'center') return null;
  var firstOffset = canonicalLengthPercentage(tokens[1]!);
  var secondOffset = canonicalLengthPercentage(tokens[3]!);
  if (firstOffset === null || secondOffset === null) return null;
  var edgeH = isHorizontalKeyword(firstEdge.keyword) ? firstEdge : secondEdge;
  var edgeV = isVerticalKeyword(firstEdge.keyword) ? firstEdge : secondEdge;
  var offsetH = edgeH === firstEdge ? firstOffset : secondOffset;
  var offsetV = edgeV === firstEdge ? firstOffset : secondOffset;
  if (!isHorizontalKeyword(edgeH.keyword) || !isVerticalKeyword(edgeV.keyword)) return null;
  return {
    x: { kind: 'keyword', keyword: edgeH.keyword, offset: offsetH },
    y: { kind: 'keyword', keyword: edgeV.keyword, offset: offsetV },
    z: null,
  };
}

function parseTransformOrigin(text: string): OriginValue | null {
  var tokens = colorTokens(text);
  if (tokens.length === 0 || tokens.length > 3) return null;
  if (tokens.length === 1) return singleOrigin(tokens[0]!);
  if (tokens.length === 2) {
    var first = parseAxisToken(tokens[0]!);
    if (first === null) return null;
    var second = parseAxisToken(tokens[1]!);
    if (second === null) return null;
    var pair = pairOrigins(first, second);
    if (pair === null) return null;
    return { x: pair.x, y: pair.y, z: null };
  }
  var first3 = parseAxisToken(tokens[0]!);
  if (first3 === null) return null;
  var second3 = parseAxisToken(tokens[1]!);
  if (second3 === null) return null;
  var pair3 = pairOrigins(first3, second3);
  if (pair3 === null) return null;
  var zToken = tokens[2]!;
  var zCanonical: string | null = null;
  if (MATH_FUNCTION.test(zToken)) {
    var zClosed = closeParens(zToken);
    if (zClosed !== null && balanced(zClosed)) {
      var zKind = mathValueKind(zClosed) || mathType(zClosed);
      if (zKind === 'length') {
        var zMath = canonicalMathValue(zClosed);
        zCanonical = zMath === null ? zClosed : zMath;
      }
    }
  } else {
    var zMatch = numericToken(zToken);
    if (zMatch !== null) {
      var zNumber = Number(zMatch[1]);
      var zUnit = zMatch[2]!.toLowerCase();
      if (isFinite(zNumber) && zUnit !== '%' && (zUnit === '' ? zNumber === 0 : isLengthUnit(zUnit))) {
        zCanonical = zUnit === '' ? '0px' : fmtNum(zNumber) + zUnit;
      }
    }
  }
  if (zCanonical === null) return null;
  return { x: pair3.x, y: pair3.y, z: zCanonical };
}

export function preparePerspectiveOrigin(text: string): string | null {
  var wide = isWide(text);
  if (wide !== null) return wide;
  var parsed = parsePerspectiveOrigin(text);
  if (parsed === null) return null;
  return axisString(parsed.x) + ' ' + axisString(parsed.y);
}

export function prepareTransformOrigin(text: string): string | null {
  var wide = isWide(text);
  if (wide !== null) return wide;
  var parsed = parseTransformOrigin(text);
  if (parsed === null) return null;
  var out = axisString(parsed.x) + ' ' + axisString(parsed.y);
  if (parsed.z !== null) out += ' ' + parsed.z;
  return out;
}

function resolveLengthPercentage(
  token: string,
  basis: number,
  ctx: StyleCtx,
  element: Element | null,
): number | null {
  var text = token.trim();
  var match = numericToken(text);
  if (match !== null) {
    var number = Number(match[1]);
    if (!isFinite(number)) return null;
    var unit = match[2]!.toLowerCase();
    if (unit === '') return number === 0 ? 0 : null;
    if (unit === '%') return (number * basis) / 100;
    var factor = lengthFactor(unit, ctx);
    return factor === null ? null : number * factor;
  }
  if (!MATH_FUNCTION.test(text)) return null;
  var closed = closeParens(text);
  if (closed === null || !balanced(closed)) return null;
  var inner = closed;
  if (inner.toLowerCase().slice(0, 5) === 'calc(' && inner.charAt(inner.length - 1) === ')') {
    inner = inner.slice(5, -1);
  }
  var calc = calcExpression(inner, true, ctx);
  if (calc !== null && calc.length) {
    return calc.px! + (calc.pct! * basis) / 100;
  }
  var evaluated = evaluateLengthText(closed, ctx, element);
  return evaluated;
}

function resolveAxis(
  value: AxisValue,
  basis: number,
  ctx: StyleCtx,
  element: Element | null,
): number | null {
  if (value.kind === 'length') {
    return resolveLengthPercentage(value.text, basis, ctx, element);
  }
  var kw = value.keyword;
  if (value.offset !== null) {
    var offset = resolveLengthPercentage(value.offset, basis, ctx, element);
    if (offset === null) return null;
    if (kw === 'right' || kw === 'bottom') return basis - offset;
    return offset;
  }
  if (kw === 'left' || kw === 'top') return 0;
  if (kw === 'right' || kw === 'bottom') return basis;
  if (kw === 'center') return basis / 2;
  return null;
}

function formatComputedOrigin(
  parsed: OriginValue,
  ctx: StyleCtx,
  element: Element | null,
  width: number,
  height: number,
): string | null {
  var x = resolveAxis(parsed.x, width, ctx, element);
  var y = resolveAxis(parsed.y, height, ctx, element);
  if (x === null || y === null) return null;
  var out = fmtNum(x) + 'px ' + fmtNum(y) + 'px';
  if (parsed.z !== null) {
    var z = resolveLengthPercentage(parsed.z, 0, ctx, element);
    if (z === null) return null;
    if (z !== 0) out += ' ' + fmtNum(z) + 'px';
  }
  return out;
}

function elementBoxSize(element: Element | null, axis: 'width' | 'height'): number {
  return specifiedBoxSizeForElement(element, axis);
}

export function computeOrigin(
  raw: string,
  ctx: StyleCtx,
  element: Element | null,
  transformOrigin: boolean,
): string | null {
  var text = String(raw).trim();
  var lower = text.toLowerCase();
  if (WIDE_KEYWORDS[lower] === true) return null;
  var parsed = transformOrigin ? parseTransformOrigin(text) : parsePerspectiveOrigin(text);
  if (parsed === null) return null;
  var width = elementBoxSize(element, 'width');
  var height = elementBoxSize(element, 'height');
  return formatComputedOrigin(parsed, ctx, element, width, height);
}

// ---------------------------------------------------------------------------
// rotate

type AngleValue = { text: string; number: number; unit: string };

function parseAngleToken(token: string): AngleValue | null {
  var text = token.trim();
  var match = /^([+-]?(?:\d+(?:\.\d+)?|\.\d+)(?:e[+-]?\d+)?)(deg|rad|grad|turn)?$/i.exec(text);
  if (match !== null) {
    var number = Number(match[1]);
    if (!isFinite(number)) return null;
    var unit = (match[2] || '').toLowerCase();
    if (unit === '') {
      if (number !== 0) return null;
      return { text: '0deg', number: 0, unit: 'deg' };
    }
    return { text: fmtNum(number) + unit, number: number, unit: unit };
  }
  if (MATH_FUNCTION.test(text)) {
    var closed = closeParens(text);
    if (closed === null || !balanced(closed)) return null;
    var kind = mathValueKind(closed) || mathType(closed);
    if (kind !== 'angle') return null;
    var canonical = canonicalMathValue(closed);
    if (canonical === null) return null;
    return { text: canonical, number: 0, unit: '' };
  }
  return null;
}

function negateAngle(angle: AngleValue): AngleValue {
  if (angle.unit === '') {
    if (/^calc\(-/.test(angle.text)) return { ...angle, text: 'calc(' + angle.text.slice(6) };
    if (/^calc\(/.test(angle.text)) return { ...angle, text: 'calc(-' + angle.text.slice(5) };
    return angle;
  }
  return { ...angle, text: fmtNum(-angle.number) + angle.unit, number: -angle.number };
}

export function prepareRotate(text: string): string | null {
  var wide = isWide(text);
  if (wide !== null) return wide;
  if (text.toLowerCase() === 'none') return 'none';
  var tokens = colorTokens(text);
  if (tokens.length === 1) {
    var only = parseAngleToken(tokens[0]!);
    if (only === null) return null;
    return only.text;
  }
  if (tokens.length === 2) {
    var firstLower = tokens[0]!.toLowerCase();
    var secondLower = tokens[1]!.toLowerCase();
    var axisKeyword: string | null = null;
    var angleToken: string | null = null;
    if (firstLower === 'x' || firstLower === 'y' || firstLower === 'z') {
      axisKeyword = firstLower;
      angleToken = tokens[1]!;
    } else if (secondLower === 'x' || secondLower === 'y' || secondLower === 'z') {
      axisKeyword = secondLower;
      angleToken = tokens[0]!;
    }
    if (axisKeyword === null || angleToken === null) return null;
    var angleOnly = parseAngleToken(angleToken);
    if (angleOnly === null) return null;
    if (axisKeyword === 'z') return angleOnly.text;
    return axisKeyword + ' ' + angleOnly.text;
  }
  if (tokens.length !== 4) return null;
  var angleIndex = -1;
  var angle: AngleValue | null = null;
  var numbers: number[] = [];
  for (var i = 0; i < tokens.length; i++) {
    var tok = tokens[i]!;
    var angleTry = parseAngleToken(tok);
    var numMatch = /^[+-]?(?:\d+(?:\.\d+)?|\.\d+)(?:e[+-]?\d+)?$/i.exec(tok);
    if (numMatch !== null) {
      if (angleIndex === -1 && angle !== null) return null;
      numbers.push(Number(tok));
    } else if (angleTry !== null && angleIndex === -1) {
      angleIndex = i;
      angle = angleTry;
    } else {
      return null;
    }
  }
  if (angle === null || numbers.length !== 3) return null;
  if (numbers.some(function (value: number) {
    return !isFinite(value);
  })) {
    return null;
  }
  var ax = numbers[0]!;
  var ay = numbers[1]!;
  var az = numbers[2]!;
  if (ax === 0 && ay === 0 && az === 0) {
    return '0 0 0 ' + angle.text;
  }
  if (ay === 0 && az === 0 && ax !== 0) {
    var xAngle = ax < 0 ? negateAngle(angle) : angle;
    return 'x ' + xAngle.text;
  }
  if (ax === 0 && az === 0 && ay !== 0) {
    var yAngle = ay < 0 ? negateAngle(angle) : angle;
    return 'y ' + yAngle.text;
  }
  if (ax === 0 && ay === 0 && az !== 0) {
    var zAngle = az < 0 ? negateAngle(angle) : angle;
    return zAngle.text;
  }
  return fmtNum(ax) + ' ' + fmtNum(ay) + ' ' + fmtNum(az) + ' ' + angle.text;
}

export function computeRotate(
  raw: string,
  ctx: StyleCtx,
  element: Element | null,
): string | null {
  var text = String(raw).trim();
  var lower = text.toLowerCase();
  if (lower === 'none' || WIDE_KEYWORDS[lower] === true) return null;
  var tokens = colorTokens(text);
  var angleDegrees = function (token: string): number | null {
    if (MATH_FUNCTION.test(token)) return evaluateAngleDegrees(token, ctx, element);
    var parsed = parseAngleToken(token);
    if (parsed === null) return null;
    if (parsed.unit === 'deg') return parsed.number;
    if (parsed.unit === 'rad') return (parsed.number * 180) / Math.PI;
    if (parsed.unit === 'grad') return parsed.number * 0.9;
    if (parsed.unit === 'turn') return parsed.number * 360;
    return evaluatedAngleFromText(token, ctx, element);
  };
  var evaluatedAngleFromText = function (token: string, styleCtx: StyleCtx, el: Element | null): number | null {
    return evaluateAngleDegrees(token, styleCtx, el);
  };
  if (tokens.length === 1) {
    var deg = angleDegrees(tokens[0]!);
    if (deg === null) return null;
    return fmtNum(deg) + 'deg';
  }
  if (tokens.length === 2) {
    var firstLower = tokens[0]!.toLowerCase();
    var secondLower = tokens[1]!.toLowerCase();
    var axis: string | null = null;
    var angleTok: string | null = null;
    if (firstLower === 'x' || firstLower === 'y' || firstLower === 'z') {
      axis = firstLower;
      angleTok = tokens[1]!;
    } else if (secondLower === 'x' || secondLower === 'y' || secondLower === 'z') {
      axis = secondLower;
      angleTok = tokens[0]!;
    }
    if (axis === null || angleTok === null) return null;
    var axisDeg = angleDegrees(angleTok);
    if (axisDeg === null) return null;
    if (axis === 'z') return fmtNum(axisDeg) + 'deg';
    return axis + ' ' + fmtNum(axisDeg) + 'deg';
  }
  if (tokens.length === 4) {
    var angleIndex = -1;
    for (var ti = 0; ti < 4; ti++) {
      var tok = tokens[ti]!;
      if (/^[+-]?(?:\d+(?:\.\d+)?|\.\d+)(?:e[+-]?\d+)?$/i.test(tok)) continue;
      if (angleIndex !== -1) return null;
      angleIndex = ti;
    }
    if (angleIndex === -1) return null;
    var vector: string[] = [];
    for (var vi = 0; vi < 4; vi++) {
      if (vi !== angleIndex) vector.push(tokens[vi]!);
    }
    var vectorDeg = angleDegrees(tokens[angleIndex]!);
    if (vectorDeg === null) return null;
    return vector.join(' ') + ' ' + fmtNum(vectorDeg) + 'deg';
  }
  return null;
}

// ---------------------------------------------------------------------------
// scale

type ScaleComponent = { text: string; value: number | null };

function parseScaleToken(token: string): ScaleComponent | null {
  var text = token.trim();
  if (text === '') return null;
  if (MATH_FUNCTION.test(text)) {
    var closed = closeParens(text);
    if (closed === null || !balanced(closed)) return null;
    var kind = mathType(closed);
    if (kind !== 'number' && kind !== 'percentage') return null;
    var simplified = simplifyMathNumberText(closed);
    if (simplified !== null) return { text: simplified, value: null };
    var canonical = canonicalMathValue(closed);
    if (canonical === null) return null;
    return { text: canonical, value: null };
  }
  var match = numericToken(text);
  if (match === null) return null;
  var number = Number(match[1]);
  if (!isFinite(number)) return null;
  var unit = match[2]!.toLowerCase();
  if (unit === '') return { text: fmtNum(number), value: number };
  if (unit === '%') {
    var scaled = number / 100;
    return { text: fmtNum(scaled), value: scaled };
  }
  return null;
}

function scaleIsEqual(a: ScaleComponent, b: ScaleComponent): boolean {
  if (a.value !== null && b.value !== null) return a.value === b.value;
  return a.text === b.text;
}

function scaleIsOne(component: ScaleComponent): boolean {
  return component.value !== null && component.value === 1;
}

function formatScaleComponents(components: ScaleComponent[]): string {
  if (components.length === 0) return '';
  if (components.length === 1) return components[0]!.text;
  var x = components[0]!;
  var y = components[1]!;
  var equal = scaleIsEqual(x, y);
  if (components.length === 2) {
    return equal ? x.text : x.text + ' ' + y.text;
  }
  var z = components[2]!;
  if (equal) {
    if (scaleIsOne(z)) return x.text;
    return x.text + ' ' + y.text + ' ' + z.text;
  }
  if (scaleIsOne(z)) return x.text + ' ' + y.text;
  return x.text + ' ' + y.text + ' ' + z.text;
}

export function prepareScale(text: string): string | null {
  var wide = isWide(text);
  if (wide !== null) return wide;
  var lower = text.toLowerCase();
  if (lower === 'none') return 'none';
  if (/var\(|env\(|attr\(/i.test(lower)) return text;
  var tokens = colorTokens(text);
  if (tokens.length < 1 || tokens.length > 3) return null;
  var components: ScaleComponent[] = [];
  for (var i = 0; i < tokens.length; i++) {
    var component = parseScaleToken(tokens[i]!);
    if (component === null) return null;
    components.push(component);
  }
  return formatScaleComponents(components);
}

function computeScaleToken(token: string, ctx: StyleCtx, element: Element | null): ScaleComponent | null {
  var text = token.trim();
  if (MATH_FUNCTION.test(text)) {
    var closed = closeParens(text);
    if (closed === null || !balanced(closed)) return null;
    var kind = mathType(closed);
    if (kind !== 'number' && kind !== 'percentage') return null;
    var evaluated = evaluateMathNumberText(closed, ctx, element, true);
    if (evaluated === null || !isFinite(evaluated)) return null;
    return { text: fmtNum(evaluated), value: evaluated };
  }
  var match = numericToken(text);
  if (match === null) return null;
  var number = Number(match[1]);
  if (!isFinite(number)) return null;
  var unit = match[2]!.toLowerCase();
  if (unit === '') return { text: fmtNum(number), value: number };
  if (unit === '%') {
    var scaled = number / 100;
    return { text: fmtNum(scaled), value: scaled };
  }
  return null;
}

export function computeScale(
  raw: string,
  ctx: StyleCtx,
  element: Element | null,
): string | null {
  var text = String(raw).trim();
  var lower = text.toLowerCase();
  if (lower === 'none' || WIDE_KEYWORDS[lower] === true) return null;
  var tokens = colorTokens(text);
  if (tokens.length < 1 || tokens.length > 3) return null;
  var components: ScaleComponent[] = [];
  for (var i = 0; i < tokens.length; i++) {
    var component = computeScaleToken(tokens[i]!, ctx, element);
    if (component === null) return null;
    components.push(component);
  }
  return formatScaleComponents(components);
}
