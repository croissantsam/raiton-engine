// Shared SVG geometry helpers: boxes, transforms, shapes, stroke and image sizing.
import { host as zipHost } from 'zip:host';
import type { ShapeElement } from './shapes-types';
import {
  SVG_NS,
  XLINK_NS,
  NUMBER,
  boxOf,
  parseNumberText,
  attrLength,
  attributeText,
  presentation,
  isDisplayNone,
  unionTwo,
  intersectBox,
  translateBox,
  scaleBox,
  parseNumbers,
  parseTransform,
  multiplyMatrix,
  transformBox,
  elementTransform,
  viewportSize,
} from './shapes-core';
import { ellipseRadii, pathData } from './shapes-path';
import { shapeGeometry, shapeFillBox } from './shapes-geometry';
import { imageBox, foreignObjectBox, shapeStrokeBox } from './shapes-box';

interface SvgShapesAPI {
  SVG_NS: string;
  XLINK_NS: string;
  NUMBER: RegExp;
  boxOf: typeof boxOf;
  parseNumberText: typeof parseNumberText;
  attrLength: typeof attrLength;
  attributeText: typeof attributeText;
  presentation: typeof presentation;
  isDisplayNone: typeof isDisplayNone;
  unionTwo: typeof unionTwo;
  intersectBox: typeof intersectBox;
  translateBox: typeof translateBox;
  scaleBox: typeof scaleBox;
  parseNumbers: typeof parseNumbers;
  parseTransform: typeof parseTransform;
  multiplyMatrix: typeof multiplyMatrix;
  installMethod: typeof installMethod;
  transformBox: typeof transformBox;
  elementTransform: typeof elementTransform;
  viewportSize: typeof viewportSize;
  ellipseRadii: typeof ellipseRadii;
  pathData: typeof pathData;
  shapeGeometry: typeof shapeGeometry;
  shapeFillBox: typeof shapeFillBox;
  imageBox: typeof imageBox;
  foreignObjectBox: typeof foreignObjectBox;
  shapeStrokeBox: typeof shapeStrokeBox;
}

var METHOD_OWNERS: Record<string, [string, number]> = {
  getBBox: ['SVGGraphicsElement', 0],
  getCTM: ['SVGGraphicsElement', 0],
  getScreenCTM: ['SVGGraphicsElement', 0],
  isPointInFill: ['SVGGeometryElement', 0],
  isPointInStroke: ['SVGGeometryElement', 0],
  getTotalLength: ['SVGGeometryElement', 0],
  getPointAtLength: ['SVGGeometryElement', 1],
  getPathData: ['SVGPathElement', 0],
  setPathData: ['SVGPathElement', 1],
  getPathSegmentAtLength: ['SVGPathElement', 1],
  getNumberOfChars: ['SVGTextContentElement', 0],
  getComputedTextLength: ['SVGTextContentElement', 0],
  getSubStringLength: ['SVGTextContentElement', 2],
  getStartPositionOfChar: ['SVGTextContentElement', 1],
  getEndPositionOfChar: ['SVGTextContentElement', 1],
  getExtentOfChar: ['SVGTextContentElement', 1],
  getRotationOfChar: ['SVGTextContentElement', 1],
  getCharNumAtPosition: ['SVGTextContentElement', 0],
  selectSubString: ['SVGTextContentElement', 2],
};
function installMethod(
  name: string,
  supported: (value: unknown) => boolean,
  method: (this: ShapeElement, value: unknown) => unknown,
): void {
  var owner = METHOD_OWNERS[name];
  var constructor =
    owner === undefined
      ? undefined
      : (globalThis as unknown as Record<string, { prototype: object } | undefined>)[owner[0]!];
  var prototype = constructor !== undefined ? constructor.prototype : Element.prototype;
  var length = owner === undefined ? method.length : owner[1];
  var wrapper = function (this: ShapeElement) {
    if (
      this === null ||
      typeof this !== 'object' ||
      this.namespaceURI !== SVG_NS ||
      !supported(this)
    ) {
      throw new TypeError('Illegal invocation');
    }
    if (arguments.length < length) {
      throw new TypeError(name + ' needs ' + length + ' arguments.');
    }
    return (method as unknown as { apply(thisArg: unknown, args: IArguments): unknown }).apply(
      this,
      arguments,
    );
  };
  Object.defineProperty(wrapper, 'name', { value: name, configurable: true });
  Object.defineProperty(wrapper, 'length', { value: length, configurable: true });
  Object.defineProperty(prototype, name, {
    configurable: true,
    enumerable: true,
    writable: true,
    value: wrapper,
  });
}

var API: SvgShapesAPI = ((
  zipHost as unknown as { __zipSvgGeometryAPI?: SvgShapesAPI }
).__zipSvgGeometryAPI =
  (zipHost as unknown as { __zipSvgGeometryAPI?: SvgShapesAPI }).__zipSvgGeometryAPI ||
  ({} as SvgShapesAPI));
API.SVG_NS = SVG_NS;
API.XLINK_NS = XLINK_NS;
API.NUMBER = NUMBER;
API.boxOf = boxOf;
API.parseNumberText = parseNumberText;
API.attrLength = attrLength;
API.attributeText = attributeText;
API.presentation = presentation;
API.isDisplayNone = isDisplayNone;
API.unionTwo = unionTwo;
API.intersectBox = intersectBox;
API.translateBox = translateBox;
API.scaleBox = scaleBox;
API.parseNumbers = parseNumbers;
API.parseTransform = parseTransform;
API.multiplyMatrix = multiplyMatrix;
API.installMethod = installMethod;
API.transformBox = transformBox;
API.elementTransform = elementTransform;
API.viewportSize = viewportSize;
API.ellipseRadii = ellipseRadii;
API.pathData = pathData;
API.shapeGeometry = shapeGeometry;
API.shapeFillBox = shapeFillBox;
API.imageBox = imageBox;
API.foreignObjectBox = foreignObjectBox;
API.shapeStrokeBox = shapeStrokeBox;
