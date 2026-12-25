import type { SubPath } from './color-base';
import { TWO_PI, matApply, matScale, pointDistance } from './color-input';

// Adds an elliptical arc to a list of points, as device coordinates.
// Returns the first point of the arc in device coordinates.
export function appendArc(
  pts: number[],
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  rotation: number,
  start: number,
  end: number,
  anticlockwise: boolean,
  matrix: number[] | null,
): number[] | null {
  var sweep: number;
  if (!anticlockwise) {
    var clockwiseDelta = end - start;
    if (clockwiseDelta >= TWO_PI) sweep = TWO_PI;
    else sweep = ((clockwiseDelta % TWO_PI) + TWO_PI) % TWO_PI;
  } else {
    var anticlockwiseDelta = start - end;
    if (anticlockwiseDelta >= TWO_PI) sweep = -TWO_PI;
    else {
      var wrapped = (((end - start) % TWO_PI) + TWO_PI) % TWO_PI;
      sweep = wrapped === 0 ? 0 : -(TWO_PI - wrapped);
    }
  }
  var scale = matrix ? matScale(matrix) : 1;
  var radius = Math.max(Math.abs(rx), Math.abs(ry)) * scale;
  var steps = Math.max(8, Math.min(1024, Math.ceil(Math.abs(sweep) * Math.max(radius, 1) * 2)));
  var cosR = Math.cos(rotation),
    sinR = Math.sin(rotation);
  var base = start % TWO_PI;
  var startPoint: number[] | null = null;
  for (var i = 0; i <= steps; i++) {
    var t = base + sweep * (i / steps);
    var ex = rx * Math.cos(t),
      ey = ry * Math.sin(t);
    var ux = cx + ex * cosR - ey * sinR;
    var uy = cy + ex * sinR + ey * cosR;
    var point = matrix ? matApply(matrix, ux, uy) : [ux, uy];
    if (i === 0) startPoint = point;
    else pts.push(point[0]!, point[1]!);
  }
  return startPoint;
}

// Reports whether a point lies inside the subpaths, with the boundary included.
export function pointInSubs(subs: SubPath[], px: number, py: number, rule: string): boolean {
  var evenOdd = rule === 'evenodd';
  var inside = false;
  var winding = 0;
  for (var i = 0; i < subs.length; i++) {
    var pts = subs[i]!.pts;
    var count = pts.length / 2;
    if (count < 2) continue;
    for (var j = 0; j < count; j++) {
      var k = (j + 1) % count;
      var x0 = pts[j * 2]!,
        y0 = pts[j * 2 + 1]!;
      var x1 = pts[k * 2]!,
        y1 = pts[k * 2 + 1]!;
      var dx = x1 - x0,
        dy = y1 - y0;
      var lengthSquared = dx * dx + dy * dy;
      if (lengthSquared < 1e-18) {
        if (pointDistance(px, py, x0, y0) <= 1e-9) return true;
        continue;
      }
      var cross = dx * (py - y0) - dy * (px - x0);
      var length = Math.sqrt(lengthSquared);
      if (Math.abs(cross) / length <= 1e-9) {
        var dot = (px - x0) * dx + (py - y0) * dy;
        if (dot >= 0 && dot <= lengthSquared) return true;
      }
      if (evenOdd) {
        if (y0 > py !== y1 > py) {
          var crossing = x0 + ((py - y0) * (x1 - x0)) / (y1 - y0);
          if (px < crossing) inside = !inside;
        }
      } else if (y0 <= py) {
        if (y1 > py && cross > 0) winding++;
      } else if (y1 <= py && cross < 0) {
        winding--;
      }
    }
  }
  return evenOdd ? inside : winding !== 0;
}

export function distanceToSegment(
  px: number,
  py: number,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
): { distance: number; t: number; length: number } {
  var dx = x1 - x0,
    dy = y1 - y0;
  var lengthSquared = dx * dx + dy * dy;
  if (lengthSquared === 0) {
    return { distance: pointDistance(px, py, x0, y0), t: 0, length: 0 };
  }
  var t = ((px - x0) * dx + (py - y0) * dy) / lengthSquared;
  var clamped = Math.max(0, Math.min(1, t));
  var qx = x0 + dx * clamped,
    qy = y0 + dy * clamped;
  return { distance: pointDistance(px, py, qx, qy), t: t, length: Math.sqrt(lengthSquared) };
}

