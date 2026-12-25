import type { SmilElement } from './types';
import { H } from './state';
import { addPathData, interpolatePathData } from './path-interpolate';
import {
  fontSizeOf,
  formatAngle,
  lengthBasisFor,
  parseAngleValue,
  parseLengthValue,
  parseNumberList,
  resolveColor,
  serializeNumbers,
} from './values';
import { parsePathSegments } from './path';

// ----- Animation values -------------------------------------------------

export function splitValues(animation: SmilElement) {
  var values = animation.getAttribute('values');
  if (values === null || values === undefined) return null;
  var parts = String(values).split(';');
  if (parts.length > 1 && parts[parts.length - 1]!.trim() === '') parts.pop();
  return parts;
}

export function interpolationList(
  animation: SmilElement,
  attr: string,
  element: SmilElement,
  base: string,
): string[] | null {
  var values = splitValues(animation);
  var from = animation.getAttribute('from');
  var to = animation.getAttribute('to');
  var by = animation.getAttribute('by');
  if (values !== null) return values;
  if (from !== null && to !== null) return [from, to];
  if (from !== null && by !== null) {
    var sum = byValue(from, by, attr, element);
    return sum === null ? null : [from, sum];
  }
  if (by !== null) {
    var computed = byValue(base, by, attr, element);
    return computed === null ? null : [base, computed];
  }
  if (to !== null) return [base, to];
  return null;
}

