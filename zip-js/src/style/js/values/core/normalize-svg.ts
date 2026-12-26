import { host as zipHost } from 'zip:host';
import { LENGTH_FACTORS, SVG_DEFS } from './state';
import type { SvgDef } from './state';
import { fmtNum, normalizeLength } from './normalize-length';
import { prepareBaselineShiftValue } from './inline-values';
import { evaluateAngleDegrees, evaluateMathNumberText, formatMathNumber } from './zoom-value';
import { canonicalMathValue } from './math-canonical';
import { textCombineUprightValue, textOrientationValue, writingModeValue } from './writing-modes';
import {
  normalizeAlpha,
  normalizeColor,
  normalizeDasharray,
  normalizeEnum,
  normalizeNumber,
  normalizePaint,
  normalizePaintOrder,
} from './normalize-color';

export function transformAngle(text: string): number | null {
  var match = /^([+-]?(?:\d+(?:\.\d+)?|\.\d+)(?:[eE][+-]?\d+)?)(deg|rad|grad|turn)?$/i.exec(text);
  if (match === null) return null;
  var value = Number(match[1]);
  var unit = (match[2] || 'deg').toLowerCase();
  if (!isFinite(value)) return null;
  if (unit === 'rad') return (value * 180) / Math.PI;
  if (unit === 'grad') return value * 0.9;
  if (unit === 'turn') return value * 360;
  return value;
}

export function transformLength(text: string): number | null {
  if (text === '0') return 0;
  var match = /^([+-]?(?:\d+(?:\.\d+)?|\.\d+)(?:[eE][+-]?\d+)?)(px|in|cm|mm|q|pt|pc)?$/i.exec(text);
  if (match === null) return null;
  var value = Number(match[1]);
  if (!isFinite(value)) return null;
  var unit = (match[2] || '').toLowerCase();
  if (unit === '' || unit === 'px') return value;
  var factor = LENGTH_FACTORS[unit];
  return factor === undefined ? null : value * factor;
}

export function multiplyTransform(first: number[], second: number[]): number[] {
  return [
    first[0]! * second[0]! + first[2]! * second[1]!,
    first[1]! * second[0]! + first[3]! * second[1]!,
    first[0]! * second[2]! + first[2]! * second[3]!,
    first[1]! * second[2]! + first[3]! * second[3]!,
    first[0]! * second[4]! + first[2]! * second[5]! + first[4]!,
    first[1]! * second[4]! + first[3]! * second[5]! + first[5]!,
  ];
}