// Breaks the subpaths into the dash pieces of a line dash pattern. Each piece
// is an open subpath.
export function dashSubs(subs: SubPath[], dash: number[], offset: number): SubPath[] {
  var patternLength = 0;
  for (var d = 0; d < dash.length; d++) patternLength += dash[d]!;
  if (!(patternLength > 0)) return subs;
  var result: SubPath[] = [];
  for (var i = 0; i < subs.length; i++) {
    var sub = subs[i]!;
    var pts = sub.pts;
    var count = pts.length / 2;
    if (count < 2) continue;
    var closed = sub.closed;
    var segments = closed ? count : count - 1;
    var index = 0;
    var phase = offset % patternLength;
    if (phase < 0) phase += patternLength;
    var remaining = dash[0]!;
    while (phase > 0) {
      if (phase < remaining) {
        remaining -= phase;
        phase = 0;
      } else {
        phase -= remaining;
        index = (index + 1) % dash.length;
        remaining = dash[index]!;
      }
      if (dash[index]! === 0) {
        // Skip a zero slot to avoid an endless loop.
        index = (index + 1) % dash.length;
        remaining = dash[index]!;
      }
    }
    var on = index % 2 === 0;
    var current: SubPath | null = null;
    for (var s = 0; s < segments; s++) {
      var x0 = pts[s * 2]!,
        y0 = pts[s * 2 + 1]!;
      var nextIndex = (s + 1) % count;
      var x1 = pts[nextIndex * 2]!,
        y1 = pts[nextIndex * 2 + 1]!;
      var dx = x1 - x0,
        dy = y1 - y0;
      var length = Math.sqrt(dx * dx + dy * dy);
      if (length === 0) continue;
      var distance = 0;
      var guard = 0;
      while (distance < length && guard < 100000) {
        guard++;
        var step = Math.min(remaining, length - distance);
        if (step <= 0) {
          index = (index + 1) % dash.length;
          on = index % 2 === 0;
          remaining = dash[index]!;
          continue;
        }
        var ax = x0 + dx * (distance / length),
          ay = y0 + dy * (distance / length);
        var bx = x0 + dx * ((distance + step) / length),
          by = y0 + dy * ((distance + step) / length);
        if (on) {
          if (current === null) current = { closed: false, pts: [ax, ay, bx, by] };
          else current.pts.push(bx, by);
        } else if (current !== null) {
          result.push(current);
          current = null;
        }
        distance += step;
        remaining -= step;
        if (remaining <= 1e-12) {
          if (on && current !== null) {
            result.push(current);
            current = null;
          }
          index = (index + 1) % dash.length;
          on = index % 2 === 0;
          remaining = dash[index]!;
        }
      }
    }
    if (current !== null) result.push(current);
  }
  return result;
}

// Reports whether a point lies within a stroke of the subpaths.
export function pointInStrokeSubs(
  subs: SubPath[],
  px: number,
  py: number,
  lineWidth: number,
  cap: string,
  join: string,
): boolean {
  if (!(lineWidth > 0)) return false;
  var half = lineWidth / 2;
  for (var i = 0; i < subs.length; i++) {
    var sub = subs[i]!;
    var pts = sub.pts;
    var count = pts.length / 2;
    if (count === 0) continue;
    var closed = sub.closed;
    var segments = closed ? count : count - 1;
    for (var s = 0; s < segments; s++) {
      var x0 = pts[s * 2]!,
        y0 = pts[s * 2 + 1]!;
      var x1 = pts[((s + 1) % count) * 2]!,
        y1 = pts[((s + 1) % count) * 2 + 1]!;
      var dx = x1 - x0,
        dy = y1 - y0;
      var length = Math.sqrt(dx * dx + dy * dy);
      if (length === 0) continue;
      var info = distanceToSegment(px, py, x0, y0, x1, y1);
      if (info.t >= 0 && info.t <= 1) {
        if (info.distance <= half) return true;
        continue;
      }
      // Beyond an endpoint: only an open subpath has caps there.
      var startPoint = info.t < 0;
      var endPoint = info.t > 1;
      var near = startPoint ? 0 : s + 1;
      var openEnd = !closed && ((startPoint && s === 0) || (endPoint && s === segments - 1));
      if (!openEnd) continue;
      if (cap === 'round') {
        if (info.distance <= half) return true;
      } else if (cap === 'square') {
        var ux = dx / length,
          uy = dy / length;
        var along = (px - x0) * ux + (py - y0) * uy;
        var across = Math.abs(-(px - x0) * uy + (py - y0) * ux);
        if (startPoint && along >= -half && along <= 0 && across <= half) return true;
        if (endPoint && along >= length && along <= length + half && across <= half) return true;
      }
    }
    void join;
  }
  return false;
}