export function isLengthListContext(attr: string, element: SmilElement) {
  return (
    (attr === 'x' || attr === 'y' || attr === 'dx' || attr === 'dy') &&
    element &&
    (element.localName === 'text' ||
      element.localName === 'tspan' ||
      element.localName === 'textPath')
  );
}
export function parseLengthListInfo(
  text: unknown,
  attr: string,
  element: SmilElement,
): { value: number; unit: string; px: number }[] | null {
  var source = String(text).trim();
  if (source === '') return null;
  var tokens = source.split(/\s+/);
  var out: { value: number; unit: string; px: number }[] = [];
  for (var i = 0; i < tokens.length; i++) {
    var parsed = parseLengthValue(tokens[i]!, element, attr);
    if (parsed === null) return null;
    var px = parsed.unit === '%' ? (parsed.value * lengthBasisFor(attr, element)) / 100 : parsed.px;
    out.push({ value: parsed.value, unit: parsed.unit, px: px });
  }
  return out;
}
export function parseLengthListPx(
  text: string,
  attr: string,
  element: SmilElement,
): number[] | null {
  var info = parseLengthListInfo(text, attr, element);
  if (info === null) return null;
  var out: number[] = [];
  for (var i = 0; i < info.length; i++) out.push(info[i]!.px);
  return out;
}
export function serializeLengthListInterpolation(
  fromInfo: { value: number; unit: string; px: number }[],
  toInfo: { value: number; unit: string; px: number }[],
  progress: number,
  attr: string,
  element: SmilElement,
): string {
  var basis = lengthBasisFor(attr, element);
  var factors: Record<string, number> = {
    in: 96,
    cm: 96 / 2.54,
    mm: 96 / 25.4,
    q: 96 / 101.6,
    pt: 96 / 72,
    pc: 16,
  };
  var out: string[] = [];
  for (var i = 0; i < fromInfo.length; i++) {
    var px = fromInfo[i]!.px + (toInfo[i]!.px - fromInfo[i]!.px) * progress;
    var chosen = progress <= 0.5 ? fromInfo[i]! : toInfo[i]!;
    var unit = chosen.unit;
    if (unit === '') {
      out.push(H.formatNumber(px));
    } else if (unit === 'px' || unit === 'em' || unit === 'ex' || unit === 'ch' || unit === 'rem') {
      out.push(H.formatNumber(px) + 'px');
    } else if (unit === '%') {
      out.push(H.formatNumber((px / basis) * 100) + '%');
    } else if (factors[unit] !== undefined) {
      out.push(H.formatNumber(px / factors[unit]!) + unit);
    } else {
      out.push(H.formatNumber(px));
    }
  }
  return out.join(' ');
}
export function scalePathData(byText: unknown, amount: number): string | null {
  var parsed = parsePathSegments(byText as string | null);
  if (parsed === null || parsed.empty) return null;
  var out: string[] = [];
  for (var i = 0; i < parsed.segments.length; i++) {
    var seg = parsed.segments[i]!;
    var upper = seg.upper;
    if (upper === 'Z') {
      out.push('Z');
      continue;
    }
    var params = seg.params || [];
    if (upper === 'H') {
      out.push('H ' + H.formatNumber(params[0]! * amount));
    } else if (upper === 'V') {
      out.push('V ' + H.formatNumber(params[0]! * amount));
    } else if (upper === 'M' || upper === 'L' || upper === 'T') {
      out.push(upper + ' ' + serializeNumbers([params[0]! * amount, params[1]! * amount]));
    } else if (upper === 'Q') {
      out.push(
        'Q ' +
          serializeNumbers([
            params[0]! * amount,
            params[1]! * amount,
            params[2]! * amount,
            params[3]! * amount,
          ]),
      );
    } else if (upper === 'C') {
      var scaledC: number[] = [];
      for (var c = 0; c < params.length; c++) scaledC.push(params[c]! * amount);
      out.push('C ' + serializeNumbers(scaledC));
    } else if (upper === 'S') {
      out.push(
        'S ' +
          serializeNumbers([
            params[2]! * amount,
            params[3]! * amount,
            params[4]! * amount,
            params[5]! * amount,
          ]),
      );
    } else if (upper === 'A') {
      out.push(
        'A ' +
          H.formatNumber(params[0]! * amount) +
          ' ' +
          H.formatNumber(params[1]! * amount) +
          ' ' +
          H.formatNumber(params[2]!) +
          ' ' +
          params[3]! +
          ' ' +
          params[4]! +
          ' ' +
          H.formatNumber(params[5]! * amount) +
          ' ' +
          H.formatNumber(params[6]! * amount),
      );
    } else {
      return null;
    }
  }
  return out.join(' ');
}
export function unwrapPathProperty(text: string): string {
  var source = String(text).trim();
  var wrapped = /^path\(\s*['"]([\s\S]*)['"]\s*\)$/i.exec(source);
  return wrapped === null ? source : wrapped[1]!;
}
export function resolvePathText(text: string, element: SmilElement): string {
  var source = String(text).trim();
  var lower = source.toLowerCase();
  if (lower === 'inherit' || lower === 'unset') {
    var node: SmilElement | null = element ? (element.parentNode as SmilElement | null) : null;
    var depth = 0;
    while (node && node.nodeType === 1 && depth < 64) {
      var raw: string | null = null;
      if (typeof node.getAttribute === 'function') raw = node.getAttribute('d');
      var map = H.inlineMap(node);
      if (map['d'] !== undefined && String(map['d']).trim() !== '') raw = map['d']!;
      if (raw !== null && raw !== undefined) {
        var candidate = String(raw).trim();
        var cLower = candidate.toLowerCase();
        if (candidate !== '' && cLower !== 'inherit' && cLower !== 'unset' && cLower !== 'none') {
          return unwrapPathProperty(candidate);
        }
      }
      node = node.parentNode as SmilElement | null;
      depth++;
    }
    return '';
  }
  if (lower === 'none') return '';
  if (/^path\(/i.test(source)) return unwrapPathProperty(source);
  return source;
}

export function byValue(
  fromText: unknown,
  byText: unknown,
  attr: string,
  element: SmilElement,
): string | null {
  if (attr === 'd' || attr === 'path') {
    if (String(fromText).trim() === '0') return scalePathData(byText, 1);
    return addPathData(fromText as string | null, byText as string | null, element);
  }
  if (attr === 'points' || attr === 'viewBox') {
    var a = parseNumberList(fromText),
      b = parseNumberList(byText);
    if (a === null || b === null || a.length !== b.length) return null;
    var result: number[] = [];
    for (var i = 0; i < a.length; i++) result.push(a[i]! + b[i]!);
    return serializeNumbers(result);
  }
  if (attr === 'orient') {
    var angleA = parseAngleValue(fromText),
      angleB = parseAngleValue(byText);
    if (angleA === null || angleB === null) return null;
    return formatAngle(angleA.degrees + angleB.degrees, angleA.unit);
  }
  var length = parseLengthValue(fromText, element, attr);
  var lengthBy = parseLengthValue(byText, element, attr);
  if (length !== null && lengthBy !== null && (length.unit !== '' || lengthBy.unit !== '')) {
    if (length.unit === '%' && lengthBy.unit === '%') {
      return H.formatNumber(length.value + lengthBy.value) + '%';
    }
    if (length.unit === '%' || lengthBy.unit === '%') {
      var basis = lengthBasisFor(attr, element);
      var pxFrom = length.unit === '%' ? (length.value * basis) / 100 : length.px;
      var pxBy = lengthBy.unit === '%' ? (lengthBy.value * basis) / 100 : lengthBy.px;
      return H.formatNumber(pxFrom + pxBy) + 'px';
    }
    return H.formatNumber(length.px + lengthBy.px) + 'px';
  }
  var colorA = H.parseColorValue(resolveColor(fromText, element));
  var colorB = H.parseColorValue(resolveColor(byText, element));
  if (colorA !== null && colorB !== null) {
    return formatColorPrecise({
      r: colorA.r + colorB.r,
      g: colorA.g + colorB.g,
      b: colorA.b + colorB.b,
      a: colorA.a,
    });
  }
  var numberA = parseNumberList(fromText),
    numberB = parseNumberList(byText);
  if (numberA !== null && numberB !== null && numberA.length === numberB.length) {
    var out: number[] = [];
    for (var n = 0; n < numberA.length; n++) out.push(numberA[n]! + numberB[n]!);
    return serializeNumbers(out);
  }
  return null;
}

export var ANGLE_ATTRIBUTES: Record<string, boolean> = { orient: true };

export function formatColorPrecise(color: { r: number; g: number; b: number; a?: number }): string {
  var r = H.formatNumber(color.r),
    g = H.formatNumber(color.g),
    b = H.formatNumber(color.b);
  if (color.a === undefined || color.a >= 1) return 'rgb(' + r + ', ' + g + ', ' + b + ')';
  return 'rgba(' + r + ', ' + g + ', ' + b + ', ' + H.formatNumber(color.a) + ')';
}

export function addAnimationValues(
  baseText: string,
  valueText: string,
  attr: string,
  element: SmilElement,
): string | null {
  if (attr === 'd' || attr === 'path') return addPathData(baseText, valueText, element);
  var result = byValue(baseText, valueText, attr, element);
  if (result !== null) return result;
  if (attr === 'points' || attr === 'viewBox') {
    var a = parseNumberList(baseText),
      b = parseNumberList(valueText);
    if (a !== null && b !== null && a.length === b.length) {
      var list: number[] = [];
      for (var i = 0; i < a.length; i++) list.push(a[i]! + b[i]!);
      return serializeNumbers(list);
    }
  }
  return valueText;
}

export function interpolationValue(template: number, progress: number): number {
  return template + (progress - template);
}

export function interpolateScalar(
  fromText: string,
  toText: string,
  progress: number,
  attr: string,
  element: SmilElement,
): string | null {
  var inheritInvolved =
    String(fromText).trim().toLowerCase() === 'inherit' ||
    String(toText).trim().toLowerCase() === 'inherit';
  if (!inheritInvolved && (progress === 0 || progress === 1)) {
    if (isLengthListContext(attr, element)) {
      var fromEarly = parseLengthListInfo(fromText, attr, element);
      var toEarly = parseLengthListInfo(toText, attr, element);
      if (fromEarly !== null && toEarly !== null && fromEarly.length === toEarly.length) {
        return serializeLengthListInterpolation(fromEarly, toEarly, progress, attr, element);
      }
    }
    return progress === 0 ? fromText : toText;
  }
  if (attr === 'd' || attr === 'path')
    return interpolatePathData(fromText, toText, progress, element);
  if (isLengthListContext(attr, element)) {
    var fromList = parseLengthListInfo(fromText, attr, element);
    var toList = parseLengthListInfo(toText, attr, element);
    if (fromList === null || toList === null) return progress < 0.5 ? fromText : toText;
    if (fromList.length !== toList.length) return progress < 0.5 ? fromText : toText;
    return serializeLengthListInterpolation(fromList, toList, progress, attr, element);
  }
  if (attr === 'orient' || ANGLE_ATTRIBUTES[attr]) {
    var angleA = parseAngleValue(fromText),
      angleB = parseAngleValue(toText);
    if (angleA === null || angleB === null) return progress < 0.5 ? fromText : toText;
    var degrees = angleA.degrees + (angleB.degrees - angleA.degrees) * progress;
    var unit = progress <= 0.5 ? angleA.unit : angleB.unit;
    return formatAngle(degrees, unit);
  }
  if (attr === 'points' || attr === 'viewBox') {
    var a = parseNumberList(fromText),
      b = parseNumberList(toText);
    if (a === null || b === null || a.length !== b.length) {
      return progress < 0.5 ? fromText : toText;
    }
    var out: number[] = [];
    for (var i = 0; i < a.length; i++) out.push(a[i]! + (b[i]! - a[i]!) * progress);
    return serializeNumbers(out);
  }
  var colorA = H.parseColorValue(resolveColor(fromText, element));
  var colorB = H.parseColorValue(resolveColor(toText, element));
  if (colorA !== null && colorB !== null) {
    return formatColorPrecise({
      r: colorA.r + (colorB.r - colorA.r) * progress,
      g: colorA.g + (colorB.g - colorA.g) * progress,
      b: colorA.b + (colorB.b - colorA.b) * progress,
      a: colorA.a + (colorB.a - colorA.a) * progress,
    });
  }
  var lengthA = parseLengthValue(fromText, element, attr);
  var lengthB = parseLengthValue(toText, element, attr);
  if (lengthA !== null && lengthB !== null) {
    if (lengthA.unit === '%' || lengthB.unit === '%') {
      if (lengthA.unit === lengthB.unit) {
        return (
          H.formatNumber(lengthA.value + (lengthB.value - lengthA.value) * progress) + lengthA.unit
        );
      }
      var basis = lengthBasisFor(attr, element);
      var pxA = lengthA.unit === '%' ? (lengthA.value * basis) / 100 : lengthA.px;
      var pxB = lengthB.unit === '%' ? (lengthB.value * basis) / 100 : lengthB.px;
      return H.formatNumber(pxA + (pxB - pxA) * progress) + 'px';
    }
    var px = lengthA.px + (lengthB.px - lengthA.px) * progress;
    var chosen = progress <= 0.5 ? lengthA : lengthB;
    if (chosen.unit === '') {
      return H.formatNumber(px);
    }
    if (
      chosen.unit === 'px' ||
      chosen.unit === 'em' ||
      chosen.unit === 'ex' ||
      chosen.unit === 'ch' ||
      chosen.unit === 'rem'
    ) {
      return H.formatNumber(px) + 'px';
    }
    var font = fontSizeOf(element);
    var factors: Record<string, number> = {
      in: 96,
      cm: 96 / 2.54,
      mm: 96 / 25.4,
      q: 96 / 101.6,
      pt: 96 / 72,
      pc: 16,
      em: font,
      ex: font / 2,
      ch: font / 2,
      rem: 16,
    };
    var factor = factors[chosen.unit] || 1;
    return H.formatNumber(px / factor) + chosen.unit;
  }
  var numberA = parseNumberList(fromText),
    numberB = parseNumberList(toText);
  if (numberA !== null && numberB !== null) {
    if (numberA.length === 1 && numberB.length === 2) numberA = [numberA[0]!, numberA[0]!];
    else if (numberA.length === 2 && numberB.length === 1) numberB = [numberB[0]!, numberB[0]!];
    if (numberA.length === numberB.length) {
      if (numberA.length === 1) {
        return H.formatNumber(numberA[0]! + (numberB[0]! - numberA[0]!) * progress);
      }
      var listOut: number[] = [];
      for (var n = 0; n < numberA.length; n++) {
        listOut.push(numberA[n]! + (numberB[n]! - numberA[n]!) * progress);
      }
      return serializeNumbers(listOut);
    }
  }
  return progress < 0.5 ? fromText : toText;
}
