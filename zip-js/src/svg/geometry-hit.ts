// SVG hit testing: boxes, clips and intersection lists.

import type { Matrix, ShapeGeometry, SvgBox, SvgElement } from './geometry-types';
import {
  SVG_NS,
  boxOf,
  elementTransform,
  findById,
  isDisplayNone,
  parseUrlId,
  presentation,
  shapeGeometry,
  transformBox,
  unionTwo,
} from './geometry-api';
import { computeBox, computeShapeBox } from './geometry-boxes';
import { transformGeometry } from './geometry-transform';

function intersectBoxes(a: SvgBox | null | undefined, b: SvgBox | null | undefined): SvgBox | null {
  if (a === null || a === undefined || b === null || b === undefined) return null;
  var x = Math.max(a.x, b.x);
  var y = Math.max(a.y, b.y);
  var right = Math.min(a.x + a.width, b.x + b.width);
  var bottom = Math.min(a.y + a.height, b.y + b.height);
  if (right <= x || bottom <= y) return null;
  return boxOf(x, y, right - x, bottom - y);
}
function multiplyMatrix2(first: Matrix, second: Matrix): Matrix {
  return [
    first[0] * second[0] + first[2] * second[1],
    first[1] * second[0] + first[3] * second[1],
    first[0] * second[2] + first[2] * second[3],
    first[1] * second[2] + first[3] * second[3],
    first[0] * second[4] + first[2] * second[5] + first[4],
    first[1] * second[4] + first[3] * second[5] + first[5],
  ];
}
function lineIntersectsRect(x1: number, y1: number, x2: number, y2: number, rect: SvgBox): boolean {
  var t0 = 0,
    t1 = 1;
  var dx = x2 - x1,
    dy = y2 - y1;
  function clip(p: number, q: number): boolean {
    if (p === 0) return q >= 0;
    var r = q / p;
    if (p < 0) {
      if (r > t1) return false;
      if (r > t0) t0 = r;
    } else {
      if (r < t0) return false;
      if (r < t1) t1 = r;
    }
    return true;
  }
  return (
    clip(-dx, x1 - rect.x) &&
    clip(dx, rect.x + rect.width - x1) &&
    clip(-dy, y1 - rect.y) &&
    clip(dy, rect.y + rect.height - y1)
  );
}
function geometryIntersectsRect(geometry: ShapeGeometry | null | undefined, rect: SvgBox): boolean {
  if (geometry === null || geometry === undefined) return false;
  var subpaths = geometry.subpaths || [];
  for (var s = 0; s < subpaths.length; s++) {
    var segments = subpaths[s]!.segments || [];
    for (var i = 0; i < segments.length; i++) {
      var segment = segments[i]!;
      var steps = segment.type === 'line' ? 1 : 24;
      var prevX = segment.x0,
        prevY = segment.y0;
      for (var step = 1; step <= steps; step++) {
        var t = step / steps;
        var x: number, y: number;
        if (segment.type === 'line') {
          x = segment.x1;
          y = segment.y1;
        } else if (segment.type === 'arc') {
          var angle = segment.theta1 + segment.delta * t;
          var cosA = Math.cos(angle),
            sinA = Math.sin(angle);
          x = segment.cx + segment.rx * cosA * segment.cosPhi - segment.ry * sinA * segment.sinPhi;
          y = segment.cy + segment.rx * cosA * segment.sinPhi + segment.ry * sinA * segment.cosPhi;
        } else if (segment.type === 'quad') {
          var u = 1 - t;
          x = u * u * segment.x0 + 2 * u * t * segment.cx + t * t * segment.x1;
          y = u * u * segment.y0 + 2 * u * t * segment.cy + t * t * segment.y1;
        } else {
          var w = 1 - t;
          x =
            w * w * w * segment.x0 +
            3 * w * w * t * segment.c1x +
            3 * w * t * t * segment.c2x +
            t * t * t * segment.x1;
          y =
            w * w * w * segment.y0 +
            3 * w * w * t * segment.c1y +
            3 * w * t * t * segment.c2y +
            t * t * t * segment.y1;
        }
        if (lineIntersectsRect(prevX, prevY, x, y, rect)) return true;
        prevX = x;
        prevY = y;
      }
    }
  }
  return false;
}
function clipBoxOf(element: SvgElement): SvgBox | null {
  var clipPath = presentation(element, 'clip-path');
  if (clipPath === null || clipPath === undefined) return null;
  var text = String(clipPath).trim();
  if (text === '' || text.toLowerCase() === 'none') return null;
  var id = parseUrlId(text);
  if (id === null) return null;
  var node = findById(element, id);
  if (node === null || node === undefined) return null;
  var result: SvgBox | null = null;
  var children = node.children;
  if (children === null || children === undefined) return null;
  for (var i = 0; i < children.length; i++) {
    var child = children[i]!;
    if (child.namespaceURI !== SVG_NS || isDisplayNone(child)) continue;
    var box = computeShapeBox(child, {
      fill: true,
      stroke: false,
      markers: false,
      clipped: false,
    });
    if (box === null) continue;
    var matrix = elementTransform(child);
    if (matrix !== null) box = transformBox(box, matrix);
    result = unionTwo(result, box);
  }
  return result;
}
var TRANSPARENT: Record<string, boolean> = { none: true, transparent: true };
function elementIntersectsRect(element: SvgElement, rect: SvgBox, matrix: Matrix): boolean {
  if (element.namespaceURI !== SVG_NS) return false;
  var name = element.localName;
  if (isDisplayNone(element)) return false;
  if (
    name === 'defs' ||
    name === 'clipPath' ||
    name === 'mask' ||
    name === 'pattern' ||
    name === 'marker' ||
    name === 'linearGradient' ||
    name === 'radialGradient' ||
    name === 'filter' ||
    name === 'symbol' ||
    name === 'style' ||
    name === 'script'
  ) {
    return false;
  }
  var ownTransform = elementTransform(element);
  var childMatrix = ownTransform === null ? matrix : multiplyMatrix2(matrix, ownTransform);
  if (name === 'g' || name === 'svg' || name === 'a' || name === 'switch') {
    var children = element.children;
    if (children === null || children === undefined) return false;
    for (var c = 0; c < children.length; c++) {
      var child = children[c]!;
      if (child.namespaceURI !== SVG_NS) continue;
      if (isDisplayNone(child)) continue;
      if (elementIntersectsRect(child, rect, childMatrix)) return true;
    }
    return false;
  }
  var box = computeBox(
    element,
    { fill: true, stroke: false, markers: false, clipped: true },
    { useDepth: 0 },
  );
  if (box === null) return false;
  if (ownTransform !== null) box = transformBox(box, ownTransform);
  box = transformBox(box, matrix);
  var clipped = clipBoxOf(element);
  if (clipped !== null) {
    if (clipped.width * clipped.height <= 0) return false;
    box = intersectBoxes(box, clipped);
    if (box === null) return false;
  }
  var overlap = intersectBoxes(box, rect);
  if (overlap === null) return false;
  var fill = presentation(element, 'fill');
  var stroke = presentation(element, 'stroke');
  var fillNone = fill !== null && TRANSPARENT[String(fill).trim().toLowerCase()] === true;
  var strokeNone =
    stroke === null ||
    stroke === undefined ||
    TRANSPARENT[String(stroke).trim().toLowerCase()] === true;
  if (fillNone && strokeNone) return false;
  if (
    (name === 'path' || name === 'line' || name === 'polyline' || name === 'polygon') &&
    fillNone
  ) {
    var geometry = shapeGeometry(element);
    if (geometry === null) return false;
    if (ownTransform !== null) geometry = transformGeometry(geometry, ownTransform);
    if (
      matrix[0] !== 1 ||
      matrix[1] !== 0 ||
      matrix[2] !== 0 ||
      matrix[3] !== 1 ||
      matrix[4] !== 0 ||
      matrix[5] !== 0
    ) {
      geometry = transformGeometry(geometry, matrix);
    }
    return geometryIntersectsRect(geometry, rect);
  }
  return true;
}
export function checkNodeIntersection(element: SvgElement, rect: SvgBox, matrix: Matrix): boolean {
  if (element.namespaceURI !== SVG_NS) return false;
  var name = element.localName;
  if (isDisplayNone(element)) return false;
  var ownTransform = elementTransform(element);
  var childMatrix = ownTransform === null ? matrix : multiplyMatrix2(matrix, ownTransform);
  if (name === 'g' || name === 'svg' || name === 'a' || name === 'switch') {
    var children = element.children;
    if (children === null || children === undefined) return false;
    var rendered = 0;
    for (var c = 0; c < children.length; c++) {
      var child = children[c]!;
      if (child.namespaceURI !== SVG_NS) continue;
      if (isDisplayNone(child)) continue;
      if (
        child.localName === 'defs' ||
        child.localName === 'clipPath' ||
        child.localName === 'mask' ||
        child.localName === 'style' ||
        child.localName === 'script'
      )
        continue;
      rendered++;
      if (!checkNodeIntersection(child, rect, childMatrix)) return false;
    }
    return rendered > 0;
  }
  var box = computeBox(
    element,
    { fill: true, stroke: false, markers: false, clipped: true },
    { useDepth: 0 },
  );
  if (box === null) return false;
  if (ownTransform !== null) box = transformBox(box, ownTransform);
  box = transformBox(box, matrix);
  return intersectBoxes(box, rect) !== null;
}
export function rectOf(value: unknown): SvgBox | null {
  if (value === null || value === undefined) return null;
  return {
    x: Number((value as { x?: unknown }).x) || 0,
    y: Number((value as { y?: unknown }).y) || 0,
    width: Number((value as { width?: unknown }).width) || 0,
    height: Number((value as { height?: unknown }).height) || 0,
  };
}
function collectIntersections(
  node: SvgElement | null | undefined,
  rect: SvgBox,
  matrix: Matrix,
  reference: SvgElement,
  result: SvgElement[],
): void {
  if (node === null || node === undefined || node.namespaceURI !== SVG_NS) return;
  var name = node.localName;
  if (
    name === 'defs' ||
    name === 'clipPath' ||
    name === 'mask' ||
    name === 'pattern' ||
    name === 'marker' ||
    name === 'linearGradient' ||
    name === 'radialGradient' ||
    name === 'filter' ||
    name === 'symbol' ||
    name === 'style' ||
    name === 'script'
  ) {
    return;
  }
  if (isDisplayNone(node)) return;
  var ownTransform = elementTransform(node);
  var childMatrix = ownTransform === null ? matrix : multiplyMatrix2(matrix, ownTransform);
  var isContainer = name === 'g' || name === 'svg' || name === 'a' || name === 'switch';
  if (!isContainer && node !== reference) {
    var pointerEvents = presentation(node, 'pointer-events');
    if (
      pointerEvents !== null &&
      pointerEvents !== undefined &&
      String(pointerEvents).trim().toLowerCase() === 'none'
    ) {
      return;
    }
    if (elementIntersectsRect(node, rect, matrix)) result.push(node);
  }
  if (!isContainer && name !== 'use') return;
  var children = node.children;
  if (children === null || children === undefined) return;
  for (var i = 0; i < children.length; i++) {
    var child = children[i]!;
    if (child.namespaceURI !== SVG_NS) continue;
    collectIntersections(child, rect, childMatrix, reference, result);
  }
}
export function getIntersectionList(
  svg: SvgElement,
  rect: unknown,
  referenceElement: SvgElement | null | undefined,
): SvgElement[] {
  var query = rectOf(rect);
  if (query === null) return [];
  var root = referenceElement === null || referenceElement === undefined ? svg : referenceElement;
  if (root === null || root === undefined) return [];
  var result: SvgElement[] = [];
  collectIntersections(root, query, [1, 0, 0, 1, 0, 0], root, result);
  return result;
}