// Builds the edge list of a path in device coordinates.
export function pathEdges(subs: SubPath[]): number[][] {
  var edges: number[][] = [];
  for (var i = 0; i < subs.length; i++) {
    var sub = subs[i]!;
    var pts = sub.pts;
    var count = pts.length / 2;
    if (count < 2) continue;
    for (var j = 0; j + 1 < count; j++) {
      edges.push([pts[j * 2]!, pts[j * 2 + 1]!, pts[j * 2 + 2]!, pts[j * 2 + 3]!]);
    }
    var last = (count - 1) * 2;
    if (pts[last]! !== pts[0]! || pts[last + 1]! !== pts[1]!) {
      edges.push([pts[last]!, pts[last + 1]!, pts[0]!, pts[1]!]);
    }
  }
  return edges;
}

export var SCANLINE_SAMPLES = 4;

// Rasterizes subpaths into a coverage buffer. `mode` is 'add' for a fresh
// fill and 'max' to union a piece of a stroke into the buffer.
export function rasterizeInto(
  subs: SubPath[],
  rule: string,
  coverage: Float32Array,
  width: number,
  height: number,
  mode: string,
): Float32Array {
  if (mode === 'max') {
    var scratch = new Float32Array(coverage.length);
    rasterizeInto(subs, rule, scratch, width, height, 'add');
    for (var merge = 0; merge < coverage.length; merge++) {
      if (scratch[merge]! > coverage[merge]!) coverage[merge] = scratch[merge]!;
    }
    return coverage;
  }
  var edges = pathEdges(subs);
  if (edges.length === 0) return coverage;
  var minY = Infinity,
    maxY = -Infinity;
  for (var e = 0; e < edges.length; e++) {
    var ey0 = edges[e]![1]!,
      ey1 = edges[e]![3]!;
    if (ey0 < minY) minY = ey0;
    if (ey0 > maxY) maxY = ey0;
    if (ey1 < minY) minY = ey1;
    if (ey1 > maxY) maxY = ey1;
  }
  var firstRow = Math.max(0, Math.floor(minY));
  var lastRow = Math.min(height, Math.ceil(maxY));
  if (firstRow >= lastRow) return coverage;
  var evenOdd = rule === 'evenodd';
  var crossings: number[][] = [];
  for (var py = firstRow; py < lastRow; py++) {
    for (var s = 0; s < SCANLINE_SAMPLES; s++) {
      var ys = py + (s + 0.5) / SCANLINE_SAMPLES;
      crossings.length = 0;
      for (var i = 0; i < edges.length; i++) {
        var edge = edges[i]!;
        var y0 = edge[1]!,
          y1 = edge[3]!;
        if ((y0 <= ys && ys < y1) || (y1 <= ys && ys < y0)) {
          var x0 = edge[0]!,
            x1 = edge[2]!;
          var x = x0 + ((ys - y0) * (x1 - x0)) / (y1 - y0);
          crossings.push([x, y1 > y0 ? 1 : -1]);
        }
      }
      if (crossings.length < 2) continue;
      crossings.sort(function (a: number[], b: number[]): number {
        return a[0]! - b[0]!;
      });
      var winding = 0;
      var spanStart = 0;
      var inside = false;
      for (var c = 0; c < crossings.length; c++) {
        var cx = crossings[c]![0]!;
        var dir = crossings[c]![1]!;
        if (evenOdd) {
          if (!inside) {
            spanStart = cx;
            inside = true;
          } else {
            paintSpan(coverage, width, py, spanStart, cx, mode);
            inside = false;
          }
        } else {
          var before = winding;
          winding += dir;
          if (before === 0 && winding !== 0) spanStart = cx;
          else if (before !== 0 && winding === 0)
            paintSpan(coverage, width, py, spanStart, cx, mode);
        }
      }
    }
  }
  return coverage;
}

export function paintSpan(
  coverage: Float32Array,
  width: number,
  row: number,
  from: number,
  to: number,
  mode: string,
) {
  var start = Math.max(0, from);
  var end = Math.min(width, to);
  if (end <= start) return;
  var firstPixel = Math.floor(start);
  var lastPixel = Math.min(width, Math.ceil(end));
  var share = 1 / SCANLINE_SAMPLES;
  for (var x = firstPixel; x < lastPixel; x++) {
    var cover = Math.min(end, x + 1) - Math.max(start, x);
    if (cover <= 0) continue;
    var index = row * width + x;
    var value = cover * share;
    if (mode === 'max') {
      if (value > coverage[index]!) coverage[index] = value;
    } else {
      coverage[index]! += value;
      if (coverage[index]! > 1) coverage[index] = 1;
    }
  }
}
