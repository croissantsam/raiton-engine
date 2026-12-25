import type { Box, Point, Segment, ShapeGeometry, Subpath } from './types';
import { API, GEOMETRY, presentation, styleValue } from './state';

export function supported(element: Element): boolean {
  return GEOMETRY[element.localName] === true;
}
export function property(element: Element, name: string, fallback: string): string {
  var value = styleValue(element, name);
  if (!value) value = presentation(element, name);
  if (value === null || value === undefined) return fallback;
  var text = String(value).replace(/^\s+|\s+$/g, '');
  return text === '' ? fallback : text;
}
export function readPoint(value: unknown): Point | null {
  if (value === null || value === undefined) return { x: 0, y: 0 };
  var x = (value as { x?: unknown }).x === undefined ? 0 : Number((value as { x?: unknown }).x);
  var y = (value as { y?: unknown }).y === undefined ? 0 : Number((value as { y?: unknown }).y);
  if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
  return { x: x, y: y };
}
export function boxTolerance(box: Box | null | undefined): number {
  if (!box) return 1e-7;
  var extent = Math.max(Math.abs(box.width), Math.abs(box.height));
  var offset = Math.max(Math.abs(box.x), Math.abs(box.y));
  return 1e-7 * Math.max(1, extent) + 1e-12 * offset;
}

export function quadAt(segment: Segment, t: number): Point {
  var u = 1 - t;
  return {
    x: u * u * segment.x0 + 2 * u * t * segment.cx + t * t * segment.x1,
    y: u * u * segment.y0 + 2 * u * t * segment.cy + t * t * segment.y1,
  };
}
export function cubicAt(segment: Segment, t: number): Point {
  var u = 1 - t;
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
export function arcAt(segment: Segment, t: number): Point {
  var angle = segment.theta1 + segment.delta * t;
  var cosA = Math.cos(angle),
    sinA = Math.sin(angle);
  return {
    x: segment.cx + segment.rx * cosA * segment.cosPhi - segment.ry * sinA * segment.sinPhi,
    y: segment.cy + segment.rx * cosA * segment.sinPhi + segment.ry * sinA * segment.cosPhi,
  };
}

export function flattenSubpath(subpath: Subpath): Point[] | null {
  var segments = subpath.segments || [];
  if (segments.length === 0) return null;
  var points: Point[] = [{ x: segments[0]!.x0, y: segments[0]!.y0 }];
  for (var index = 0; index < segments.length; index++) {
    var segment = segments[index]!;
    if (segment.type === 'line') {
      points.push({ x: segment.x1, y: segment.y1 });
      continue;
    }
    var count =
      segment.type === 'quad'
        ? 16
        : segment.type === 'cubic'
          ? 24
          : Math.max(4, Math.ceil(Math.abs(segment.delta) / (Math.PI / 32)));
    for (var step = 1; step <= count; step++) {
      var t = step / count;
      var point =
        segment.type === 'arc'
          ? arcAt(segment, t)
          : segment.type === 'quad'
            ? quadAt(segment, t)
            : cubicAt(segment, t);
      points.push(point);
    }
  }
  var first = points[0]!;
  var last = points[points.length - 1]!;
  if (last.x !== first.x || last.y !== first.y) {
    points.push({ x: first.x, y: first.y });
  }
  return points.length >= 4 ? points : null;
}
export function polygonHasArea(points: Point[]): boolean {
  var area = 0;
  var minX = points[0]!.x,
    maxX = minX;
  var minY = points[0]!.y,
    maxY = minY;
  for (var index = 0; index < points.length - 1; index++) {
    var first = points[index]!,
      second = points[index + 1]!;
    if (first.x < minX) minX = first.x;
    if (first.x > maxX) maxX = first.x;
    if (first.y < minY) minY = first.y;
    if (first.y > maxY) maxY = first.y;
    area += first.x * second.y - second.x * first.y;
  }
  var extent = Math.max(maxX - minX, maxY - minY);
  return extent > 0 && Math.abs(area / 2) > 1e-12 * extent * extent;
}
export function pointSegmentDistanceSquared(point: Point, first: Point, second: Point): number {
  var dx = second.x - first.x,
    dy = second.y - first.y;
  var length = dx * dx + dy * dy;
  var t = length > 0 ? ((point.x - first.x) * dx + (point.y - first.y) * dy) / length : 0;
  t = Math.min(1, Math.max(0, t));
  var x = first.x + dx * t,
    y = first.y + dy * t;
  var ex = point.x - x,
    ey = point.y - y;
  return ex * ex + ey * ey;
}
export function onPolygonEdge(points: Point[], point: Point, tolerance: number): boolean {
  var limit = tolerance * tolerance;
  for (var index = 0; index < points.length - 1; index++) {
    if (pointSegmentDistanceSquared(point, points[index]!, points[index + 1]!) <= limit) {
      return true;
    }
  }
  return false;
}
export function addFillCrossing(
  points: Point[],
  point: Point,
  state: { winding: number; crossings: number },
): void {
  for (var index = 0; index < points.length - 1; index++) {
    var x0 = points[index]!.x,
      y0 = points[index]!.y;
    var x1 = points[index + 1]!.x,
      y1 = points[index + 1]!.y;
    var cross = (x1 - x0) * (point.y - y0) - (point.x - x0) * (y1 - y0);
    if (y0 <= point.y) {
      if (y1 > point.y && cross > 0) state.winding++;
    } else if (y1 <= point.y && cross < 0) {
      state.winding--;
    }
    if (y0 > point.y !== y1 > point.y) {
      var intersection = x0 + ((point.y - y0) * (x1 - x0)) / (y1 - y0);
      if (point.x < intersection) state.crossings++;
    }
  }
}
export function pointInFillGeometry(geometry: ShapeGeometry, rule: string, point: Point): boolean {
  var subpaths = geometry.subpaths || [];
  var polygons: Point[][] = [];
  for (var index = 0; index < subpaths.length; index++) {
    var polygon = flattenSubpath(subpaths[index]!);
    if (polygon !== null && polygonHasArea(polygon)) {
      polygons.push(polygon);
    }
  }
  if (polygons.length === 0) return false;
  var tolerance = boxTolerance(geometry.box);
  for (var edgeIndex = 0; edgeIndex < polygons.length; edgeIndex++) {
    if (onPolygonEdge(polygons[edgeIndex]!, point, tolerance)) return true;
  }
  var state = { winding: 0, crossings: 0 };
  for (var polyIndex = 0; polyIndex < polygons.length; polyIndex++) {
    addFillCrossing(polygons[polyIndex]!, point, state);
  }
  if (rule.toLowerCase() === 'evenodd') return state.crossings % 2 === 1;
  return state.winding !== 0;
}

API.hitSupported = supported;
API.hitProperty = property;
API.hitReadPoint = readPoint;
API.hitPointSegmentDistanceSquared = pointSegmentDistanceSquared;
API.installMethod('isPointInFill', supported, function (this: Element, value: unknown) {
  var point = readPoint(value);
  if (point === null) return false;
  var geometry = API.shapeGeometry(this);
  if (geometry === null) return false;
  var rule = property(this, 'fill-rule', 'nonzero');
  return pointInFillGeometry(geometry, rule, point);
});
