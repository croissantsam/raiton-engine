import { host as zipHost } from 'zip:host';
import type { Box, Point } from './types';
import { API, SVG_NS } from './state';
import { flattenSubpath, pointInFillGeometry, property, boxTolerance } from './geometry';
import {
  ancestorDisplayNone,
  clipAllows,
  hitBoundingBox,
  hitShape,
  isDisplayed,
  localBBox,
  localPointOf,
  paintedAreas,
  pointInBox,
  pointerEventsOf,
  styleOf,
} from './elements';

export function textOrderMap(root: Element): Map<Element, number> {
  var map = new Map<Element, number>();
  var index = 0;
  function walk(node: Element): void {
    if (node.nodeType === 1) {
      map.set(node, index++);
      var children = node.children;
      if (children !== null && children !== undefined) {
        for (var i = 0; i < children.length; i++) walk(children[i]!);
      }
    }
  }
  walk(root);
  return map;
}
export function textCandidateHit(
  element: Element | null | undefined,
  local: Point,
  order: Map<Element, number>,
  best: { element: Element; position: number } | null,
): { element: Element; position: number } | null {
  if (element === null || element === undefined || element.nodeType !== 1) return best;
  if (ancestorDisplayNone(element, null)) return best;
  var pointerEvents = pointerEventsOf(element);
  if (pointerEvents === 'none') return best;
  if (pointerEvents === 'bounding-box') return best;
  if (!paintedAreas(element, true, true)) return best;
  var position = order.has(element) ? order.get(element)! : 0;
  if (best === null || position >= best.position) {
    return { element: element, position: position };
  }
  return best;
}
export function hitTextElement(
  textElement: Element,
  clientX: number,
  clientY: number,
  boxes: unknown,
): Element | null {
  if (ancestorDisplayNone(textElement, null)) return null;
  var local = localPointOf(textElement, clientX, clientY, boxes);
  if (local === null) return null;
  var order = textOrderMap(textElement);
  var best: { element: Element; position: number } | null = null;
  function considerBBox(element: Element): void {
    if (ancestorDisplayNone(element, null)) return;
    if (pointerEventsOf(element) !== 'bounding-box') return;
    var box = localBBox(element);
    if (!pointInBox(local!, box)) return;
    var position = order.has(element) ? order.get(element)! : 0;
    if (best === null || position >= best.position) {
      best = { element: element, position: position };
    }
  }
  considerBBox(textElement);
  if (typeof textElement.querySelectorAll === 'function') {
    var descendants = textElement.querySelectorAll('tspan,a');
    for (var d = 0; d < descendants.length; d++) considerBBox(descendants[d]!);
  }
  var chars =
    typeof zipHost.__zipSvgTextChars === 'function'
      ? (zipHost.__zipSvgTextChars(textElement) as Array<{
          box: Box | null | undefined;
          run?: { element?: Element };
        }>)
      : [];
  for (var c = 0; c < chars.length; c++) {
    var glyph = chars[c]!;
    if (!pointInBox(local, glyph.box)) continue;
    var candidate = glyph.run && glyph.run.element ? glyph.run.element : textElement;
    best = textCandidateHit(candidate, local, order, best);
  }
  return best === null ? null : best.element;
}

export function borderRadiusAllows(
  element: Element,
  box: Box,
  clientX: number,
  clientY: number,
): boolean {
  var raw = styleOf(element, 'border-radius', '');
  if (!raw || raw === '0' || raw === '0px' || raw === '0%') return true;
  var first = raw.split('/')[0]!.trim().split(/\s+/)[0]!;
  if (!first || first === '0' || first === '0px' || first === '0%') return true;
  var value = parseFloat(first);
  if (!Number.isFinite(value) || value <= 0) return true;
  var isPercent = /%$/.test(first);
  var rx = isPercent ? (box.width * value) / 100 : value;
  var ry = isPercent ? (box.height * value) / 100 : value;
  if (!(rx > 0) || !(ry > 0)) return true;
  if (rx >= box.width / 2 && ry >= box.height / 2) {
    var cx = box.x + box.width / 2,
      cy = box.y + box.height / 2;
    var nx = (clientX - cx) / (box.width / 2);
    var ny = (clientY - cy) / (box.height / 2);
    return nx * nx + ny * ny <= 1.0000001;
  }
  var left = box.x,
    right = box.x + box.width;
  var top = box.y,
    bottom = box.y + box.height;
  var corners = [
    { x: left + rx, y: top + ry, ox: left, oy: top },
    { x: right - rx, y: top + ry, ox: right, oy: top },
    { x: left + rx, y: bottom - ry, ox: left, oy: bottom },
    { x: right - rx, y: bottom - ry, ox: right, oy: bottom },
  ];
  for (var i = 0; i < corners.length; i++) {
    var corner = corners[i]!;
    var inCornerX = corner.ox < corner.x ? clientX < corner.x : clientX > corner.x;
    var inCornerY = corner.oy < corner.y ? clientY < corner.y : clientY > corner.y;
    if (inCornerX && inCornerY) {
      var dx = (clientX - corner.x) / rx;
      var dy = (clientY - corner.y) / ry;
      return dx * dx + dy * dy <= 1.0000001;
    }
  }
  return true;
}