export function parseTransformList(text: unknown, mode: string): string | null {
  var source = String(text).trim();
  if (source === '' || source.toLowerCase() === 'none') {
    return mode === 'computed' ? 'none' : 'none';
  }
  var scaleMath = /^scale\(\s*([\s\S]*?)\s*\)$/i.exec(source);
  if (
    scaleMath !== null &&
    /(?:^|[(\s,])(?:calc|min|max|clamp|progress|abs|sign|round|mod|rem|exp|log|pow|sqrt|hypot|sin|cos|tan|asin|acos|atan|atan2)\(/i.test(
      scaleMath[1]!,
    )
  ) {
    if (mode !== 'computed') {
      var scaleCanonical = canonicalMathValue(scaleMath[1]!);
      if (scaleCanonical !== null) return 'scale(' + scaleCanonical + ')';
    }
    var scaleValue = evaluateMathNumberText(scaleMath[1]!, { fontSize: 16 });
    if (scaleValue !== null) {
      if (mode === 'computed') {
        var scaleMatrix = fmtNum(isNaN(scaleValue) ? 0 : scaleValue);
        return 'matrix(' + scaleMatrix + ', 0, 0, ' + scaleMatrix + ', 0, 0)';
      }
      return 'scale(calc(' + formatMathNumber(scaleValue) + '))';
    }
  }
  var rotate3dMath = /^rotate3d\(\s*([\s\S]*?)\s*\)$/i.exec(source);
  if (rotate3dMath !== null) {
    var r3Parts: string[] = [];
    var r3Depth = 0;
    var r3Current = '';
    for (var r3Index = 0; r3Index < rotate3dMath[1]!.length; r3Index++) {
      var r3Char = rotate3dMath[1]!.charAt(r3Index);
      if (r3Char === '(') r3Depth++;
      else if (r3Char === ')' && r3Depth > 0) r3Depth--;
      if (r3Char === ',' && r3Depth === 0) {
        r3Parts.push(r3Current.trim());
        r3Current = '';
        continue;
      }
      r3Current += r3Char;
    }
    if (r3Current.trim() !== '') r3Parts.push(r3Current.trim());
    if (r3Parts.length === 4) {
      var r3Number = function (part: string): number | null {
        if (part.indexOf('(') !== -1) return evaluateMathNumberText(part, { fontSize: 16 });
        var plain = Number(part);
        return isFinite(plain) ? plain : null;
      };
      var r3AngleOf = function (part: string): number | null {
        if (part.indexOf('(') !== -1) return evaluateAngleDegrees(part, { fontSize: 16 });
        return transformAngle(part);
      };
      var r3X = r3Number(r3Parts[0]!);
      var r3Y = r3Number(r3Parts[1]!);
      var r3Z = r3Number(r3Parts[2]!);
      var r3Angle = r3AngleOf(r3Parts[3]!);
      if (r3X !== null && r3Y !== null && r3Z !== null && r3Angle !== null) {
        var r3Len = Math.sqrt(r3X * r3X + r3Y * r3Y + r3Z * r3Z);
        if (r3Len === 0 || !isFinite(r3Len)) return null;
        return (
          'rotate3d(' +
          fmtNum(r3X / r3Len) +
          ', ' +
          fmtNum(r3Y / r3Len) +
          ', ' +
          fmtNum(r3Z / r3Len) +
          ', ' +
          fmtNum(r3Angle) +
          'deg)'
        );
      }
      return null;
    }
  }
  var rotateMath = /^rotate\(\s*([\s\S]*?)\s*\)$/i.exec(source);
  if (
    rotateMath !== null &&
    /(?:^|[(\s,])(?:calc|min|max|clamp|abs|sign|round|mod|rem|sin|cos|tan|asin|acos|atan|atan2)\(/i.test(
      rotateMath[1]!,
    )
  ) {
    var rotateDegrees = evaluateAngleDegrees(rotateMath[1]!, { fontSize: 16 });
    if (rotateDegrees !== null) {
      if (mode === 'computed') {
        var computedDegrees = isNaN(rotateDegrees) || !isFinite(rotateDegrees) ? 0 : rotateDegrees;
        var rotateRadians = (computedDegrees * Math.PI) / 180;
        var rotateCos = fmtNum(Math.cos(rotateRadians));
        var rotateSin = fmtNum(Math.sin(rotateRadians));
        var rotateNegSin = fmtNum(-Math.sin(rotateRadians));
        return (
          'matrix(' +
          rotateCos +
          ', ' +
          rotateSin +
          ', ' +
          rotateNegSin +
          ', ' +
          rotateCos +
          ', 0, 0)'
        );
      }
      if (isNaN(rotateDegrees)) return 'rotate(calc(NaN * 1deg))';
      if (!isFinite(rotateDegrees)) {
        return rotateDegrees > 0
          ? 'rotate(calc(infinity * 1deg))'
          : 'rotate(calc(-infinity * 1deg))';
      }
      return 'rotate(calc(' + fmtNum(rotateDegrees) + 'deg))';
    }
  }
  var pattern = /([A-Za-z]+)\s*\(([^)]*)\)/g;
  var matrix: number[] = [1, 0, 0, 1, 0, 0];
  var found = false;
  var rest = source;
  var match;
  while ((match = pattern.exec(source)) !== null) {
    rest = rest.replace(match[0], '').trim();
    var name = match[1]!.toLowerCase();
    var args = match[2]!
      .trim()
      .split(/[\s,]+/)
      .filter(function (item: string) {
        return item !== '';
      });
    var next = null;
    if (name === 'matrix' && args.length === 6) {
      var values = args.map(Number);
      if (values.every(isFinite)) next = values;
    } else if (name === 'translate' && (args.length === 1 || args.length === 2)) {
      var tx = transformLength(args[0]!);
      var ty = args.length === 2 ? transformLength(args[1]!) : 0;
      if (tx !== null && ty !== null) next = [1, 0, 0, 1, tx, ty];
    } else if (name === 'translatex' && args.length === 1) {
      var txOnly = transformLength(args[0]!);
      if (txOnly !== null) next = [1, 0, 0, 1, txOnly, 0];
    } else if (name === 'translatey' && args.length === 1) {
      var tyOnly = transformLength(args[0]!);
      if (tyOnly !== null) next = [1, 0, 0, 1, 0, tyOnly];
    } else if (name === 'scale' && (args.length === 1 || args.length === 2)) {
      var sx = Number(args[0]!);
      var sy = args.length === 2 ? Number(args[1]!) : sx;
      if (isFinite(sx) && isFinite(sy)) next = [sx, 0, 0, sy, 0, 0];
    } else if (name === 'scalex' && args.length === 1) {
      var sxOnly = Number(args[0]!);
      if (isFinite(sxOnly)) next = [sxOnly, 0, 0, 1, 0, 0];
    } else if (name === 'scaley' && args.length === 1) {
      var syOnly = Number(args[0]!);
      if (isFinite(syOnly)) next = [1, 0, 0, syOnly, 0, 0];
    } else if (name === 'rotate' && (args.length === 1 || args.length === 3)) {
      var angle = transformAngle(args[0]!);
      if (angle !== null) {
        var radians = (angle * Math.PI) / 180;
        var cos = Math.cos(radians),
          sin = Math.sin(radians);
        next = [cos, sin, -sin, cos, 0, 0];
        if (args.length === 3) {
          var cx = transformLength(args[1]!);
          var cy = transformLength(args[2]!);
          if (cx === null || cy === null) next = null;
          else {
            next = multiplyTransform(
              [1, 0, 0, 1, cx, cy],
              multiplyTransform(next, [1, 0, 0, 1, -cx, -cy]),
            );
          }
        }
      }
    } else if (name === 'skewx' && args.length === 1) {
      var ax = transformAngle(args[0]!);
      if (ax !== null) next = [1, 0, Math.tan((ax * Math.PI) / 180), 1, 0, 0];
    } else if (name === 'skewy' && args.length === 1) {
      var ay = transformAngle(args[0]!);
      if (ay !== null) next = [1, Math.tan((ay * Math.PI) / 180), 0, 1, 0, 0];
    }
    if (next === null) return null;
    matrix = multiplyTransform(matrix, next);
    found = true;
  }
  if (!found || rest !== '') return null;
  if (mode !== 'computed') return source;
  return (
    'matrix(' +
    fmtNum(matrix[0]!) +
    ', ' +
    fmtNum(matrix[1]!) +
    ', ' +
    fmtNum(matrix[2]!) +
    ', ' +
    fmtNum(matrix[3]!) +
    ', ' +
    fmtNum(matrix[4]!) +
    ', ' +
    fmtNum(matrix[5]!) +
    ')'
  );
}

export function normalizeSvgSpecified(name: string, raw: unknown, mode: string): string | null {
  var def = SVG_DEFS[name];
  if (def === undefined) return String(raw).trim();
  if (name === 'baseline-shift' && mode !== 'attribute') return prepareBaselineShiftValue(String(raw));
  if (name === 'writing-mode') return writingModeValue(raw);
  if (name === 'text-orientation') return textOrientationValue(raw);
  if (name === 'text-combine-upright') return textCombineUprightValue(raw);
  var ctx = { fontSize: 16 };
  if (def.kind === 'raw') return String(raw).trim();
  if (def.kind === 'length') return normalizeLength(def, raw, mode, ctx);
  if (def.kind === 'alpha') {
    var alphaText = String(raw).trim();
    if (/^calc\(/i.test(alphaText) && alphaText.charAt(alphaText.length - 1) === ')') {
      return alphaText;
    }
    return normalizeAlpha(raw, mode);
  }
  if (def.kind === 'number') return normalizeNumber(def, raw, mode);
  if (name === 'text-decoration-line') {
    var tdParts = String(raw).trim().toLowerCase().split(/\s+/);
    if (tdParts.length === 1) {
      var tdSingle = tdParts[0];
      if (tdSingle === 'none' || tdSingle === 'spelling-error' || tdSingle === 'grammar-error')
        return tdSingle;
    }
    var tdAllowed: Record<string, boolean> = {
      underline: true,
      overline: true,
      'line-through': true,
      blink: true,
    };
    var tdSeen: Record<string, boolean> = Object.create(null);
    for (var tdi = 0; tdi < tdParts.length; tdi++) {
      var tdWord = tdParts[tdi]!;
      if (tdAllowed[tdWord] !== true || tdSeen[tdWord] === true) return null;
      tdSeen[tdWord] = true;
    }
    return tdParts.join(' ');
  }
  if (def.kind === 'enum') return normalizeEnum(def, raw);
  if (def.kind === 'paint') return normalizePaint(raw, null);
  if (def.kind === 'spacing') {
    var spacingParts = String(raw).trim().split(/\s+/);
    if (spacingParts.length < 1 || spacingParts.length > 2) return null;
    var spacingDef: SvgDef = {
      kind: 'length',
      unitless: 'number',
      nonneg: true,
      initial: 'none',
    };
    var spacingOut: string[] = [];
    for (var si = 0; si < spacingParts.length; si++) {
      var spacingItem = normalizeLength(spacingDef, spacingParts[si]!, mode, ctx);
      if (spacingItem === null) return null;
      spacingOut.push(spacingItem);
    }
    return spacingOut.join(' ');
  }
  if (def.kind === 'marker') return normalizePaint(raw, { single: true } as SvgDef);
  if (def.kind === 'dasharray') return normalizeDasharray(raw, mode, ctx);
  if (def.kind === 'paintOrder') return normalizePaintOrder(raw);
  if (def.kind === 'color') return normalizeColor(raw);
  if (def.kind === 'transform') return parseTransformList(raw, mode);
  if (def.kind === 'd') {
    var text = String(raw).trim();
    if (text.toLowerCase() === 'none') return 'none';
    if (mode === 'attribute') return text;
    var pathMatch = /^path\(\s*(['"])([\s\S]*)\1\s*\)$/i.exec(text);
    if (pathMatch === null) return null;
    var pathBody = pathMatch[2]!;
    if (typeof zipHost.__zipSvgPathSpecifiedString === 'function') {
      var canonical = zipHost.__zipSvgPathSpecifiedString(pathBody) as string | null | undefined;
      if (canonical === null || canonical === undefined) return null;
      pathBody = canonical;
    }
    return 'path("' + pathBody.replace(/\\/g, '\\\\').replace(/"/g, '\\"') + '")';
  }
  return null;
}
