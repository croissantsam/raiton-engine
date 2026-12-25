import { host as zipHost } from 'zip:host';
import type { PositionState, SvgFont, SvgGeometry, SvgPoint, TextContext } from './types';
import { API, SVG_NS, XLINK_NS, parseNumberText, styleValue } from './api';
import { computedStyleValue, firstNumberList } from './style';

export function attributeValue(element: Element, name: string): string | null | undefined {
  if (typeof API.attributeText === 'function') return API.attributeText(element, name);
  return element.getAttribute(name);
}
export function applyPosition(element: Element, state: PositionState, fontSize: number) {
  var x = firstNumberList(attributeValue(element, 'x'), undefined, fontSize);
  var y = firstNumberList(attributeValue(element, 'y'), undefined, fontSize);
  var dx = firstNumberList(attributeValue(element, 'dx'), undefined, fontSize);
  var dy = firstNumberList(attributeValue(element, 'dy'), undefined, fontSize);
  if (x !== null) state.x = x;
  if (y !== null) state.y = y;
  if (dx !== null) state.x += dx;
  if (dy !== null) state.y += dy;
}

export function resolveElementById(element: Element, id: string): Element | null {
  var document_ = element.ownerDocument || globalThis.document;
  if (document_ && typeof document_.getElementById === 'function') {
    var found = document_.getElementById(id);
    if (found !== null && found !== undefined) return found;
  }
  var node: Element | null = document_ && document_.documentElement;
  if (!node) return null;
  var stack: Element[] = [node];
  while (stack.length > 0) {
    var current = stack.pop()!;
    if (current.nodeType === 1 && current.getAttribute('id') === id) return current;
    var children = current.childNodes;
    if (children) {
      for (var index = children.length - 1; index >= 0; index--)
        stack.push(children[index] as Element);
    }
  }
  return null;
}
export function resolveTextPathGeometry(textPath: Element): SvgGeometry | null {
  var raw = attributeValue(textPath, 'path');
  if (raw !== null && raw !== undefined && String(raw).trim() !== '') {
    var inline = (zipHost.__zipSvgPathGeometry as unknown as (p: string) => SvgGeometry | null)(
      String(raw),
    );
    if (inline !== null) return inline;
  }
  var href: string | null | undefined = textPath.getAttribute('href');
  if (href === null || href === undefined) {
    try {
      href = textPath.getAttributeNS(XLINK_NS, 'href');
    } catch (error) {
      href = null;
    }
    if (href === null || href === undefined) href = textPath.getAttribute('xlink:href');
  }
  if (href === null || href === undefined) return null;
  var link = String(href).replace(/^\s+|\s+$/g, '');
  if (link.charAt(0) !== '#') return null;
  var target = resolveElementById(textPath, link.slice(1));
  if (target === null || typeof API.shapeGeometry !== 'function') return null;
  var geometry = API.shapeGeometry(target);
  if (geometry === null || geometry === undefined) return null;
  var matrix = typeof API.elementTransform === 'function' ? API.elementTransform(target) : null;
  if (matrix === null) {
    var css = computedStyleValue(target, 'transform');
    if (
      css !== null &&
      css.toLowerCase() !== 'none' &&
      typeof API.parseCssTransform === 'function'
    ) {
      matrix = API.parseCssTransform(css, { x: 0, y: 0, width: 0, height: 0 });
    }
  }
  if (matrix !== null && typeof API.transformGeometry === 'function') {
    geometry = API.transformGeometry(geometry, matrix);
  }
  var declared = attributeValue(target, 'pathLength');
  if (declared !== null && declared !== undefined && String(declared).trim() !== '') {
    var declaredLength = parseNumberText(String(declared).trim());
    if (declaredLength !== null && declaredLength >= 0) {
      geometry.declaredPathLength = declaredLength;
    }
  }
  return geometry;
}
export function geometryStartPoint(geometry: SvgGeometry | null | undefined): SvgPoint | null {
  if (geometry === null || geometry === undefined) return null;
  if (
    geometry.point !== undefined &&
    geometry.point !== null &&
    Number.isFinite(geometry.point.x) &&
    Number.isFinite(geometry.point.y)
  ) {
    return { x: geometry.point.x, y: geometry.point.y };
  }
  var subpaths = geometry.subpaths || [];
  for (var s = 0; s < subpaths.length; s++) {
    var points = subpaths[s]!.points || [];
    if (points.length > 0) return { x: points[0]!.x, y: points[0]!.y };
    var segments = subpaths[s]!.segments || [];
    if (segments.length > 0) return { x: segments[0]!.x0, y: segments[0]!.y0 };
  }
  return null;
}
export function geometryPointAt(geometry: SvgGeometry, distance: number): SvgPoint | null {
  var total = API.geometryTotal ? API.geometryTotal(geometry) : 0;
  var start = geometryStartPoint(geometry);
  if (!(total > 0)) return start;
  var remaining = Math.min(total, Math.max(0, distance));
  var last = start;
  var subpaths = geometry.subpaths || [];
  for (var s = 0; s < subpaths.length; s++) {
    var segments = subpaths[s]!.segments || [];
    for (var index = 0; index < segments.length; index++) {
      var segment = segments[index]!;
      var length = API.segmentLength!(segment);
      if (!(length > 0)) continue;
      last = { x: segment.x1, y: segment.y1 };
      if (remaining <= length + 1e-9) {
        var t = Math.min(1, Math.max(0, remaining / length));
        if (segment.type !== 'line' && segment.type !== 'arc') {
          var low = 0,
            high = 1;
          for (var step = 0; step < 20; step++) {
            var middle = (low + high) / 2;
            if (API.segmentRangeLength!(segment, 0, middle) < remaining) low = middle;
            else high = middle;
          }
          t = (low + high) / 2;
        }
        return API.segmentAt!(segment, t);
      }
      remaining -= length;
    }
  }
  return last;
}
export function geometryRotationAt(geometry: SvgGeometry, distance: number): number {
  var before = geometryPointAt(geometry, Math.max(0, distance - 0.01));
  var after = geometryPointAt(geometry, distance + 0.01);
  if (before === null || after === null) return 0;
  var dx = after.x - before.x;
  var dy = after.y - before.y;
  if (dx === 0 && dy === 0) return 0;
  return (Math.atan2(dy, dx) * 180) / Math.PI;
}
export function glyphBox(
  start: SvgPoint,
  end: SvgPoint,
  rotation: number,
  ascent: number,
  descent: number,
) {
  var radians = (rotation * Math.PI) / 180;
  var nx = -Math.sin(radians),
    ny = Math.cos(radians);
  var points: number[][] = [
    [start.x - nx * ascent, start.y - ny * ascent],
    [start.x + nx * descent, start.y + ny * descent],
    [end.x - nx * ascent, end.y - ny * ascent],
    [end.x + nx * descent, end.y + ny * descent],
  ];
  var minX = Infinity,
    minY = Infinity,
    maxX = -Infinity,
    maxY = -Infinity;
  for (var index = 0; index < points.length; index++) {
    if (points[index]![0]! < minX) minX = points[index]![0]!;
    if (points[index]![0]! > maxX) maxX = points[index]![0]!;
    if (points[index]![1]! < minY) minY = points[index]![1]!;
    if (points[index]![1]! > maxY) maxY = points[index]![1]!;
  }
  return { x: minX, y: minY, width: maxX - minX, height: maxY - minY };
}
export function inheritedAttribute(element: Element, name: string, fallback: string): string {
  var node: Element | null | undefined = element;
  while (node !== null && node !== undefined && node.nodeType === 1) {
    var value = attributeValue(node, name);
    if (value !== null && value !== undefined && String(value).trim() !== '') {
      return String(value).trim();
    }
    node = node.parentNode as Element;
  }
  return fallback;
}
export function spacingAfter(element: Element, character: string, font: SvgFont): number {
  var letter =
    computedStyleValue(element, 'letter-spacing') || styleValue(element, 'letter-spacing');
  var word = computedStyleValue(element, 'word-spacing') || styleValue(element, 'word-spacing');
  var total = 0;
  if (
    letter !== null &&
    String(letter).trim() !== '' &&
    String(letter).trim().toLowerCase() !== 'normal'
  ) {
    var letterValue = parseNumberText(String(letter).trim(), font.size);
    if (letterValue !== null) total += letterValue;
  }
  if (
    character === ' ' &&
    word !== null &&
    String(word).trim() !== '' &&
    String(word).trim().toLowerCase() !== 'normal'
  ) {
    var wordValue = parseNumberText(String(word).trim(), font.size);
    if (wordValue !== null) total += wordValue;
  }
  return total;
}
export function notRendered(element: Element): boolean {
  var display = computedStyleValue(element, 'display') || styleValue(element, 'display');
  return display !== null && String(display).trim().toLowerCase() === 'none';
}

