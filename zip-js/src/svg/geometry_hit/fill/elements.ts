import { host as zipHost } from 'zip:host';
import type { Box, HitElement, Matrix, Point } from './types';
import { API, SVG_NS, presentation } from './state';
import { pointInFillGeometry } from './geometry';

export var HTML_NS = 'http://www.w3.org/1999/xhtml';
export var SKIP_HIT: Record<string, boolean> = {
  defs: true,
  symbol: true,
  clipPath: true,
  mask: true,
  marker: true,
  pattern: true,
  linearGradient: true,
  radialGradient: true,
  filter: true,
  style: true,
  script: true,
  title: true,
  desc: true,
  metadata: true,
  view: true,
  foreignObject: true,
  switch: true,
};

export function styleOf(element: Element, name: string, fallback: string): string {
  var value: string | null | undefined = '';
  var hitStyles = zipHost.__zipSvgHitStyles;
  if (hitStyles instanceof Map) {
    var snapshot = hitStyles.get(element);
    if (snapshot === undefined) {
      snapshot =
        typeof zipHost.__zipSvgStyleSnapshot === 'function'
          ? zipHost.__zipSvgStyleSnapshot(element)
          : typeof zipHost.__zipComputedSnapshot === 'function'
            ? zipHost.__zipComputedSnapshot(element)
            : null;
      if (snapshot !== null) hitStyles.set(element, snapshot);
    }
    if (snapshot !== null) {
      var snapValue = snapshot[name];
      if (snapValue !== undefined && snapValue !== null) value = String(snapValue);
    }
  } else if (typeof API.styleValue === 'function') {
    try {
      value = API.styleValue(element, name);
    } catch (error) {
      value = '';
    }
  }
  if (value === null || value === undefined || value === '') {
    value = presentation(element, name);
  }
  if (value === null || value === undefined) return fallback;
  var text = String(value).replace(/^\s+|\s+$/g, '');
  return text === '' ? fallback : text;
}
export function isNonePaint(value: unknown): boolean {
  return (
    value === null ||
    value === undefined ||
    String(value)
      .replace(/^\s+|\s+$/g, '')
      .toLowerCase() === 'none'
  );
}
export function isDisplayed(element: Element): boolean {
  if (styleOf(element, 'display', 'inline').toLowerCase() === 'none') return false;
  return !API.isDisplayNone(element);
}
export function invertScreen(matrix: Matrix): Matrix | null {
  var determinant = matrix[0] * matrix[3] - matrix[1] * matrix[2];
  if (!(Math.abs(determinant) > 1e-18)) return null;
  return [
    matrix[3] / determinant,
    -matrix[1] / determinant,
    -matrix[2] / determinant,
    matrix[0] / determinant,
    (matrix[2] * matrix[5] - matrix[3] * matrix[4]) / determinant,
    (matrix[1] * matrix[4] - matrix[0] * matrix[5]) / determinant,
  ];
}
export function applyInverse(inverse: Matrix, x: number, y: number): Point {
  return {
    x: inverse[0] * x + inverse[2] * y + inverse[4],
    y: inverse[1] * x + inverse[3] * y + inverse[5],
  };
}
export function localPointOf(
  element: Element,
  clientX: number,
  clientY: number,
  boxes: unknown,
): Point | null {
  if (typeof API.screenMatrixFor !== 'function') return null;
  var matrix = API.screenMatrixFor(element, boxes);
  if (matrix === null || matrix === undefined) return null;
  var inverse = invertScreen(matrix);
  if (inverse === null) return null;
  return applyInverse(inverse, clientX, clientY);
}
export function pointInBox(point: Point, box: Box | null | undefined): boolean {
  if (box === null || box === undefined) return false;
  var x = Number(box.x),
    y = Number(box.y);
  var width = Number(box.width),
    height = Number(box.height);
  if (
    !Number.isFinite(x) ||
    !Number.isFinite(y) ||
    !Number.isFinite(width) ||
    !Number.isFinite(height)
  )
    return false;
  return point.x >= x && point.x <= x + width && point.y >= y && point.y <= y + height;
}
export function localBBox(element: HitElement): Box | null {
  var name = element.localName;
  if (name === 'text' || name === 'tspan') {
    if (typeof zipHost.__zipSvgTextBox === 'function') {
      return zipHost.__zipSvgTextBox(element) as Box | null;
    }
    return null;
  }
  if (typeof element.getBBox === 'function') {
    try {
      var box = element.getBBox();
      if (box !== null && box !== undefined && Number.isFinite(box.width)) return box;
    } catch (error) {}
  }
  return null;
}
export function transformPointByMatrix(matrix: unknown, point: Point): Point {
  if (matrix === null || matrix === undefined) return point;
  if (Array.isArray(matrix)) {
    return {
      x: matrix[0] * point.x + matrix[2] * point.y + matrix[4],
      y: matrix[1] * point.x + matrix[3] * point.y + matrix[5],
    };
  }
  return {
    x:
      (matrix as { a: number; c: number; e: number }).a * point.x +
      (matrix as { a: number; c: number; e: number }).c * point.y +
      (matrix as { a: number; c: number; e: number }).e,
    y:
      (matrix as { b: number; d: number; f: number }).b * point.x +
      (matrix as { b: number; d: number; f: number }).d * point.y +
      (matrix as { b: number; d: number; f: number }).f,
  };
}
export function inverseTransformPoint(element: Element, point: Point): Point {
  var matrix = API.elementTransform(element);
  if (matrix === null || matrix === undefined) return point;
  var inverse = invertScreen(matrix);
  return inverse === null ? point : applyInverse(inverse, point.x, point.y);
}
export function clipContainsPoint(clipElement: Element, point: Point, element: Element): boolean {
  var units = clipElement.getAttribute('clipPathUnits');
  var local = point;
  if (units === 'objectBoundingBox') {
    var bbox = localBBox(element);
    if (bbox === null || !(bbox.width > 0) || !(bbox.height > 0)) return false;
    local = { x: (local.x - bbox.x) / bbox.width, y: (local.y - bbox.y) / bbox.height };
  }
  local = inverseTransformPoint(clipElement, local);
  var children = clipElement.children;
  if (children === null || children === undefined) return false;
  for (var index = 0; index < children.length; index++) {
    var child = children[index]!;
    if (child.namespaceURI !== SVG_NS || !isDisplayed(child)) continue;
    var name = child.localName;
    if (name === 'g') {
      if (clipContainsPoint(child, local, element)) return true;
      continue;
    }
    if (name === 'use') continue;
    var geometry = API.shapeGeometry(child);
    if (geometry === null) continue;
    var childPoint = inverseTransformPoint(child, local);
    var rule = styleOf(child, 'clip-rule', 'nonzero');
    if (pointInFillGeometry(geometry, rule, childPoint)) return true;
  }
  return false;
}
export function clipAllows(element: Element, localPoint: Point): boolean {
  var value = styleOf(element, 'clip-path', 'none');
  if (value === null || value === undefined || /^none$/i.test(String(value).trim())) {
    return true;
  }
  var id = API.parseUrlId(value);
  if (id === null) return true;
  var target = API.findById(element, id);
  if (target === null || target === undefined) return true;
  if (target.localName !== 'clipPath') return true;
  return clipContainsPoint(target, localPoint, element);
}

