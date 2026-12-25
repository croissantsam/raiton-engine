import { host as zipHost } from 'zip:host';
import type { SvgGeometryApi, SvgLatoMetrics } from './types';

export var API = zipHost.__zipSvgGeometryAPI as unknown as SvgGeometryApi;
export var SVG_NS = API.SVG_NS;
export var XLINK_NS = API.XLINK_NS;
export var parseNumberText = API.parseNumberText;
export var styleValue = API.presentation;
export var unionBox = API.unionTwo;
export var BASE64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
export var LATO = (zipHost.__zipSvgLatoMetrics as unknown as SvgLatoMetrics | undefined) || null;
