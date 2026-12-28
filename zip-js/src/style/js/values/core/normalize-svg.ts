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

function closeTransformParens(text: string): string | null {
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

function splitTransformArgs(inner: string): string[] | null {
  var parts: string[] = [];
  var current = '';
  var depth = 0;
  var sawComma = false;
  for (var i = 0; i < inner.length; i++) {
    var ch = inner.charAt(i);
    if (ch === '(') {
      depth++;
      current += ch;
      continue;
    }
    if (ch === ')') {
      depth--;
      if (depth < 0) return null;
      current += ch;
      continue;
    }
    if (depth === 0 && ch === ',') {
      sawComma = true;
      if (current.trim() === '') return null;
      parts.push(current.trim());
      current = '';
      continue;
    }
    if (depth === 0 && /\s/.test(ch)) {
      current += ch;
      continue;
    }
    current += ch;
  }
  if (depth !== 0) return null;
  if (sawComma) {
    if (current.trim() === '') return null;
    parts.push(current.trim());
    return parts;
  }
  var spaced = current.trim().split(/\s+/);
  return spaced.filter(function (part: string) {
    return part !== '';
  });
}

function transformLengthArgument(
  token: string,
  allowPercent: boolean,
): { text: string; value: number | null } | null {
  var text = token.trim();
  if (/^(?:calc|min|max|clamp|abs|sign)\(/i.test(text)) {
    var closed = closeTransformParens(text);
    if (closed === null) return null;
    var canonical = canonicalMathValue(closed);
    if (canonical === null) return null;
    return { text: canonical, value: null };
  }
  var match = /^([+-]?(?:\d+(?:\.\d+)?|\.\d+)(?:e[+-]?\d+)?)([a-z%]*)$/i.exec(text);
  if (match === null) return null;
  var number = Number(match[1]);
  if (!isFinite(number)) return null;
  var unit = match[2]!.toLowerCase();
  if (unit === '') {
    if (number !== 0) return null;
    return { text: '0px', value: 0 };
  }
  if (unit === '%') {
    if (!allowPercent) return null;
    return { text: fmtNum(number) + '%', value: null };
  }
  var px = transformLength(text);
  if (px === null) {
    if (!/^[a-z]+$/i.test(unit)) return null;
    return { text: fmtNum(number) + unit, value: null };
  }
  return { text: fmtNum(number) + unit, value: px };
}

function transformScaleArgument(token: string): { text: string; value: number | null } | null {
  var text = token.trim();
  if (/^(?:calc|min|max|clamp|abs|sign)\(/i.test(text)) {
    var closed = closeTransformParens(text);
    if (closed === null) return null;
    var canonical = canonicalMathValue(closed);
    if (canonical === null) return null;
    return { text: canonical, value: null };
  }
  var match = /^([+-]?(?:\d+(?:\.\d+)?|\.\d+)(?:e[+-]?\d+)?)(%?)$/i.exec(text);
  if (match === null) return null;
  var number = Number(match[1]);
  if (!isFinite(number)) return null;
  var value = match[2] === '%' ? number / 100 : number;
  return { text: fmtNum(value), value: value };
}

function transformAngleArgument(token: string, mode: string): { text: string; value: number } | null {
  var text = token.trim();
  if (/^(?:calc|min|max|clamp|abs|sign)\s*\(/i.test(text)) {
    var degrees = evaluateAngleDegrees(text, { fontSize: 16 });
    if (degrees === null) return null;
    return { text: 'calc(' + fmtNum(degrees) + 'deg)', value: degrees };
  }
  var match = /^([+-]?(?:\d+(?:\.\d+)?|\.\d+)(?:e[+-]?\d+)?)(deg|rad|grad|turn)?$/i.exec(text);
  if (match === null) return null;
  var number = Number(match[1]);
  if (!isFinite(number)) return null;
  var unit = (match[2] || '').toLowerCase();
  if (unit === '' && number !== 0 && mode !== 'attribute') return null;
  var degrees = transformAngle(text);
  if (degrees === null) return null;
  return { text: fmtNum(degrees) + 'deg', value: degrees };
}

function parsePerspectiveFunctionArgument(
  token: string,
  webkit: boolean,
): { text: string; value: number | null; none: boolean } | null {
  var text = token.trim();
  if (text.toLowerCase() === 'none') return { text: 'none', value: null, none: true };
  var match = /^([+-]?(?:\d+(?:\.\d+)?|\.\d+)(?:e[+-]?\d+)?)([a-z%]*)$/i.exec(text);
  if (match === null) return null;
  var number = Number(match[1]);
  if (!isFinite(number) || number < 0) return null;
  var unit = match[2]!.toLowerCase();
  if (unit === '') {
    if (!webkit) return null;
    return { text: fmtNum(number) + 'px', value: number, none: false };
  }
  if (unit === '%') return null;
  var px = transformLength(text);
  return { text: fmtNum(number) + unit, value: px, none: false };
}

function matrix4Identity(): number[] {
  return [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
}

function matrix4From2d(matrix: number[]): number[] {
  return [
    matrix[0]!,
    matrix[1]!,
    0,
    0,
    matrix[2]!,
    matrix[3]!,
    0,
    0,
    0,
    0,
    1,
    0,
    matrix[4]!,
    matrix[5]!,
    0,
    1,
  ];
}

function matrix4Multiply(first: number[], second: number[]): number[] {
  var out: number[] = [];
  for (var col = 0; col < 4; col++) {
    for (var row = 0; row < 4; row++) {
      var sum = 0;
      for (var k = 0; k < 4; k++) {
        sum += first[k * 4 + row]! * second[col * 4 + k]!;
      }
      out[col * 4 + row] = sum;
    }
  }
  return out;
}

function formatComputedMatrix4(matrix: number[]): string {
  var is2d =
    matrix[2] === 0 &&
    matrix[3] === 0 &&
    matrix[6] === 0 &&
    matrix[7] === 0 &&
    matrix[8] === 0 &&
    matrix[9] === 0 &&
    matrix[10] === 1 &&
    matrix[11] === 0 &&
    matrix[14] === 0 &&
    matrix[15] === 1;
  if (is2d) {
    return (
      'matrix(' +
      fmtNum(matrix[0]!) +
      ', ' +
      fmtNum(matrix[1]!) +
      ', ' +
      fmtNum(matrix[4]!) +
      ', ' +
      fmtNum(matrix[5]!) +
      ', ' +
      fmtNum(matrix[12]!) +
      ', ' +
      fmtNum(matrix[13]!) +
      ')'
    );
  }
  return 'matrix3d(' + matrix.map(fmtNum).join(', ') + ')';
}

export function parseTransformList(text: unknown, mode: string, webkit: boolean = false): string | null {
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
  var matrix: number[] = [1, 0, 0, 1, 0, 0];
  var matrix4: number[] | null = null;
  var parts: string[] = [];
  var found = false;
  var cursor = 0;
  while (cursor < source.length) {
    while (cursor < source.length && /\s/.test(source.charAt(cursor))) cursor++;
    if (cursor >= source.length) break;
    var nameStart = cursor;
    while (cursor < source.length && /[A-Za-z]/.test(source.charAt(cursor))) cursor++;
    if (cursor === nameStart) return null;
    while (cursor < source.length && /[A-Za-z0-9]/.test(source.charAt(cursor))) cursor++;
    var rawName = source.slice(nameStart, cursor);
    var name = rawName.toLowerCase();
    while (cursor < source.length && /\s/.test(source.charAt(cursor))) cursor++;
    if (source.charAt(cursor) !== '(') return null;
    cursor++;
    var argStart = cursor;
    var depth = 1;
    while (cursor < source.length && depth > 0) {
      var ch = source.charAt(cursor);
      if (ch === '(') depth++;
      else if (ch === ')') depth--;
      cursor++;
    }
    if (depth !== 0) return null;
    var inner = source.slice(argStart, cursor - 1);
    var args = splitTransformArgs(inner);
    if (args === null || args.length === 0) return null;
    var next: number[] | null = null;
    var next4: number[] | null = null;
    var canonicalCall: string | null = null;
    if (name === 'matrix' && args.length === 6) {
      var values: number[] = [];
      for (var mv = 0; mv < args.length; mv++) {
        if (!/^[+-]?(?:\d+(?:\.\d+)?|\.\d+)(?:e[+-]?\d+)?$/i.test(args[mv]!)) {
          values = [];
          break;
        }
        values.push(Number(args[mv]!));
      }
      if (values.length === 6 && values.every(isFinite)) {
        next = values;
        canonicalCall = 'matrix(' + values.map(fmtNum).join(', ') + ')';
      }
    } else if (
      (name === 'translate' && (args.length === 1 || args.length === 2)) ||
      (name === 'translatez' && (args.length === 1 || args.length === 2)) ||
      (name === 'translatex' && args.length === 1) ||
      (name === 'translatey' && args.length === 1)
    ) {
      var txArg = transformLengthArgument(args[0]!, name !== 'translatez');
      var tyArg = args.length === 2 ? transformLengthArgument(args[1]!, true) : { text: '0px', value: 0 };
      if (txArg !== null && tyArg !== null) {
        var tx = txArg.value === null ? 0 : txArg.value;
        var ty = tyArg.value === null ? 0 : tyArg.value;
        if (name === 'translate') next = [1, 0, 0, 1, tx, ty];
        else if (name === 'translatex') next = [1, 0, 0, 1, tx, 0];
        else if (name === 'translatey') next = [1, 0, 0, 1, 0, ty];
        else next = [1, 0, 0, 1, 0, 0];
        var canonicalName =
          name === 'translatex' ? 'translateX' : name === 'translatey' ? 'translateY' : name === 'translatez' ? 'translateZ' : 'translate';
        canonicalCall =
          args.length === 2
            ? canonicalName + '(' + txArg.text + ', ' + tyArg.text + ')'
            : canonicalName + '(' + txArg.text + ')';
      }
    } else if (name === 'translate3d' && args.length === 3) {
      var t3x = transformLengthArgument(args[0]!, true);
      var t3y = transformLengthArgument(args[1]!, true);
      var t3z = transformLengthArgument(args[2]!, false);
      if (t3x !== null && t3y !== null && t3z !== null) {
        next = [1, 0, 0, 1, t3x.value === null ? 0 : t3x.value, t3y.value === null ? 0 : t3y.value];
        next4 = matrix4From2d(next);
        next4[14] = t3z.value === null ? 0 : t3z.value;
        next = null;
        canonicalCall = 'translate3d(' + t3x.text + ', ' + t3y.text + ', ' + t3z.text + ')';
      }
    } else if (
      (name === 'scale' && (args.length === 1 || args.length === 2)) ||
      (name === 'scalex' && args.length === 1) ||
      (name === 'scaley' && args.length === 1) ||
      (name === 'scalez' && args.length === 1)
    ) {
      var sxArg = transformScaleArgument(args[0]!);
      var syArg =
        args.length === 2 ? transformScaleArgument(args[1]!) : sxArg;
      if (sxArg !== null && syArg !== null) {
        var sx = sxArg.value === null ? 1 : sxArg.value;
        var sy = syArg.value === null ? sx : syArg.value;
        if (name === 'scale') next = [sx, 0, 0, sy, 0, 0];
        else if (name === 'scalex') next = [sx, 0, 0, 1, 0, 0];
        else if (name === 'scaley') next = [1, 0, 0, sy, 0, 0];
        else next = [1, 0, 0, 1, 0, 0];
        if (name === 'scalez') {
          next4 = matrix4From2d(next);
          next4[10] = sx;
          next = null;
        }
        canonicalCall =
          args.length === 2
            ? 'scale(' + sxArg.text + ', ' + syArg.text + ')'
            : name + '(' + sxArg.text + ')';
      }
    } else if (name === 'scale3d' && args.length === 3) {
      var s3x = transformScaleArgument(args[0]!);
      var s3y = transformScaleArgument(args[1]!);
      var s3z = transformScaleArgument(args[2]!);
      if (s3x !== null && s3y !== null && s3z !== null) {
        next4 = matrix4Identity();
        next4[0] = s3x.value === null ? 1 : s3x.value;
        next4[5] = s3y.value === null ? 1 : s3y.value;
        next4[10] = s3z.value === null ? 1 : s3z.value;
        canonicalCall = 'scale3d(' + s3x.text + ', ' + s3y.text + ', ' + s3z.text + ')';
      }
    } else if (
      name === 'rotate' &&
      (args.length === 1 || (mode === 'attribute' && args.length === 3))
    ) {
      var angle = transformAngleArgument(args[0]!, mode);
      if (angle !== null) {
        var radians = (angle.value * Math.PI) / 180;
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
        canonicalCall = 'rotate(' + angle.text + ')';
      }
    } else if (
      (name === 'skew' && (args.length === 1 || args.length === 2)) ||
      (name === 'skewx' && args.length === 1) ||
      (name === 'skewy' && args.length === 1)
    ) {
      var axArg = transformAngleArgument(args[0]!, mode);
      var ayArg = args.length === 2 ? transformAngleArgument(args[1]!, mode) : null;
      if (axArg !== null && (args.length === 1 || ayArg !== null)) {
        if (name === 'skew') {
          var skewRadians = (axArg.value * Math.PI) / 180;
          next = [1, 0, Math.tan(skewRadians), 1, 0, 0];
          canonicalCall =
            args.length === 2
              ? 'skew(' + axArg.text + ', ' + ayArg!.text + ')'
              : 'skew(' + axArg.text + ')';
        } else if (name === 'skewx') {
          next = [1, 0, Math.tan((axArg.value * Math.PI) / 180), 1, 0, 0];
          canonicalCall = 'skewx(' + axArg.text + ')';
        } else {
          next = [1, Math.tan((axArg.value * Math.PI) / 180), 0, 1, 0, 0];
          canonicalCall = 'skewy(' + axArg.text + ')';
        }
      }
    } else if (name === 'perspective' && args.length === 1) {
      var perspectiveArg = parsePerspectiveFunctionArgument(args[0]!, webkit);
      if (perspectiveArg !== null) {
        canonicalCall = 'perspective(' + perspectiveArg.text + ')';
        if (perspectiveArg.none) {
          next = [1, 0, 0, 1, 0, 0];
        } else {
          next4 = matrix4Identity();
          if (perspectiveArg.value !== null && perspectiveArg.value !== 0) {
            next4[11] = -1 / perspectiveArg.value;
          }
        }
      }
    } else if (name === 'matrix3d' && args.length === 16) {
      var m4: number[] = [];
      for (var m4i = 0; m4i < args.length; m4i++) {
        if (!/^[+-]?(?:\d+(?:\.\d+)?|\.\d+)(?:e[+-]?\d+)?$/i.test(args[m4i]!)) {
          m4 = [];
          break;
        }
        m4.push(Number(args[m4i]!));
      }
      if (m4.length === 16 && m4.every(isFinite)) {
        next4 = m4;
        canonicalCall = 'matrix3d(' + m4.map(fmtNum).join(', ') + ')';
      }
    }
    if (canonicalCall === null || (next === null && next4 === null)) return null;
    if (mode === 'computed') {
      if (next4 !== null) {
        if (matrix4 === null) matrix4 = matrix4From2d(matrix);
        matrix4 = matrix4Multiply(matrix4, next4);
      } else if (next !== null) {
        if (matrix4 !== null) matrix4 = matrix4Multiply(matrix4, matrix4From2d(next));
        else matrix = multiplyTransform(matrix, next);
      }
    } else if (mode === 'attribute') {
      parts.push(source.slice(nameStart, cursor));
    } else {
      parts.push(canonicalCall);
    }
    found = true;
    while (cursor < source.length && /\s/.test(source.charAt(cursor))) cursor++;
    if (cursor < source.length && !/[A-Za-z]/.test(source.charAt(cursor))) return null;
  }
  if (!found) return null;
  if (mode === 'attribute') return source;
  if (mode !== 'computed') return parts.join(' ');
  if (matrix4 !== null) return formatComputedMatrix4(matrix4);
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
  if (name === 'baseline-shift' && mode !== 'attribute')
    return prepareBaselineShiftValue(String(raw));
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
