// SVG image, foreignObject and stroke boxes.

import { host as zipHost } from 'zip:host';
import type { Box, ShapeElement } from './shapes-types';
import { attrLength, boxOf, parseNumberText, presentation } from './shapes-core';
import { shapeGeometry } from './shapes-geometry';

export function imageBox(element: ShapeElement): Box | null {
  var x = attrLength(element, 'x', 0);
  var y = attrLength(element, 'y', 0);
  var widthText = presentation(element, 'width');
  var heightText = presentation(element, 'height');
  var widthSimple =
    widthText === null ||
    widthText === undefined ||
    String(widthText).trim().toLowerCase() === 'auto';
  var heightSimple =
    heightText === null ||
    heightText === undefined ||
    String(heightText).trim().toLowerCase() === 'auto';
  var rawWidth = widthSimple ? null : parseNumberText(widthText);
  var rawHeight = heightSimple ? null : parseNumberText(heightText);
  var widthAuto = widthSimple || rawWidth === null || rawWidth < 0;
  var heightAuto = heightSimple || rawHeight === null || rawHeight < 0;
  var width: number = widthAuto ? 0 : rawWidth!;
  var height: number = heightAuto ? 0 : rawHeight!;
  if (widthAuto || heightAuto) {
    var intrinsic = zipHost.__zipSvgImageIntrinsic(element) as {
      width: number;
      height: number;
      noRatio?: boolean;
    } | null;
    if (intrinsic === null || !(intrinsic.width > 0) || !(intrinsic.height > 0)) {
      if (widthAuto && heightAuto) return null;
      if (widthAuto) width = 0;
      if (heightAuto) height = 0;
    } else if (widthAuto && heightAuto) {
      width = intrinsic.width;
      height = intrinsic.height;
    } else if (widthAuto) {
      width = intrinsic.noRatio ? intrinsic.width : (height * intrinsic.width) / intrinsic.height;
    } else {
      height = intrinsic.noRatio ? intrinsic.height : (width * intrinsic.height) / intrinsic.width;
    }
  }
  if (width <= 0 || height <= 0) return null;
  return boxOf(x, y, width, height);
}
export function foreignObjectBox(element: ShapeElement): Box | null {
  var x = attrLength(element, 'x', 0);
  var y = attrLength(element, 'y', 0);
  var width = attrLength(element, 'width', 0);
  var height = attrLength(element, 'height', 0);
  if (width <= 0 || height <= 0) return null;
  return boxOf(x, y, width, height);
}
export function shapeStrokeBox(element: ShapeElement, fillBox: Box | null | undefined): Box | null {
  if (fillBox === null || fillBox === undefined) return null;
  var stroke = presentation(element, 'stroke');
  if (stroke === null || stroke === undefined) return null;
  var strokeText = String(stroke).trim().toLowerCase();
  if (strokeText === '' || strokeText === 'none' || strokeText === 'transparent') return null;
  var strokeWidth = parseNumberText(presentation(element, 'stroke-width'));
  if (strokeWidth === null || !(strokeWidth > 0)) strokeWidth = 1;
  var half = strokeWidth / 2;
  var name = element.localName;
  if (name === 'line' || name === 'polyline' || name === 'polygon' || name === 'path') {
    var geometry = shapeGeometry(element);
    var linecap = presentation(element, 'stroke-linecap');
    if (linecap === null || linecap === undefined) linecap = 'butt';
    return zipHost.__zipSvgStrokePathBox(
      geometry,
      half,
      String(linecap).trim().toLowerCase(),
    ) as Box | null;
  }
  if (
    name === 'rect' ||
    name === 'circle' ||
    name === 'ellipse' ||
    name === 'text' ||
    name === 'tspan'
  ) {
    return boxOf(
      fillBox.x - half,
      fillBox.y - half,
      fillBox.width + strokeWidth,
      fillBox.height + strokeWidth,
    );
  }
  return null;
}
