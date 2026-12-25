// Formats SVG path data in absolute, specified and cubic forms.

import type { ArcSegment, Point, Segment } from './path-types';
import { pathGeometry } from './path-parse';

export function formatPathNumber(value: number): string {
  if (!Number.isFinite(value)) return '0';
  var rounded = Math.round(value * 1000000000) / 1000000000;
  if (Object.is(rounded, -0)) rounded = 0;
  return String(rounded);
}
export function absolutePathString(data: unknown): string | null {
  var geometry = pathGeometry(data);
  if (geometry === null) return null;
  var commands = geometry.commands || [];
  var out: string[] = [];
  var cx = 0,
    cy = 0,
    sx = 0,
    sy = 0;
  for (var index = 0; index < commands.length; index++) {
    var letter = commands[index]!.type;
    var upper = letter.toUpperCase();
    var relative = letter !== upper;
    var v: number[] = commands[index]!.values || [];
    var parts: number[] = [];
    if (upper === 'Z') {
      out.push('Z');
      cx = sx;
      cy = sy;
      continue;
    }
    if (upper === 'H') {
      var hx = relative ? cx + v[0]! : v[0]!;
      parts = [hx];
      cx = hx;
    } else if (upper === 'V') {
      var vy = relative ? cy + v[0]! : v[0]!;
      parts = [vy];
      cy = vy;
    } else if (upper === 'M' || upper === 'L' || upper === 'T') {
      var px = relative ? cx + v[0]! : v[0]!;
      var py = relative ? cy + v[1]! : v[1]!;
      parts = [px, py];
      cx = px;
      cy = py;
      if (upper === 'M') {
        sx = px;
        sy = py;
      }
    } else if (upper === 'C') {
      var c1x = relative ? cx + v[0]! : v[0]!,
        c1y = relative ? cy + v[1]! : v[1]!;
      var c2x = relative ? cx + v[2]! : v[2]!,
        c2y = relative ? cy + v[3]! : v[3]!;
      var ex = relative ? cx + v[4]! : v[4]!,
        ey = relative ? cy + v[5]! : v[5]!;
      parts = [c1x, c1y, c2x, c2y, ex, ey];
      cx = ex;
      cy = ey;
    } else if (upper === 'S' || upper === 'Q') {
      var p2x = relative ? cx + v[0]! : v[0]!,
        p2y = relative ? cy + v[1]! : v[1]!;
      var x2 = relative ? cx + v[2]! : v[2]!,
        y2 = relative ? cy + v[3]! : v[3]!;
      parts = [p2x, p2y, x2, y2];
      cx = x2;
      cy = y2;
    } else if (upper === 'A') {
      var ax = relative ? cx + v[5]! : v[5]!,
        ay = relative ? cy + v[6]! : v[6]!;
      parts = [v[0]!, v[1]!, v[2]!, v[3]! ? 1 : 0, v[4]! ? 1 : 0, ax, ay];
      cx = ax;
      cy = ay;
    } else {
      return null;
    }
    out.push(upper + ' ' + parts.map(formatPathNumber).join(' '));
  }
  return out.join(' ');
}
export function vectorAngleTop(ux: number, uy: number, vx: number, vy: number): number {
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
export function arcSegmentTop(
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
  var theta1 = vectorAngleTop(1, 0, vx, vy);
  var delta = vectorAngleTop(vx, vy, wx, wy);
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
export function specifiedPathString(data: unknown): string | null {
  var geometry = pathGeometry(data);
  if (geometry === null) return null;
  var commands = geometry.commands || [];
  var out: string[] = [];
  for (var index = 0; index < commands.length; index++) {
    var letter = commands[index]!.type;
    var upper = letter.toUpperCase();
    if (upper === 'Z') {
      out.push('Z');
      continue;
    }
    var values: number[] = commands[index]!.values || [];
    out.push(letter + ' ' + values.map(formatPathNumber).join(' '));
  }
  return out.join(' ');
}

export function pathVertices(data: unknown): Point[] {
  var geometry = pathGeometry(data);
  if (geometry === null) return [];
  var commands = geometry.commands || [];
  var points: Point[] = [];
  var cx = 0,
    cy = 0,
    sx = 0,
    sy = 0;
  for (var index = 0; index < commands.length; index++) {
    var letter = commands[index]!.type;
    var upper = letter.toUpperCase();
    var relative = letter !== upper;
    var v: number[] = commands[index]!.values || [];
    if (upper === 'Z') {
      cx = sx;
      cy = sy;
      points.push({ x: cx, y: cy });
      continue;
    }
    if (upper === 'H') {
      cx = relative ? cx + v[0]! : v[0]!;
    } else if (upper === 'V') {
      cy = relative ? cy + v[0]! : v[0]!;
    } else if (upper === 'M' || upper === 'L' || upper === 'T') {
      cx = relative ? cx + v[0]! : v[0]!;
      cy = relative ? cy + v[1]! : v[1]!;
      if (upper === 'M') {
        sx = cx;
        sy = cy;
      }
    } else if (upper === 'C') {
      cx = relative ? cx + v[4]! : v[4]!;
      cy = relative ? cy + v[5]! : v[5]!;
    } else if (upper === 'S' || upper === 'Q') {
      cx = relative ? cx + v[2]! : v[2]!;
      cy = relative ? cy + v[3]! : v[3]!;
    } else if (upper === 'A') {
      cx = relative ? cx + v[5]! : v[5]!;
      cy = relative ? cy + v[6]! : v[6]!;
    } else continue;
    points.push({ x: cx, y: cy });
  }
  return points;
}
