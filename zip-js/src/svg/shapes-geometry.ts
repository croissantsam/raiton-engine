// SVG basic shapes: geometry, points and fill boxes.

import { host as zipHost } from 'zip:host';
import type { Box, Point, ShapeElement, ShapeGeometry, TransformScale } from './shapes-types';
import { boxOf, presentationLength, scaleBox, viewportSize } from './shapes-core';
import { ellipseRadii, pathData } from './shapes-path';

export function rectGeometry(x: number, y: number, width: number, height: number): ShapeGeometry {
  return {
    box: boxOf(x, y, width, height),
    point: { x: x, y: y },
    subpaths: [
      {
        points: [
          { x: x, y: y },
          { x: x + width, y: y },
          { x: x + width, y: y + height },
          { x: x, y: y + height },
          { x: x, y: y },
        ],
        segments: [
          { type: 'line', x0: x, y0: y, x1: x + width, y1: y },
          { type: 'line', x0: x + width, y0: y, x1: x + width, y1: y + height },
          { type: 'line', x0: x + width, y0: y + height, x1: x, y1: y + height },
          { type: 'line', x0: x, y0: y + height, x1: x, y1: y },
        ],
        closed: true,
      },
    ],
  };
}
export function ellipseGeometry(cx: number, cy: number, rx: number, ry: number): ShapeGeometry {
  var segment = {
    type: 'arc',
    cx: cx,
    cy: cy,
    rx: rx,
    ry: ry,
    phi: 0,
    cosPhi: 1,
    sinPhi: 0,
    theta1: 0,
    delta: 2 * Math.PI,
    x0: cx + rx,
    y0: cy,
    x1: cx + rx,
    y1: cy,
  };
  return {
    box: boxOf(cx - rx, cy - ry, 2 * rx, 2 * ry),
    point: { x: cx + rx, y: cy },
    subpaths: [
      {
        points: [
          { x: cx + rx, y: cy },
          { x: cx + rx, y: cy },
        ],
        segments: [segment],
        closed: true,
      },
    ],
  };
}

