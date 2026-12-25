import { host as zipHost } from 'zip:host';
import type { SvgGeometryAPI } from './types';

export var API = zipHost.__zipSvgGeometryAPI as unknown as SvgGeometryAPI;
export var SVG_NS = API.SVG_NS;
export var presentation = API.presentation;
export var styleValue = API.styleValue;
export var GEOMETRY: Record<string, boolean> = {
  rect: true,
  circle: true,
  ellipse: true,
  line: true,
  path: true,
  polygon: true,
  polyline: true,
};
