import { host as zipHost } from 'zip:host';
import type { GeometryPoint, PathGeometry, Segment, SvgGeometryApi } from './types';

export var API = zipHost.__zipSvgGeometryAPI as unknown as SvgGeometryApi;
export var GEOMETRY: Record<string, boolean> = {
  rect: true,
  circle: true,
  ellipse: true,
  line: true,
  path: true,
  polygon: true,
  polyline: true,
};
export var NODES = [
  0.09501250983763744, 0.2816035507792589, 0.4580167776572274, 0.6178762444026438,
  0.755404408355003, 0.8656312023878318, 0.9445750230732326, 0.9894009349916499,
];
export var WEIGHTS = [
  0.1894506104550685, 0.1826034150449236, 0.1691565193950025, 0.1495959888165767,
  0.1246289712555339, 0.0951585116824928, 0.0622535239386479, 0.0271524594117541,
];
export var ARITY: Record<string, number> = {
  M: 2,
  m: 2,
  L: 2,
  l: 2,
  H: 1,
  h: 1,
  V: 1,
  v: 1,
  C: 6,
  c: 6,
  S: 4,
  s: 4,
  Q: 4,
  q: 4,
  T: 2,
  t: 2,
  A: 7,
  a: 7,
  Z: 0,
  z: 0,
};

