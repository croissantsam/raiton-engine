// Line and polygon geometry of SVG path data.

import type { Geometry, Point, Segment } from './path-types';
import { boxOf } from './path-types';

export function lineGeometry(x1: number, y1: number, x2: number, y2: number): Geometry {
  return {
    box: boxOf(Math.min(x1, x2), Math.min(y1, y2), Math.abs(x2 - x1), Math.abs(y2 - y1)),
    point: { x: x1, y: y1 },
    subpaths: [
      {
        points: [
          { x: x1, y: y1 },
          { x: x2, y: y2 },
        ],
        segments: [{ type: 'line', x0: x1, y0: y1, x1: x2, y1: y2 }],
        closed: false,
      },
    ],
  };
}

export function polyGeometry(points: Point[] | null | undefined, closed: boolean): Geometry | null {
  if (points === null || points === undefined || points.length === 0) return null;
  var minX = points[0]!.x,
    maxX = minX,
    minY = points[0]!.y,
    maxY = minY;
  var i;
  for (i = 1; i < points.length; i++) {
    if (points[i]!.x < minX) minX = points[i]!.x;
    if (points[i]!.x > maxX) maxX = points[i]!.x;
    if (points[i]!.y < minY) minY = points[i]!.y;
    if (points[i]!.y > maxY) maxY = points[i]!.y;
  }
  var box = boxOf(minX, minY, maxX - minX, maxY - minY);
  var copy: Point[] = [];
  for (i = 0; i < points.length; i++) copy.push({ x: points[i]!.x, y: points[i]!.y });
  var segments: Segment[] = [];
  for (i = 1; i < copy.length; i++) {
    segments.push({
      type: 'line',
      x0: copy[i - 1]!.x,
      y0: copy[i - 1]!.y,
      x1: copy[i]!.x,
      y1: copy[i]!.y,
    });
  }
  if (closed && copy.length > 2) {
    var first = copy[0]!;
    var last = copy[copy.length - 1]!;
    if (first.x !== last.x || first.y !== last.y) {
      segments.push({ type: 'line', x0: last.x, y0: last.y, x1: first.x, y1: first.y });
      copy.push({ x: first.x, y: first.y });
    }
  }
  return {
    box: box,
    point: { x: points[0]!.x, y: points[0]!.y },
    subpaths: [{ points: copy, segments: segments, closed: closed === true }],
  };
}
