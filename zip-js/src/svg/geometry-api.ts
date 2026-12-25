// The shared SVG geometry API object installed by geometry_shapes.ts.

import { host as zipHost } from 'zip:host';
import type { SvgGeometryApi } from './geometry-types';

export var API = zipHost.__zipSvgGeometryAPI as unknown as SvgGeometryApi;
export var SVG_NS = API.SVG_NS;
export var NUMBER = API.NUMBER;
export var boxOf = API.boxOf;
export var parseNumberText = API.parseNumberText;
export var attrLength = API.attrLength;
export var presentation = API.presentation;
export var isDisplayNone = API.isDisplayNone;
export var unionTwo = API.unionTwo;
export var translateBox = API.translateBox;
export var transformBox = API.transformBox;
export var elementTransform = API.elementTransform;
export var shapeGeometry = API.shapeGeometry;
export var shapeFillBox = API.shapeFillBox;
export var imageBox = API.imageBox;
export var foreignObjectBox = API.foreignObjectBox;
export var shapeStrokeBox = API.shapeStrokeBox;
export var parseNumbers = API.parseNumbers;
export var parseUrlId = API.parseUrlId;
export var findByPrefix = API.findByPrefix;
export var hrefOf = API.hrefOf;
export var findById = API.findById;
export var applyClipping = API.applyClipping;