// SVG returns lengths as single-precision floats and accumulates them in
// path order; matching that rounding keeps long polylines stable.
export function f32(value: number): number {
  return typeof Math.fround === 'function' ? Math.fround(value) : value;
}
export function gauss(fn: (t: number) => number): number {
  var sum = 0;
  for (var index = 0; index < NODES.length; index++) {
    var offset = 0.5 * NODES[index]!;
    sum += WEIGHTS[index]! * (fn(0.5 + offset) + fn(0.5 - offset));
  }
  return sum * 0.5;
}
export function curveSpeed(segment: Segment, t: number): number {
  if (segment.type === 'quad') {
    var u = 1 - t;
    var dx = 2 * u * (segment.cx - segment.x0) + 2 * t * (segment.x1 - segment.cx);
    var dy = 2 * u * (segment.cy - segment.y0) + 2 * t * (segment.y1 - segment.cy);
    return Math.hypot(dx, dy);
  }
  var w = 1 - t;
  var dx1 =
    3 * w * w * (segment.c1x - segment.x0) +
    6 * w * t * (segment.c2x - segment.c1x) +
    3 * t * t * (segment.x1 - segment.c2x);
  var dy1 =
    3 * w * w * (segment.c1y - segment.y0) +
    6 * w * t * (segment.c2y - segment.c1y) +
    3 * t * t * (segment.y1 - segment.c2y);
  return Math.hypot(dx1, dy1);
}
export function curveLengthRange(segment: Segment, start: number, end: number): number {
  var span = end - start;
  if (!(span > 0)) return 0;
  return (
    span *
    gauss(function (t: number) {
      return curveSpeed(segment, start + span * t);
    })
  );
}
export function arcLengthRange(segment: Segment, start: number, end: number): number {
  var span = end - start;
  if (!(span > 0)) return 0;
  return (
    span *
    Math.abs(segment.delta) *
    gauss(function (t: number) {
      var angle = segment.theta1 + segment.delta * (start + span * t);
      return Math.hypot(segment.rx * Math.sin(angle), segment.ry * Math.cos(angle));
    })
  );
}
export function segmentLength(segment: Segment): number {
  if (segment.type === 'line') {
    var dx = f32(segment.x1 - segment.x0);
    var dy = f32(segment.y1 - segment.y0);
    return f32(Math.sqrt(f32(f32(dx * dx) + f32(dy * dy))));
  }
  if (segment.type === 'arc') return f32(arcLengthRange(segment, 0, 1));
  return f32(curveLengthRange(segment, 0, 1));
}
export function curvePoint(segment: Segment, t: number): GeometryPoint {
  var u = 1 - t;
  if (segment.type === 'quad') {
    return {
      x: u * u * segment.x0 + 2 * u * t * segment.cx + t * t * segment.x1,
      y: u * u * segment.y0 + 2 * u * t * segment.cy + t * t * segment.y1,
    };
  }
  return {
    x:
      u * u * u * segment.x0 +
      3 * u * u * t * segment.c1x +
      3 * u * t * t * segment.c2x +
      t * t * t * segment.x1,
    y:
      u * u * u * segment.y0 +
      3 * u * u * t * segment.c1y +
      3 * u * t * t * segment.c2y +
      t * t * t * segment.y1,
  };
}
export function arcPoint(segment: Segment, t: number): GeometryPoint {
  var angle = segment.theta1 + segment.delta * t;
  var cosA = Math.cos(angle),
    sinA = Math.sin(angle);
  var cosPhi = segment.cosPhi !== undefined ? segment.cosPhi : Math.cos(segment.phi);
  var sinPhi = segment.sinPhi !== undefined ? segment.sinPhi : Math.sin(segment.phi);
  return {
    x: segment.cx + segment.rx * cosA * cosPhi - segment.ry * sinA * sinPhi,
    y: segment.cy + segment.rx * cosA * sinPhi + segment.ry * sinA * cosPhi,
  };
}
export function segmentPoint(segment: Segment, distance: number, length: number): GeometryPoint {
  if (segment.type === 'line') {
    if (!(length > 0)) return { x: segment.x0, y: segment.y0 };
    var t = Math.min(1, Math.max(0, distance / length));
    return {
      x: segment.x0 + (segment.x1 - segment.x0) * t,
      y: segment.y0 + (segment.y1 - segment.y0) * t,
    };
  }
  if (!(length > 0) || distance <= 0) {
    return segment.type === 'arc' ? arcPoint(segment, 0) : curvePoint(segment, 0);
  }
  if (distance >= length) {
    return segment.type === 'arc' ? arcPoint(segment, 1) : curvePoint(segment, 1);
  }
  var low = 0,
    high = 1;
  for (var iteration = 0; iteration < 22; iteration++) {
    var middle = (low + high) / 2;
    var part =
      segment.type === 'arc'
        ? arcLengthRange(segment, 0, middle)
        : curveLengthRange(segment, 0, middle);
    if (part < distance) low = middle;
    else high = middle;
  }
  var parameter = (low + high) / 2;
  return segment.type === 'arc' ? arcPoint(segment, parameter) : curvePoint(segment, parameter);
}
export function geometryTotal(geometry: PathGeometry | null | undefined): number {
  if (geometry === null || geometry === undefined) return 0;
  var total = 0;
  var subpaths = geometry.subpaths || [];
  for (var s = 0; s < subpaths.length; s++) {
    var segments = subpaths[s]!.segments || [];
    for (var index = 0; index < segments.length; index++) {
      var value = segmentLength(segments[index]!);
      if (Number.isFinite(value)) total = f32(total + value);
    }
  }
  return total;
}
export function startPointOf(geometry: PathGeometry | null | undefined): GeometryPoint | null {
  if (geometry === null || geometry === undefined) return null;
  var subpaths = geometry.subpaths || [];
  for (var s = 0; s < subpaths.length; s++) {
    var points = subpaths[s]!.points || [];
    if (points.length > 0) return { x: points[0]!.x, y: points[0]!.y };
  }
  if (geometry.point !== undefined && geometry.point !== null) {
    return { x: geometry.point.x, y: geometry.point.y };
  }
  return null;
}
export function geometryPoint(
  geometry: PathGeometry | null | undefined,
  distance: number,
): GeometryPoint | null {
  var total = geometryTotal(geometry);
  var start = startPointOf(geometry);
  if (!(total > 0)) return start;
  var remaining = Math.min(total, Math.max(0, distance));
  var last: GeometryPoint | null = start;
  var subpaths = geometry?.subpaths || [];
  for (var s = 0; s < subpaths.length; s++) {
    var segments = subpaths[s]!.segments || [];
    for (var index = 0; index < segments.length; index++) {
      var segment = segments[index]!;
      var length = segmentLength(segment);
      if (!(length > 0)) continue;
      last = { x: segment.x1, y: segment.y1 };
      if (remaining <= length + 1e-9) {
        return segmentPoint(segment, Math.min(remaining, length), length);
      }
      remaining -= length;
    }
  }
  if (last !== null) return { x: last.x, y: last.y };
  var subpathsAgain = geometry?.subpaths || [];
  for (var a = subpathsAgain.length - 1; a >= 0; a--) {
    var points = subpathsAgain[a]!.points || [];
    if (points.length > 0) return points[points.length - 1]!;
  }
  return start;
}
export function invalidState(): Error {
  var text = 'The geometry element has no path to measure.';
  if (typeof globalThis.DOMException === 'function') {
    return new globalThis.DOMException(text, 'InvalidStateError');
  }
  var error = new Error(text);
  error.name = 'InvalidStateError';
  return error;
}