export function pointsOf(element: ShapeElement): Point[] {
  try {
    var list = element.points!;
    var count = list.numberOfItems;
    var points: Point[] = [];
    for (var index = 0; index < count; index++) {
      var item = list.getItem(index);
      points.push({ x: item.x, y: item.y });
    }
    return points;
  } catch (error) {
    return [];
  }
}
export function shapeGeometry(element: ShapeElement): ShapeGeometry | null {
  var name = element.localName;
  if (name === 'line') {
    return zipHost.__zipSvgLineGeometry(
      presentationLength(element, 'x1', 0),
      presentationLength(element, 'y1', 0),
      presentationLength(element, 'x2', 0),
      presentationLength(element, 'y2', 0),
    ) as ShapeGeometry | null;
  }
  if (name === 'polyline' || name === 'polygon') {
    return zipHost.__zipSvgPolyGeometry(
      pointsOf(element),
      name === 'polygon',
    ) as ShapeGeometry | null;
  }
  if (name === 'path')
    return zipHost.__zipSvgPathGeometry(pathData(element)) as ShapeGeometry | null;
  if (name === 'rect') {
    var viewport = viewportSize(element);
    var x = presentationLength(element, 'x', 0, viewport.width);
    var y = presentationLength(element, 'y', 0, viewport.height);
    var width = presentationLength(element, 'width', 0, viewport.width);
    var height = presentationLength(element, 'height', 0, viewport.height);
    if (!(width > 0) || !(height > 0)) return null;
    var radii = ellipseRadii(element);
    if (radii !== null) {
      var rx = Math.min(radii.rx, width / 2);
      var ry = Math.min(radii.ry, height / 2);
      if (rx > 0 && ry > 0) {
        var data =
          'M ' +
          (x + rx) +
          ' ' +
          y +
          ' H ' +
          (x + width - rx) +
          ' A ' +
          rx +
          ' ' +
          ry +
          ' 0 0 1 ' +
          (x + width) +
          ' ' +
          (y + ry) +
          ' V ' +
          (y + height - ry) +
          ' A ' +
          rx +
          ' ' +
          ry +
          ' 0 0 1 ' +
          (x + width - rx) +
          ' ' +
          (y + height) +
          ' H ' +
          (x + rx) +
          ' A ' +
          rx +
          ' ' +
          ry +
          ' 0 0 1 ' +
          x +
          ' ' +
          (y + height - ry) +
          ' V ' +
          (y + ry) +
          ' A ' +
          rx +
          ' ' +
          ry +
          ' 0 0 1 ' +
          (x + rx) +
          ' ' +
          y +
          ' Z';
        var rounded = zipHost.__zipSvgPathGeometry(data) as ShapeGeometry | null;
        if (rounded !== null) return rounded;
      }
    }
    return rectGeometry(x, y, width, height);
  }
  if (name === 'circle') {
    var cx = presentationLength(element, 'cx', 0);
    var cy = presentationLength(element, 'cy', 0);
    var r = presentationLength(element, 'r', 0);
    if (!(r > 0)) return null;
    return ellipseGeometry(cx, cy, r, r);
  }
  if (name === 'ellipse') {
    var radii = ellipseRadii(element);
    if (radii === null) return null;
    return ellipseGeometry(
      presentationLength(element, 'cx', 0),
      presentationLength(element, 'cy', 0),
      radii.rx,
      radii.ry,
    );
  }
  return null;
}
export function shapeFillBox(element: ShapeElement, scale?: TransformScale | null): Box | null {
  var sx = scale ? scale.sx : 1;
  var sy = scale ? scale.sy : 1;
  var ox = scale ? scale.ox : 0;
  var oy = scale ? scale.oy : 0;
  var name = element.localName;
  if (name === 'rect') {
    var viewport = viewportSize(element);
    var x = ox + presentationLength(element, 'x', 0, viewport.width) * sx;
    var y = oy + presentationLength(element, 'y', 0, viewport.height) * sy;
    var width = presentationLength(element, 'width', 0, viewport.width) * sx;
    var height = presentationLength(element, 'height', 0, viewport.height) * sy;
    if (width <= 0 || height <= 0) return null;
    return boxOf(x, y, width, height);
  }
  if (name === 'circle') {
    var cx = ox + presentationLength(element, 'cx', 0) * sx;
    var cy = oy + presentationLength(element, 'cy', 0) * sy;
    var r = presentationLength(element, 'r', 0);
    if (r <= 0) return null;
    var rx = r * sx,
      ry = r * sy;
    return boxOf(cx - rx, cy - ry, 2 * rx, 2 * ry);
  }
  if (name === 'ellipse') {
    var ex = ox + presentationLength(element, 'cx', 0) * sx;
    var ey = oy + presentationLength(element, 'cy', 0) * sy;
    var radii = ellipseRadii(element);
    if (radii === null) return null;
    var erxScaled = radii.rx * sx,
      eryScaled = radii.ry * sy;
    return boxOf(ex - erxScaled, ey - eryScaled, 2 * erxScaled, 2 * eryScaled);
  }
  if (name === 'line') {
    var x1 = ox + presentationLength(element, 'x1', 0) * sx;
    var y1 = oy + presentationLength(element, 'y1', 0) * sy;
    var x2 = ox + presentationLength(element, 'x2', 0) * sx;
    var y2 = oy + presentationLength(element, 'y2', 0) * sy;
    return boxOf(Math.min(x1, x2), Math.min(y1, y2), Math.abs(x2 - x1), Math.abs(y2 - y1));
  }
  if (name === 'polyline' || name === 'polygon' || name === 'path') {
    var geometry = shapeGeometry(element) as { box: Box | null } | null;
    if (geometry === null || geometry.box === null) return null;
    return scaleBox(geometry.box, sx, sy, ox, oy);
  }
  return null;
}
