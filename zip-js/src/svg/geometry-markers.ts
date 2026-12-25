// Marker content, instances and boxes of SVG geometry.

import type { Matrix, Point, SvgBox, SvgElement } from './geometry-types';
import {
  NUMBER,
  SVG_NS,
  attrLength,
  boxOf,
  isDisplayNone,
  shapeFillBox,
  elementTransform,
  findById,
  parseNumberText,
  parseNumbers,
  parseUrlId,
  presentation,
  shapeGeometry,
  transformBox,
  unionTwo,
} from './geometry-api';

export function markerContentBox(marker: SvgElement): SvgBox | null {
  var children = marker.children;
  if (children === null || children === undefined) return null;
  var result: SvgBox | null = null;
  for (var index = 0; index < children.length; index++) {
    var child = children[index]!;
    if (child.namespaceURI !== SVG_NS) continue;
    if (isDisplayNone(child)) continue;
    var box = shapeFillBox(child);
    if (box === null) continue;
    var matrix = elementTransform(child);
    if (matrix !== null) box = transformBox(box, matrix);
    result = unionTwo(result, box);
  }
  return result;
}
export function markerInstanceBox(
  marker: SvgElement,
  anchor: Point,
  strokeWidth: number,
): SvgBox | null {
  var content = markerContentBox(marker);
  if (content === null) return null;
  var markerWidth = attrLength(marker, 'markerWidth', 3);
  var markerHeight = attrLength(marker, 'markerHeight', 3);
  var units = marker.getAttribute('markerUnits');
  var unitScale = units === 'userSpaceOnUse' ? 1 : strokeWidth;
  var viewportWidth = markerWidth * unitScale;
  var viewportHeight = markerHeight * unitScale;
  if (!(viewportWidth > 0) || !(viewportHeight > 0)) return null;
  var refX = attrLength(marker, 'refX', 0);
  var refY = attrLength(marker, 'refY', 0);
  var sx = 1,
    sy = 1,
    tx = 0,
    ty = 0;
  var viewBox = marker.getAttribute('viewBox');
  if (viewBox !== null && viewBox !== undefined) {
    var values = parseNumbers(viewBox);
    if (values.length >= 4 && values[2]! > 0 && values[3]! > 0) {
      var aspect = marker.getAttribute('preserveAspectRatio') || 'xMidYMid meet';
      var scaleX = viewportWidth / values[2]!;
      var scaleY = viewportHeight / values[3]!;
      if (/none/i.test(aspect)) {
        sx = scaleX;
        sy = scaleY;
      } else {
        sx = sy = Math.min(scaleX, scaleY);
      }
      var align = 'xMidYMid';
      if (!/^\s*defer\b/i.test(aspect)) align = aspect.trim().split(/\s+/)[0] || 'xMidYMid';
      var alignX = /^xMin/i.test(align)
        ? 0
        : /^xMax/i.test(align)
          ? viewportWidth - values[2]! * sx
          : (viewportWidth - values[2]! * sx) / 2;
      var alignY = /YMin/i.test(align)
        ? 0
        : /YMax/i.test(align)
          ? viewportHeight - values[3]! * sy
          : (viewportHeight - values[3]! * sy) / 2;
      tx = alignX - values[0]! * sx;
      ty = alignY - values[1]! * sy;
    }
  }
  var mappedX = tx + content.x * sx;
  var mappedY = ty + content.y * sy;
  var refMapX = tx + refX * sx;
  var refMapY = ty + refY * sy;
  var box = boxOf(
    anchor.x + mappedX - refMapX,
    anchor.y + mappedY - refMapY,
    content.width * sx,
    content.height * sy,
  );
  var orient = marker.getAttribute('orient');
  if (orient !== null && orient !== undefined) {
    var text = String(orient).trim();
    if (NUMBER.test(text)) {
      var angle = parseNumberText(text);
      if (angle !== null && angle !== 0) {
        var radians = (angle * Math.PI) / 180;
        var cos = Math.cos(radians),
          sin = Math.sin(radians);
        var matrix: Matrix = [
          cos,
          sin,
          -sin,
          cos,
          anchor.x - cos * anchor.x + sin * anchor.y,
          anchor.y - sin * anchor.x - cos * anchor.y,
        ];
        return transformBox(box, matrix);
      }
    }
  }
  return box;
}
export function markerBoxFor(
  element: SvgElement,
  fillBox: SvgBox | null | undefined,
): SvgBox | null {
  var name = element.localName;
  if (name !== 'line' && name !== 'polyline' && name !== 'polygon' && name !== 'path') {
    return null;
  }
  var startValue = presentation(element, 'marker-start');
  var midValue = presentation(element, 'marker-mid');
  var endValue = presentation(element, 'marker-end');
  function empty(value: unknown) {
    return value === null || value === undefined || /^\s*none\s*$/i.test(String(value));
  }
  if (empty(startValue) && empty(midValue) && empty(endValue)) return null;
  var geometry = shapeGeometry(element);
  if (geometry === null || geometry === undefined) return null;
  var strokeWidth = parseNumberText(presentation(element, 'stroke-width'));
  if (strokeWidth === null || !(strokeWidth > 0)) strokeWidth = 1;
  var markers: Array<SvgBox | null> = [];
  function resolve(value: unknown): SvgElement | null {
    if (empty(value)) return null;
    var id = parseUrlId(value);
    if (id === null) return null;
    var node = findById(element, id);
    if (node === null || node === undefined || node.localName !== 'marker') return null;
    return node;
  }
  var startMarker = resolve(startValue);
  var midMarker = resolve(midValue);
  var endMarker = resolve(endValue);
  var subpaths = geometry.subpaths || [];
  for (var si = 0; si < subpaths.length; si++) {
    var subpath = subpaths[si]!;
    if (subpath.segments.length === 0 || subpath.points.length < 2) continue;
    var points = subpath.points;
    if (startMarker !== null) {
      markers.push(markerInstanceBox(startMarker, points[0]!, strokeWidth));
    }
    if (midMarker !== null) {
      for (var pi = 1; pi < points.length - 1; pi++) {
        markers.push(markerInstanceBox(midMarker, points[pi]!, strokeWidth));
      }
    }
    if (endMarker !== null) {
      markers.push(markerInstanceBox(endMarker, points[points.length - 1]!, strokeWidth));
    }
  }
  var result: SvgBox | null = null;
  for (var index = 0; index < markers.length; index++) {
    result = unionTwo(result, markers[index]);
  }
  if (result === null) return null;
  return fillBox === null || fillBox === undefined ? result : unionTwo(fillBox, result);
}
