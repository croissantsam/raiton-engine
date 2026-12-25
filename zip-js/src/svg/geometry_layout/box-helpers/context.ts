// Constants and the geometry API shared by the layout helpers.

import { host as zipHost } from 'zip:host';
import type { SvgGeometryAPI } from './types';
export var API = zipHost.__zipSvgGeometryAPI as unknown as SvgGeometryAPI;
export var SVG_NS = API.SVG_NS;
export var HTML_NS = 'http://www.w3.org/1999/xhtml';
export var parseNumberText = API.parseNumberText;

export var SKIP_HTML: Record<string, boolean> = {
  head: true,
  style: true,
  script: true,
  title: true,
  meta: true,
  link: true,
  template: true,
  base: true,
  param: true,
  source: true,
  track: true,
  datalist: true,
  area: true,
  noscript: true,
};
export var SKIP_SVG: Record<string, boolean> = {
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
};

export var MATHML_NS = 'http://www.w3.org/1998/Math/MathML';
