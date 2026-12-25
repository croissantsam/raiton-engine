import type { SmilElement } from './types';
import { ANGLE_ATTRIBUTES, isLengthListContext, parseLengthListPx } from './animation-values';
import { H } from './state';
import { motionPointAt } from './motion';
import { parseAngleValue, parseLengthValue, parseNumberList, resolveColor } from './values';

export function computeMotionValue(
  animation: SmilElement,
  element: SmilElement,
  base: string,
  progress: number,
  iteration: number,
): string | null {
  var point = motionPointAt(animation, progress, element, base);
  if (point === null) return null;
  var x = point.x,
    y = point.y;
  var angle = point.angle || 0;
  if ((animation.getAttribute('accumulate') || 'none').toLowerCase() === 'sum' && iteration > 0) {
    var endPoint = motionPointAt(animation, 1, element, base);
    if (endPoint !== null && isFinite(endPoint.x) && isFinite(endPoint.y)) {
      x += endPoint.x * iteration;
      y += endPoint.y * iteration;
    }
  }
  var rotate = animation.getAttribute('rotate');
  var rotation = 0;
  if (rotate === null || rotate === undefined || String(rotate).trim() === '') {
    rotation = 0;
  } else {
    var rotateText = String(rotate).trim().toLowerCase();
    if (rotateText === 'auto') rotation = angle;
    else if (rotateText === 'auto-reverse') rotation = angle + 180;
    else {
      var numeric = Number(rotateText);
      rotation = isFinite(numeric) ? numeric : 0;
    }
  }
  var result = 'translate(' + H.formatNumber(x) + ', ' + H.formatNumber(y) + ')';
  if (rotation !== 0) result += ' rotate(' + H.formatNumber(rotation) + ')';
  return result;
}

export var NUMBER_ATTRIBUTES: Record<string, number> = {
  opacity: 1,
  offset: 1,
  pathLength: 1,
  divisor: 1,
  bias: 1,
  slope: 1,
  intercept: 1,
  amplitude: 1,
  exponent: 1,
  seed: 1,
  scale: 1,
  azimuth: 1,
  elevation: 1,
  z: 1,
  pointsAtX: 1,
  pointsAtY: 1,
  pointsAtZ: 1,
  diffuseConstant: 1,
  surfaceScale: 1,
  specularConstant: 1,
  specularExponent: 1,
  limitingConeAngle: 1,
  k1: 1,
  k2: 1,
  k3: 1,
  k4: 1,
};
export var INTEGER_ATTRIBUTES: Record<string, number> = { targetX: 1, targetY: 1, numOctaves: 1 };
export var NUMBER_LIST_ATTRIBUTES: Record<string, number> = {
  rotate: 1,
  kernelMatrix: 1,
  stdDeviation: 1,
  baseFrequency: 1,
  radius: 1,
  kernelUnitLength: 1,
  order: 1,
};
export var COLOR_ATTRIBUTES: Record<string, number> = {
  fill: 1,
  stroke: 1,
  color: 1,
  'stop-color': 1,
  'flood-color': 1,
  'lighting-color': 1,
};
export var BOOLEAN_ATTRIBUTES: Record<string, number> = { preserveAlpha: 1 };
export var LENGTH_ATTRIBUTES: Record<string, number> = {
  x: 1,
  y: 1,
  width: 1,
  height: 1,
  cx: 1,
  cy: 1,
  r: 1,
  rx: 1,
  ry: 1,
  x1: 1,
  y1: 1,
  x2: 1,
  y2: 1,
  dx: 1,
  dy: 1,
  fr: 1,
  'stroke-width': 1,
  'stroke-dashoffset': 1,
  textLength: 1,
  startOffset: 1,
  markerWidth: 1,
  markerHeight: 1,
  refX: 1,
  refY: 1,
  'font-size': 1,
};

export function validateAnimationValues(
  attr: string,
  values: unknown[],
  element: SmilElement,
): boolean {
  for (var i = 0; i < values.length; i++) {
    var text = String(values[i]).trim();
    var lower = text.toLowerCase();
    if (text === '' || lower === 'inherit' || lower === 'unset') continue;
    if (NUMBER_ATTRIBUTES[attr] || INTEGER_ATTRIBUTES[attr]) {
      var numbers = parseNumberList(text);
      if (numbers === null || numbers.length !== 1) return false;
    } else if (NUMBER_LIST_ATTRIBUTES[attr]) {
      if (parseNumberList(text) === null) return false;
    } else if (COLOR_ATTRIBUTES[attr]) {
      if (
        lower === 'none' ||
        lower === 'currentcolor' ||
        lower === 'context-fill' ||
        lower === 'context-stroke' ||
        /^url\(/i.test(text)
      )
        continue;
      if (H.parseColorValue(resolveColor(text, element)) === null) return false;
    } else if (BOOLEAN_ATTRIBUTES[attr]) {
      if (lower !== 'true' && lower !== 'false') return false;
    } else if (attr === 'points') {
      var ptParts = H.splitList(text);
      if (ptParts.length === 0 || ptParts.length % 2 !== 0) return false;
      for (var pp = 0; pp < ptParts.length; pp++) {
        var pn = Number(ptParts[pp]!);
        if (!isFinite(pn)) return false;
      }
    } else if (LENGTH_ATTRIBUTES[attr]) {
      var parts = H.splitList(text);
      if (parts.length === 0) return false;
      for (var p = 0; p < parts.length; p++) {
        if (parseLengthValue(parts[p]!, element, attr) === null) return false;
      }
    }
  }
  return true;
}
export function valuesInterpolable(
  fromText: string,
  toText: string,
  attr: string,
  element: SmilElement,
): boolean {
  if (fromText === toText || attr === 'd' || attr === 'path') return true;
  if (attr === 'orient' || ANGLE_ATTRIBUTES[attr]) {
    return parseAngleValue(fromText) !== null && parseAngleValue(toText) !== null;
  }
  if (attr === 'points' || attr === 'viewBox') {
    var pa = parseNumberList(fromText),
      pb = parseNumberList(toText);
    return pa !== null && pb !== null && pa.length === pb.length;
  }
  if (
    H.parseColorValue(resolveColor(fromText, element)) !== null &&
    H.parseColorValue(resolveColor(toText, element)) !== null
  )
    return true;
  if (isLengthListContext(attr, element)) {
    return (
      parseLengthListPx(fromText, attr, element) !== null &&
      parseLengthListPx(toText, attr, element) !== null
    );
  }
  if (
    parseLengthValue(fromText, element, attr) !== null &&
    parseLengthValue(toText, element, attr) !== null
  )
    return true;
  var na = parseNumberList(fromText),
    nb = parseNumberList(toText);
  if (na !== null && nb !== null) {
    if ((na.length === 1 && nb.length === 2) || (na.length === 2 && nb.length === 1)) return true;
    return na.length === nb.length;
  }
  return false;
}
