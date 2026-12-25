import { host as zipHost } from 'zip:host';
import type { GeometryPoint, PathGeometry, Segment, SvgNode } from './types';
import {
  arcLengthRange,
  arcPoint,
  curveLengthRange,
  curvePoint,
  geometryTotal,
  segmentLength,
  segmentPoint,
  startPointOf,
} from './math';

export function segmentAt(segment: Segment, t: number): GeometryPoint {
  if (segment.type === 'line') {
    return {
      x: segment.x0 + (segment.x1 - segment.x0) * t,
      y: segment.y0 + (segment.y1 - segment.y0) * t,
    };
  }
  if (segment.type === 'arc') return arcPoint(segment, t);
  return curvePoint(segment, t);
}
export function segmentRangeLength(segment: Segment, start: number, end: number): number {
  if (!(end > start)) return 0;
  if (segment.type === 'line') return segmentLength(segment) * (end - start);
  if (segment.type === 'arc') return arcLengthRange(segment, start, end);
  return curveLengthRange(segment, start, end);
}

export function segmentAngle(segment: Segment, distance: number, length: number): number {
  if (segment.type === 'line') {
    return (Math.atan2(segment.y1 - segment.y0, segment.x1 - segment.x0) * 180) / Math.PI;
  }
  var epsilon = Math.max(length * 1e-4, 1e-6);
  var before = segmentPoint(segment, Math.max(0, distance - epsilon), length);
  var after = segmentPoint(segment, Math.min(length, distance + epsilon), length);
  if (Math.hypot(after.x - before.x, after.y - before.y) < 1e-12) {
    var start = segmentPoint(segment, 0, length);
    var end = segmentPoint(segment, length, length);
    if (Math.hypot(end.x - start.x, end.y - start.y) < 1e-12) return 0;
    return (Math.atan2(end.y - start.y, end.x - start.x) * 180) / Math.PI;
  }
  return (Math.atan2(after.y - before.y, after.x - before.x) * 180) / Math.PI;
}
export function geometryPointAt(
  geometry: PathGeometry | null | undefined,
  fraction: unknown,
): { x: number; y: number; angle: number } | null {
  if (geometry === null || geometry === undefined) return null;
  var start = startPointOf(geometry);
  if (start === null) return null;
  var total = geometryTotal(geometry);
  var amount = Number(fraction);
  if (!Number.isFinite(amount)) amount = 0;
  if (!(total > 0)) return { x: start.x, y: start.y, angle: 0 };
  var target = Math.min(1, Math.max(0, amount)) * total;
  var remaining = target;
  var lastSegment: Segment | null = null;
  var lastLength = 0;
  var subpaths = geometry!.subpaths || [];
  for (var s = 0; s < subpaths.length; s++) {
    var segments = subpaths[s]!.segments || [];
    for (var index = 0; index < segments.length; index++) {
      var segment = segments[index]!;
      var length = segmentLength(segment);
      if (!(length > 0)) continue;
      lastSegment = segment;
      lastLength = length;
      if (remaining <= length + 1e-9) {
        var dist = Math.min(remaining, length);
        var point = segmentPoint(segment, dist, length);
        return { x: point.x, y: point.y, angle: segmentAngle(segment, dist, length) };
      }
      remaining -= length;
    }
  }
  if (lastSegment !== null) {
    var endPoint = segmentPoint(lastSegment, lastLength, lastLength);
    return {
      x: endPoint.x,
      y: endPoint.y,
      angle: segmentAngle(lastSegment, lastLength, lastLength),
    };
  }
  return { x: start.x, y: start.y, angle: 0 };
}
export function copyCommand(command: { type: string; values: number[] }): {
  type: string;
  values: number[];
} {
  return { type: command.type, values: command.values.slice() };
}
export function segmentCommandAtLength(
  element: SvgNode,
  distance: unknown,
): { type: string; values: number[] } | null {
  var amount = Number(distance);
  if (!Number.isFinite(amount)) {
    throw new TypeError('The distance must be a finite number.');
  }
  var data = element.getAttribute('d');
  if (data === null) return null;
  var geometry = zipHost.__zipSvgPathGeometry(data) as PathGeometry | null;
  if (geometry === null) return null;
  var commands = geometry.commands || [];
  if (commands.length === 0) return null;
  var DRAWING: Record<string, boolean> = {
    L: true,
    l: true,
    H: true,
    h: true,
    V: true,
    v: true,
    C: true,
    c: true,
    S: true,
    s: true,
    Q: true,
    q: true,
    T: true,
    t: true,
    A: true,
    a: true,
  };
  var segments: Segment[] = [];
  var subpaths = geometry.subpaths || [];
  for (var s = 0; s < subpaths.length; s++) {
    var list = subpaths[s]!.segments || [];
    for (var j = 0; j < list.length; j++) segments.push(list[j]!);
  }
  var drawingCount = 0;
  for (var index = 0; index < commands.length; index++) {
    if (DRAWING[commands[index]!.type] === true) drawingCount++;
  }
  var extra = segments.length - drawingCount;
  var owners: number[] = [];
  for (var index2 = 0; index2 < commands.length; index2++) {
    var letter = commands[index2]!.type;
    if (DRAWING[letter] === true) {
      owners.push(index2);
    } else if ((letter === 'Z' || letter === 'z') && extra > 0) {
      owners.push(index2);
      extra--;
    }
  }
  if (amount <= 0) return copyCommand(commands[0]!);
  var remaining = amount;
  for (var k = 0; k < segments.length; k++) {
    var length = segmentLength(segments[k]!);
    if (!(length > 0)) continue;
    if (remaining <= length || k === segments.length - 1) {
      var owner = k < owners.length ? owners[k]! : commands.length - 1;
      return copyCommand(commands[owner]!);
    }
    remaining -= length;
  }
  return copyCommand(commands[commands.length - 1]!);
}
