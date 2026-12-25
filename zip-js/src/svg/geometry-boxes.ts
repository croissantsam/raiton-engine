// SVG container, use and shape boxes and the getBBox result.

import { host as zipHost } from 'zip:host';
import type { BBoxOptions, ComputeOptions, Env, SvgBox, SvgElement } from './geometry-types';
import {
  SVG_NS,
  applyClipping,
  attrLength,
  boxOf,
  elementTransform,
  findByPrefix,
  findById,
  foreignObjectBox,
  hrefOf,
  imageBox,
  isDisplayNone,
  shapeFillBox,
  shapeStrokeBox,
  translateBox,
  transformBox,
  unionTwo,
} from './geometry-api';
import { markerBoxFor } from './geometry-markers';

function containerBox(element: SvgElement, options: ComputeOptions, env: Env): SvgBox | null {
  var target: SvgBox | null = null;
  var children = element.children;
  if (children === null || children === undefined) return null;
  for (var index = 0; index < children.length; index++) {
    var child = children[index]!;
    if (child.namespaceURI !== SVG_NS) continue;
    if (isDisplayNone(child)) continue;
    var childBox = computeBox(child, options, env);
    if (childBox === null) continue;
    var matrix = elementTransform(child);
    if (matrix !== null) childBox = transformBox(childBox, matrix);
    target = unionTwo(target, childBox);
  }
  if (target === null) return null;
  return applyClipping(element, target, target, { x: 0, y: 0 }, options);
}

function useBox(element: SvgElement, options: ComputeOptions, env: Env): SvgBox | null {
  if (env.useDepth > 10) return null;
  var href = hrefOf(element);
  var id = findByPrefix(href);
  if (id === null) return null;
  var target = findById(element, id);
  if (target === null || target === undefined) return null;
  var inner = computeBox(target, options, { useDepth: env.useDepth + 1 });
  if (inner === null) return null;
  var matrix = elementTransform(target);
  if (matrix !== null) inner = transformBox(inner, matrix);
  var x = attrLength(element, 'x', 0);
  var y = attrLength(element, 'y', 0);
  var base = translateBox(inner, x, y);
  if (base === null) return null;
  return applyClipping(element, base, base, { x: x, y: y }, options);
}

export function computeShapeBox(element: SvgElement, options: ComputeOptions): SvgBox | null {
  var name = element.localName;
  var fillBox: SvgBox | null = null;
  if (name === 'text' || name === 'tspan' || name === 'textPath') {
    fillBox = zipHost.__zipSvgTextBox(element) as SvgBox | null;
  } else if (name === 'image') {
    fillBox = imageBox(element);
  } else if (name === 'foreignObject') {
    fillBox = foreignObjectBox(element);
  } else {
    fillBox = shapeFillBox(element);
  }
  var result = null;
  if (options.fill) result = unionTwo(result, fillBox);
  if (options.stroke) result = unionTwo(result, shapeStrokeBox(element, fillBox));
  if (options.markers) {
    var markerBox = markerBoxFor(element, fillBox);
    if (markerBox !== null) result = unionTwo(result, markerBox);
  }
  if (result === null) return null;
  return applyClipping(element, result, fillBox, { x: 0, y: 0 }, options);
}

export function computeBox(element: SvgElement, options: ComputeOptions, env: Env): SvgBox | null {
  if (isDisplayNone(element)) return null;
  var name = element.localName;
  if (name === 'g' || name === 'svg' || name === 'a' || name === 'switch') {
    return containerBox(element, options, env);
  }
  if (name === 'use') return useBox(element, options, env);
  if (name === 'symbol' || name === 'defs' || name === 'clipPath' || name === 'mask') {
    return null;
  }
  return computeShapeBox(element, options);
}

export function makeBBox(element: SvgElement, bboxOptions: BBoxOptions | undefined) {
  var options: ComputeOptions = {
    fill: bboxOptions && bboxOptions.fill !== undefined ? !!bboxOptions.fill : true,
    stroke: bboxOptions && bboxOptions.stroke !== undefined ? !!bboxOptions.stroke : false,
    markers: bboxOptions && bboxOptions.markers !== undefined ? !!bboxOptions.markers : false,
    clipped: bboxOptions && bboxOptions.clipped !== undefined ? !!bboxOptions.clipped : false,
  };
  var box = computeBox(element, options, { useDepth: 0 });
  if (box === null) box = boxOf(0, 0, 0, 0);
  return zipHost.__zipSvgMakeRect({
    x: box.x,
    y: box.y,
    width: box.width,
    height: box.height,
  });
}
