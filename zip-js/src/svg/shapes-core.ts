// SVG geometry constants, attribute readers, boxes and transforms.

import { host as zipHost } from 'zip:host';
import type { Box, Matrix, Point, ShapeElement } from './shapes-types';

export const SVG_NS = 'http://www.w3.org/2000/svg';
export const XLINK_NS = 'http://www.w3.org/1999/xlink';
export const NUMBER = /^[+-]?(?:\d+(?:\.\d+)?|\.\d+)(?:[eE][+-]?\d+)?/;
export const UNIT_FACTORS: Record<string, number> = {
  '': 1,
  px: 1,
  cm: 96 / 2.54,
  mm: 96 / 25.4,
  in: 96,
  pt: 96 / 72,
  pc: 16,
  em: 16,
  ex: 8,
};

export function boxOf(x: number, y: number, width: number, height: number): Box {
  return { x: x, y: y, width: width, height: height };
}
export function parseNumberText(text: unknown, basis?: number): number | null {
  if (text === null || text === undefined) return null;
  var input = String(text).replace(/^[\t\n\f\r ]+|[\t\n\f\r ]+$/g, '');
  if (input === '') return null;
  var match = NUMBER.exec(input);
  if (match === null) return null;
  var rest = input.slice(match[0].length).replace(/^[\t\n\f\r ]+|[\t\n\f\r ]+$/g, '');
  var value = Number(match[0]);
  if (!Number.isFinite(value)) return null;
  if (rest === '%') return basis === undefined ? null : (value * basis) / 100;
  var factor = UNIT_FACTORS[rest.toLowerCase()];
  if (factor === undefined) return null;
  return value * factor;
}
export function animatedValue(element: unknown, name: string): string | null {
  var hook = zipHost.__zipSvgAnimatedValue;
  if (typeof hook !== 'function') return null;
  try {
    var value = hook(element, name);
    if (value === null || value === undefined) return null;
    return String(value);
  } catch (error) {
    return null;
  }
}
export function attributeText(element: ShapeElement, name: string): string | null {
  var animated = animatedValue(element, name);
  if (animated !== null) return animated;
  return element.getAttribute(name);
}
export function attrLength(
  element: ShapeElement,
  name: string,
  fallback: number,
  basis?: number,
): number {
  var value = parseNumberText(attributeText(element, name), basis);
  return value === null ? fallback : value;
}
export function presentationLength(
  element: ShapeElement,
  name: string,
  fallback: number,
  basis?: number,
): number {
  var value = parseNumberText(presentation(element, name), basis);
  return value === null ? fallback : value;
}
export function presentation(element: ShapeElement, name: string): string | null {
  var animated = animatedValue(element, name);
  if (animated !== null) return animated;
  var style = element.getAttribute('style');
  if (style !== null && style !== undefined) {
    var parts = String(style).split(';');
    for (var index = 0; index < parts.length; index++) {
      var colon = parts[index]!.indexOf(':');
      if (colon < 0) continue;
      var key = parts[index]!.slice(0, colon)
        .replace(/^\s+|\s+$/g, '')
        .toLowerCase();
      if (key === name) {
        return parts[index]!.slice(colon + 1).replace(/^\s+|\s+$/g, '');
      }
    }
  }
  return element.getAttribute(name);
}
export function isDisplayNone(element: ShapeElement): boolean {
  var display = presentation(element, 'display');
  return display !== null && String(display).trim().toLowerCase() === 'none';
}
export function unionTwo(
  first: Box | null | undefined,
  second: Box | null | undefined,
): Box | null {
  if (first === null || first === undefined) return second || null;
  if (second === null || second === undefined) return first;
  var minX = Math.min(first.x, second.x);
  var minY = Math.min(first.y, second.y);
  var maxX = Math.max(first.x + first.width, second.x + second.width);
  var maxY = Math.max(first.y + first.height, second.y + second.height);
  return boxOf(minX, minY, maxX - minX, maxY - minY);
}
export function intersectBox(
  first: Box | null | undefined,
  second: Box | null | undefined,
): Box | null {
  if (first === null || first === undefined) return null;
  if (second === null || second === undefined) return null;
  var minX = Math.max(first.x, second.x);
  var minY = Math.max(first.y, second.y);
  var maxX = Math.min(first.x + first.width, second.x + second.width);
  var maxY = Math.min(first.y + first.height, second.y + second.height);
  if (maxX <= minX || maxY <= minY) return null;
  return boxOf(minX, minY, maxX - minX, maxY - minY);
}
export function translateBox(box: Box | null | undefined, dx: number, dy: number): Box | null {
  if (box === null || box === undefined) return null;
  return boxOf(box.x + dx, box.y + dy, box.width, box.height);
}
export function scaleBox(
  box: Box | null | undefined,
  sx: number,
  sy: number,
  ox: number,
  oy: number,
): Box | null {
  if (box === null || box === undefined) return null;
  return boxOf(ox + box.x * sx, oy + box.y * sy, box.width * sx, box.height * sy);
}
export function multiplyMatrix(first: Matrix, second: Matrix): Matrix {
  return [
    first[0] * second[0] + first[2] * second[1],
    first[1] * second[0] + first[3] * second[1],
    first[0] * second[2] + first[2] * second[3],
    first[1] * second[2] + first[3] * second[3],
    first[0] * second[4] + first[2] * second[5] + first[4],
    first[1] * second[4] + first[3] * second[5] + first[5],
  ];
}
export function parseNumbers(text: unknown): number[] {
  var result: number[] = [];
  var pattern = /^[+-]?(?:\d+(?:\.\d+)?|\.\d+)(?:[eE][+-]?\d+)?/;
  var input = String(text);
  var position = 0;
  while (position < input.length) {
    while (position < input.length && /[\s,]/.test(input[position]!)) position++;
    if (position >= input.length) break;
    var match = pattern.exec(input.slice(position));
    if (match === null) break;
    result.push(Number(match[0]));
    position += match[0].length;
  }
  return result;
}
export function parseTransform(text: unknown): Matrix | null {
  if (text === null || text === undefined) return null;
  var source = String(text);
  var pattern = /([A-Za-z]+)\s*\(([^)]*)\)/g;
  var matrix: Matrix = [1, 0, 0, 1, 0, 0];
  var found = false;
  var match;
  while ((match = pattern.exec(source)) !== null) {
    var name = match[1]!.toLowerCase();
    var args = parseNumbers(match[2]!);
    var next: Matrix | null = null;
    if (name === 'matrix' && args.length >= 6) {
      next = args.slice(0, 6) as unknown as Matrix;
    } else if (name === 'translate' && args.length >= 1) {
      next = [1, 0, 0, 1, args[0]!, args.length > 1 ? args[1]! : 0];
    } else if (name === 'scale' && args.length >= 1) {
      var sy = args.length > 1 ? args[1]! : args[0]!;
      next = [args[0]!, 0, 0, sy, 0, 0];
    } else if (name === 'rotate' && args.length >= 1) {
      var angle = (args[0]! * Math.PI) / 180;
      var cos = Math.cos(angle),
        sin = Math.sin(angle);
      next = [cos, sin, -sin, cos, 0, 0];
      if (args.length >= 3) {
        next = multiplyMatrix(
          [1, 0, 0, 1, args[1]!, args[2]!],
          multiplyMatrix(next, [1, 0, 0, 1, -args[1]!, -args[2]!]),
        );
      }
    } else if (name === 'skewx' && args.length >= 1) {
      next = [1, 0, Math.tan((args[0]! * Math.PI) / 180), 1, 0, 0];
    } else if (name === 'skewy' && args.length >= 1) {
      next = [1, Math.tan((args[0]! * Math.PI) / 180), 0, 1, 0, 0];
    }
    if (next !== null) {
      matrix = multiplyMatrix(matrix, next);
      found = true;
    }
  }
  return found ? matrix : null;
}
export function transformBox(
  box: Box | null | undefined,
  matrix: Matrix | null | undefined,
): Box | null | undefined {
  if (box === null || box === undefined || matrix === null || matrix === undefined) {
    return box;
  }
  var points: [number, number][] = [
    [box.x, box.y],
    [box.x + box.width, box.y],
    [box.x, box.y + box.height],
    [box.x + box.width, box.y + box.height],
  ];
  var minX = Infinity,
    minY = Infinity,
    maxX = -Infinity,
    maxY = -Infinity;
  for (var index = 0; index < points.length; index++) {
    var x = matrix[0] * points[index]![0] + matrix[2] * points[index]![1] + matrix[4];
    var y = matrix[1] * points[index]![0] + matrix[3] * points[index]![1] + matrix[5];
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
  }
  return boxOf(minX, minY, maxX - minX, maxY - minY);
}
export function elementTransform(element: ShapeElement): Matrix | null {
  var animated = animatedValue(element, 'transform');
  if (animated !== null && animated.trim() !== '' && animated.trim().toLowerCase() !== 'none') {
    var parsedAnimated = parseTransform(animated);
    if (parsedAnimated !== null) return parsedAnimated;
  }
  return parseTransform(element.getAttribute('transform'));
}
export function viewportSize(element: ShapeElement): { width: number; height: number } {
  var windowWidth = globalThis.innerWidth || 1024;
  var windowHeight = globalThis.innerHeight || 768;
  var node: ShapeElement | null | undefined = element;
  while (
    node !== null &&
    node !== undefined &&
    node.nodeType === 1 &&
    node.namespaceURI === SVG_NS
  ) {
    if (node.localName === 'svg') {
      var rawWidth = node.getAttribute('width');
      var rawHeight = node.getAttribute('height');
      var width: number | null =
        rawWidth === null || rawWidth === undefined
          ? windowWidth
          : parseNumberText(rawWidth, windowWidth);
      var height: number | null =
        rawHeight === null || rawHeight === undefined
          ? windowHeight
          : parseNumberText(rawHeight, windowHeight);
      if (width !== null && width > 0 && height !== null && height > 0) {
        return { width: width, height: height };
      }
    }
    node = node.parentNode;
  }
  return { width: windowWidth, height: windowHeight };
}
