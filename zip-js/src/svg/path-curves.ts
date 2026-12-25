// Bezier bounds and arc segments of SVG path data.

import type { ArcSegment, Segment } from './path-types';

function cubicValue(p0: number, p1: number, p2: number, p3: number, t: number): number {
  var u = 1 - t;
  return u * u * u * p0 + 3 * u * u * t * p1 + 3 * u * t * t * p2 + t * t * t * p3;
}
function cubicRoots(p0: number, p1: number, p2: number, p3: number): number[] {
  var a = -p0 + 3 * p1 - 3 * p2 + p3;
  var b = 2 * (p0 - 2 * p1 + p2);
  var c = p1 - p0;
  if (Math.abs(a) < 1e-12) {
    if (Math.abs(b) < 1e-12) return [];
    var single = -c / b;
    return single > 0 && single < 1 ? [single] : [];
  }
  var disc = b * b - 4 * a * c;
  if (disc < 0) return [];
  var root = Math.sqrt(disc);
  var result: number[] = [];
  var t1 = (-b + root) / (2 * a);
  var t2 = (-b - root) / (2 * a);
  if (t1 > 0 && t1 < 1) result.push(t1);
  if (t2 > 0 && t2 < 1) result.push(t2);
  return result;
}
export function curveBox(
  include: (x: number, y: number) => void,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  x3: number,
  y3: number,
): void {
  include(x0, y0);
  include(x3, y3);
  var rx = cubicRoots(x0, x1, x2, x3);
  var ry = cubicRoots(y0, y1, y2, y3);
  for (var i = 0; i < rx.length; i++) {
    include(cubicValue(x0, x1, x2, x3, rx[i]!), cubicValue(y0, y1, y2, y3, rx[i]!));
  }
  for (i = 0; i < ry.length; i++) {
    include(cubicValue(x0, x1, x2, x3, ry[i]!), cubicValue(y0, y1, y2, y3, ry[i]!));
  }
}
export function quadBox(
  include: (x: number, y: number) => void,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
): void {
  include(x0, y0);
  include(x2, y2);
  function extreme(a: number, b: number, c: number): number | null {
    var denominator = a - 2 * b + c;
    if (Math.abs(denominator) <= 1e-12) return null;
    var t = (a - b) / denominator;
    return t > 0 && t < 1 ? t : null;
  }
  var tx = extreme(x0, x1, x2);
  if (tx !== null) {
    var ux = 1 - tx;
    include(
      ux * ux * x0 + 2 * ux * tx * x1 + tx * tx * x2,
      ux * ux * y0 + 2 * ux * tx * y1 + tx * tx * y2,
    );
  }
  var ty = extreme(y0, y1, y2);
  if (ty !== null) {
    var uy = 1 - ty;
    include(
      uy * uy * x0 + 2 * uy * ty * x1 + ty * ty * x2,
      uy * uy * y0 + 2 * uy * ty * y1 + ty * ty * y2,
    );
  }
}
function vectorAngle(ux: number, uy: number, vx: number, vy: number): number {
  var dot = ux * vx + uy * vy;
  var len = Math.sqrt((ux * ux + uy * uy) * (vx * vx + vy * vy));
  if (len === 0) return 0;
  var ratio = dot / len;
  if (ratio < -1) ratio = -1;
  if (ratio > 1) ratio = 1;
  var angle = Math.acos(ratio);
  if (ux * vy - uy * vx < 0) angle = -angle;
  return angle;
}
export function includeArc(segment: ArcSegment, include: (x: number, y: number) => void): void {
  include(segment.x0, segment.y0);
  include(segment.x1, segment.y1);
  var twoPi = 2 * Math.PI;
  function onArc(angle: number): boolean {
    var diff = (((angle - segment.theta1) % twoPi) + twoPi) % twoPi;
    return segment.delta >= 0
      ? diff <= segment.delta + 1e-12
      : twoPi - diff <= -segment.delta + 1e-12;
  }
  function pointAt(angle: number): void {
    var cosA = Math.cos(angle),
      sinA = Math.sin(angle);
    include(
      segment.cx + segment.rx * cosA * segment.cosPhi - segment.ry * sinA * segment.sinPhi,
      segment.cy + segment.rx * cosA * segment.sinPhi + segment.ry * sinA * segment.cosPhi,
    );
  }
  function extrema(a: number, b: number): void {
    var base = Math.atan2(-a, b);
    for (var k = 0; k < 2; k++) {
      var angle = base + k * Math.PI;
      if (onArc(angle)) pointAt(angle);
    }
  }
  extrema(-(segment.ry * segment.sinPhi), -(segment.rx * segment.cosPhi));
  extrema(segment.ry * segment.cosPhi, -(segment.rx * segment.sinPhi));
}
export function arcSegment(
  x1: number,
  y1: number,
  rawRx: number,
  rawRy: number,
  rotation: number,
  large: boolean,
  sweep: boolean,
  x2: number,
  y2: number,
): Segment | null {
  if (x1 === x2 && y1 === y2) return null;
  var rx = Math.abs(rawRx),
    ry = Math.abs(rawRy);
  if (rx === 0 || ry === 0) {
    return { type: 'line', x0: x1, y0: y1, x1: x2, y1: y2 };
  }
  var phi = (rotation * Math.PI) / 180;
  var cosPhi = Math.cos(phi),
    sinPhi = Math.sin(phi);
  var dx = (x1 - x2) / 2,
    dy = (y1 - y2) / 2;
  var x1p = cosPhi * dx + sinPhi * dy;
  var y1p = -sinPhi * dx + cosPhi * dy;
  var lambda = (x1p / rx) * (x1p / rx) + (y1p / ry) * (y1p / ry);
  if (!Number.isFinite(lambda)) {
    return { type: 'line', x0: x1, y0: y1, x1: x2, y1: y2 };
  }
  if (lambda > 1) {
    var scale = Math.sqrt(lambda);
    rx *= scale;
    ry *= scale;
  }
  if (!Number.isFinite(rx) || !Number.isFinite(ry) || rx === 0 || ry === 0) {
    return { type: 'line', x0: x1, y0: y1, x1: x2, y1: y2 };
  }
  var ux = x1p / rx,
    uy = y1p / ry;
  var sum = ux * ux + uy * uy;
  var coefficient = sum === 0 ? 0 : Math.sqrt(Math.max(0, (1 - sum) / sum));
  if (large === sweep) coefficient = -coefficient;
  var cxp = coefficient * rx * uy;
  var cyp = coefficient * -ry * ux;
  var cx = cosPhi * cxp - sinPhi * cyp + (x1 + x2) / 2;
  var cy = sinPhi * cxp + cosPhi * cyp + (y1 + y2) / 2;
  var vx = (x1p - cxp) / rx,
    vy = (y1p - cyp) / ry;
  var wx = (-x1p - cxp) / rx,
    wy = (-y1p - cyp) / ry;
  var theta1 = vectorAngle(1, 0, vx, vy);
  var delta = vectorAngle(vx, vy, wx, wy);
  if (!sweep && delta > 0) delta -= 2 * Math.PI;
  if (sweep && delta < 0) delta += 2 * Math.PI;
  if (
    !Number.isFinite(cx) ||
    !Number.isFinite(cy) ||
    !Number.isFinite(rx) ||
    !Number.isFinite(ry) ||
    !Number.isFinite(theta1) ||
    !Number.isFinite(delta)
  ) {
    return { type: 'line', x0: x1, y0: y1, x1: x2, y1: y2 };
  }
  return {
    type: 'arc',
    cx: cx,
    cy: cy,
    rx: rx,
    ry: ry,
    phi: phi,
    cosPhi: cosPhi,
    sinPhi: sinPhi,
    theta1: theta1,
    delta: delta,
    x0: x1,
    y0: y1,
    x1: x2,
    y1: y2,
  };
}