export function baselineOffset(element: Element, font: SvgFont): number {
  var value =
    computedStyleValue(element, 'dominant-baseline') ||
    styleValue(element, 'dominant-baseline') ||
    inheritedAttribute(element, 'dominant-baseline', 'auto');
  value = String(value).trim().toLowerCase();
  if (value === 'middle' || value === 'central') return font.size * 0.3;
  if (value === 'hanging' || value === 'text-before-edge' || value === 'text-top')
    return font.size * 0.644;
  if (value === 'ideographic' || value === 'text-after-edge' || value === 'text-bottom')
    return -font.size * 0.2;
  return 0;
}
export function countCharsUnder(element: Element): number {
  var total = 0;
  var children = element.childNodes;
  if (!children) return 0;
  for (var index = 0; index < children.length; index++) {
    var node = children[index]!;
    if (node.nodeType === 3) {
      var content = node.textContent;
      if (content !== null && content !== undefined) {
        var text = String(content)
          .replace(/[\t\n\r ]+/g, ' ')
          .replace(/^ +| +$/g, '');
        total += text.length;
      }
    } else if (node.nodeType === 1 && (node as Element).namespaceURI === SVG_NS) {
      total += countCharsUnder(node as Element);
    }
  }
  return total;
}
export function isInside(
  node: Node | null | undefined,
  ancestor: Node | null | undefined,
): boolean {
  var current = node;
  while (current !== null && current !== undefined) {
    if (current === ancestor) return true;
    current = current.parentNode;
  }
  return false;
}
export function computedOrPresentation(element: Element, name: string): string | null {
  var value: string | null | undefined = computedStyleValue(element, name);
  if (value === null || value === undefined) value = styleValue(element, name);
  if (value === null || value === undefined) return null;
  var text = String(value).replace(/^\s+|\s+$/g, '');
  return text === '' ? null : text;
}
export function numberList(element: Element, name: string, fontSize: number): number[] | null {
  var raw = attributeValue(element, name);
  if (raw === null || raw === undefined) return null;
  var parts = String(raw)
    .replace(/^\s+|\s+$/g, '')
    .split(/[\s,]+/);
  var list: number[] = [];
  for (var index = 0; index < parts.length; index++) {
    var part = parts[index]!;
    if (part === '') continue;
    var em = /^([+-]?(?:\d+(?:\.\d+)?|\.\d+))em$/i.exec(part);
    var value: number | null;
    if (em !== null && Number.isFinite(fontSize)) value = Number(em[1]) * fontSize;
    else value = parseNumberText(part, fontSize);
    if (value === null || !Number.isFinite(value)) return null;
    list.push(value);
  }
  return list.length > 0 ? list : null;
}