export function pointerEventsOf(element: Element): string {
  return styleOf(element, 'pointer-events', 'auto').toLowerCase();
}
export function paintedAreas(element: Element, inFill: boolean, inStroke: boolean): boolean {
  var pointerEvents = pointerEventsOf(element);
  if (pointerEvents === 'none') return false;
  var visible = styleOf(element, 'visibility', 'visible').toLowerCase() === 'visible';
  var fillPainted = !isNonePaint(styleOf(element, 'fill', 'black'));
  var strokePainted = !isNonePaint(styleOf(element, 'stroke', 'none'));
  switch (pointerEvents) {
    case 'auto':
    case 'visiblepainted':
      return visible && ((inFill && fillPainted) || (inStroke && strokePainted));
    case 'visiblefill':
      return visible && inFill;
    case 'visiblestroke':
      return visible && inStroke;
    case 'visible':
      return visible && (inFill || inStroke);
    case 'painted':
      return (inFill && fillPainted) || (inStroke && strokePainted);
    case 'fill':
      return inFill;
    case 'stroke':
      return inStroke;
    case 'all':
      return inFill || inStroke;
    default:
      return false;
  }
}
export function ancestorDisplayNone(element: Element, stop: Element | null | undefined): boolean {
  var node: Element | null | undefined = element;
  while (node !== null && node !== undefined && node.nodeType === 1) {
    if (!isDisplayed(node)) return true;
    if (node === stop) break;
    node = node.parentNode as Element | null;
  }
  return false;
}
export function hitBoundingBox(
  element: Element,
  clientX: number,
  clientY: number,
  boxes: unknown,
): boolean {
  if (ancestorDisplayNone(element, null)) return false;
  var box = localBBox(element);
  if (box === null || box === undefined) return false;
  var local = localPointOf(element, clientX, clientY, boxes);
  if (local === null) return false;
  return pointInBox(local, box);
}
export function hitShape(
  element: Element,
  clientX: number,
  clientY: number,
  boxes: unknown,
): boolean {
  if (ancestorDisplayNone(element, null)) return false;
  var pointerEvents = pointerEventsOf(element);
  if (pointerEvents === 'none') return false;
  if (pointerEvents === 'bounding-box') {
    return hitBoundingBox(element, clientX, clientY, boxes);
  }
  var local = localPointOf(element, clientX, clientY, boxes);
  if (local === null) return false;
  if (!clipAllows(element, local)) return false;
  var name = element.localName;
  if (name === 'image') {
    var imageBox = localBBox(element);
    if (!pointInBox(local, imageBox)) return false;
    var imageVisible = styleOf(element, 'visibility', 'visible').toLowerCase() === 'visible';
    if (
      pointerEvents === 'auto' ||
      pointerEvents === 'visiblepainted' ||
      pointerEvents === 'visible' ||
      pointerEvents === 'visiblefill' ||
      pointerEvents === 'visiblestroke'
    ) {
      return imageVisible;
    }
    return (
      pointerEvents === 'painted' ||
      pointerEvents === 'fill' ||
      pointerEvents === 'stroke' ||
      pointerEvents === 'all'
    );
  }
  var geometry = API.shapeGeometry(element);
  if (geometry === null) return false;
  var fillRule = styleOf(element, 'fill-rule', 'nonzero');
  var inFill = pointInFillGeometry(geometry, fillRule, local);
  var inStroke = false;
  if (
    !inFill ||
    pointerEvents === 'stroke' ||
    pointerEvents === 'visiblestroke' ||
    pointerEvents === 'all' ||
    pointerEvents === 'visible' ||
    pointerEvents === 'visiblepainted' ||
    pointerEvents === 'painted' ||
    pointerEvents === 'auto'
  ) {
    if (typeof API.pointInStrokeArea === 'function') {
      inStroke = API.pointInStrokeArea(element, local);
    }
  }
  return paintedAreas(element, inFill, inStroke);
}
