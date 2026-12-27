import { inherited } from './properties';
import type { StyleItem } from './computed-values';

export var DECLS = new WeakMap();

export var ELEMENTS = new WeakMap();
// A computed declaration: from the proxy to its pseudo-element key, and the
// per-element cache of `getComputedStyle` results.

export var COMPUTED = new WeakMap();

export var COMPUTED_CACHE = new WeakMap();

export var SHEETS = new WeakMap();

export var STYLE_SHEETS = new WeakMap();

export var LINK_SHEETS = new WeakMap();

export var PI_SHEETS = new WeakMap();

export var LINK_STATE = new WeakMap();

export var PREFETCH_STARTED = new WeakSet();

export var STYLE_RULES = new WeakMap();

export var DOC_RULES = new WeakMap();

export var COMPUTED_ITEMS = new WeakMap();
// Rule-backed declarations (CSSStyleRule.style and other rule styles).
export var RULE_DECLS = new WeakMap();
export var RULE_DECL_RULES = new WeakMap();

export var NODE_KEYS = new WeakMap();

export var SVG_NS = 'http://www.w3.org/2000/svg';

export var MATHML_NS = 'http://www.w3.org/1998/Math/MathML';

export var COLOR_NAMES: Record<string, string> = {
  black: 'rgb(0, 0, 0)',
  white: 'rgb(255, 255, 255)',
  red: 'rgb(255, 0, 0)',
  green: 'rgb(0, 128, 0)',
  blue: 'rgb(0, 0, 255)',
  yellow: 'rgb(255, 255, 0)',
  gray: 'rgb(128, 128, 128)',
  grey: 'rgb(128, 128, 128)',
  lime: 'rgb(0, 255, 0)',
  navy: 'rgb(0, 0, 128)',
  purple: 'rgb(128, 0, 128)',
  silver: 'rgb(192, 192, 192)',
  maroon: 'rgb(128, 0, 0)',
  olive: 'rgb(128, 128, 0)',
  teal: 'rgb(0, 128, 128)',
};

export var LENGTH_FACTORS: Record<string, number> = {
  px: 1,
  in: 96,
  cm: 96 / 2.54,
  mm: 96 / 25.4,
  q: 96 / 101.6,
  pt: 96 / 72,
  pc: 16,
};

export interface SvgDef {
  kind: string;
  geom?: boolean;
  initial: string;
  nonneg?: boolean;
  allowAuto?: boolean;
  resolvePercent?: boolean;
  axis?: string;
  inherited?: boolean;
  values?: string[];
  unitless?: string;
  allowNone?: boolean;
  allowPercent?: boolean;
  allowUnitlessZero?: boolean;
  single?: boolean;
}

export var SVG_DEFS: Record<string, SvgDef> = {
  cx: { kind: 'length', geom: true, initial: '0px' },
  cy: { kind: 'length', geom: true, initial: '0px' },
  r: { kind: 'length', geom: true, nonneg: true, initial: '0px' },
  rx: { kind: 'length', geom: true, nonneg: true, allowAuto: true, initial: 'auto' },
  ry: { kind: 'length', geom: true, nonneg: true, allowAuto: true, initial: 'auto' },
  x: { kind: 'length', geom: true, initial: '0px' },
  y: { kind: 'length', geom: true, initial: '0px' },
  width: {
    kind: 'length',
    geom: true,
    nonneg: true,
    resolvePercent: true,
    allowAuto: true,
    axis: 'width',
    initial: '0px',
  },
  height: {
    kind: 'length',
    geom: true,
    nonneg: true,
    resolvePercent: true,
    allowAuto: true,
    axis: 'height',
    initial: '0px',
  },
  fill: { kind: 'paint', initial: 'rgb(0, 0, 0)', inherited: true },
  stroke: { kind: 'paint', initial: 'none', inherited: true },
  opacity: { kind: 'alpha', initial: '1' },
  'fill-opacity': { kind: 'alpha', initial: '1', inherited: true },
  'stroke-opacity': { kind: 'alpha', initial: '1', inherited: true },
  'stop-opacity': { kind: 'alpha', initial: '1' },
  'flood-opacity': { kind: 'alpha', initial: '1' },
  'fill-rule': {
    kind: 'enum',
    values: ['nonzero', 'evenodd'],
    initial: 'nonzero',
    inherited: true,
  },
  'clip-rule': {
    kind: 'enum',
    values: ['nonzero', 'evenodd'],
    initial: 'nonzero',
    inherited: true,
  },
  'stroke-width': {
    kind: 'length',
    unitless: 'number',
    nonneg: true,
    initial: '1px',
    inherited: true,
  },
  'stroke-linecap': {
    kind: 'enum',
    values: ['butt', 'round', 'square'],
    initial: 'butt',
    inherited: true,
  },
  'stroke-linejoin': {
    kind: 'enum',
    values: ['miter', 'miter-clip', 'round', 'bevel', 'arcs'],
    initial: 'miter',
    inherited: true,
  },
  'stroke-miterlimit': { kind: 'number', nonneg: true, initial: '4', inherited: true },
  'stroke-dasharray': { kind: 'dasharray', initial: 'none', inherited: true },
  'stroke-dashoffset': { kind: 'length', unitless: 'number', initial: '0px', inherited: true },
  'color-interpolation': {
    kind: 'enum',
    values: ['auto', 'srgb', 'linearrgb'],
    initial: 'srgb',
    inherited: true,
  },
  'image-rendering': {
    kind: 'enum',
    values: [
      'auto',
      'optimizespeed',
      'optimizequality',
      'smooth',
      'high-quality',
      'pixelated',
      'crispedges',
      'crisp-edges',
    ],
    initial: 'auto',
    inherited: true,
  },
  'shape-rendering': {
    kind: 'enum',
    values: ['auto', 'optimizespeed', 'crispedges', 'geometricprecision'],
    initial: 'auto',
    inherited: true,
  },
  'text-rendering': {
    kind: 'enum',
    values: ['auto', 'optimizespeed', 'optimizelegibility', 'geometricprecision'],
    initial: 'auto',
    inherited: true,
  },
  'paint-order': { kind: 'paintOrder', initial: 'normal', inherited: true },
  'marker-start': { kind: 'marker', initial: 'none', inherited: true },
  'marker-mid': { kind: 'marker', initial: 'none', inherited: true },
  'marker-end': { kind: 'marker', initial: 'none', inherited: true },
  marker: { kind: 'marker', initial: 'none', inherited: true },
  'stop-color': { kind: 'color', initial: 'rgb(0, 0, 0)' },
  'pointer-events': {
    kind: 'enum',
    values: [
      'auto',
      'none',
      'bounding-box',
      'visiblepainted',
      'visiblefill',
      'visiblestroke',
      'visible',
      'painted',
      'fill',
      'stroke',
      'all',
    ],
    initial: 'auto',
    inherited: true,
  },
  'text-anchor': {
    kind: 'enum',
    values: ['start', 'middle', 'end'],
    initial: 'start',
    inherited: true,
  },
  'vector-effect': { kind: 'enum', values: ['none', 'non-scaling-stroke'], initial: 'none' },
  transform: { kind: 'transform', initial: 'none' },
  scale: { kind: 'raw', initial: 'none' },
  'path-length': {
    kind: 'length',
    nonneg: true,
    allowNone: true,
    allowPercent: false,
    allowUnitlessZero: true,
    initial: 'none',
  },
  'dominant-baseline': {
    kind: 'enum',
    values: [
      'auto',
      'text-bottom',
      'text-top',
      'text-before-edge',
      'text-after-edge',
      'middle',
      'central',
      'mathematical',
      'hanging',
      'ideographic',
      'alphabetic',
    ],
    initial: 'auto',
    inherited: true,
  },
  'text-decoration-color': { kind: 'color', initial: 'currentcolor', inherited: true },
  'text-decoration-line': {
    kind: 'enum',
    values: ['none', 'underline', 'overline', 'line-through', 'blink'],
    initial: 'none',
    inherited: true,
  },
  'text-decoration-style': {
    kind: 'enum',
    values: ['solid', 'double', 'dotted', 'dashed', 'wavy'],
    initial: 'solid',
    inherited: true,
  },
  'border-spacing': { kind: 'spacing', initial: '0px', inherited: true },
  'shape-margin': { kind: 'length', nonneg: true, allowUnitlessZero: true, initial: '0px' },
  'inline-size': {
    kind: 'length',
    geom: false,
    nonneg: true,
    allowAuto: true,
    allowUnitlessZero: true,
    initial: 'auto',
  },
  'baseline-source': { kind: 'enum', values: ['auto', 'first', 'last'], initial: 'auto' },
  visibility: {
    kind: 'enum',
    values: ['visible', 'hidden', 'collapse'],
    initial: 'visible',
    inherited: true,
  },
  d: { kind: 'd', initial: 'none' },
  'alignment-baseline': {
    kind: 'enum',
    values: [
      'auto',
      'baseline',
      'before-edge',
      'after-edge',
      'middle',
      'central',
      'text-before-edge',
      'text-after-edge',
      'text-top',
      'text-bottom',
      'ideographic',
      'alphabetic',
      'mathematical',
      'hanging',
    ],
    initial: 'auto',
    inherited: true,
  },
  'baseline-shift': { kind: 'length', unitless: 'number', initial: '0px', inherited: true },
  'clip-path': { kind: 'marker', initial: 'none' },
  clip: { kind: 'raw', initial: 'auto' },
  'color-interpolation-filters': {
    kind: 'enum',
    values: ['auto', 'srgb', 'linearrgb'],
    initial: 'linearrgb',
    inherited: true,
  },
  cursor: { kind: 'raw', initial: 'auto', inherited: true },
  direction: { kind: 'enum', values: ['ltr', 'rtl'], initial: 'ltr', inherited: true },
  'font-family': { kind: 'raw', initial: '', inherited: true },
  'font-size-adjust': { kind: 'raw', initial: 'none', inherited: true },
  'font-stretch': { kind: 'raw', initial: 'normal', inherited: true },
  'font-style': { kind: 'raw', initial: 'normal', inherited: true },
  'font-variant': { kind: 'raw', initial: 'normal', inherited: true },
  'font-weight': { kind: 'raw', initial: 'normal', inherited: true },
  'glyph-orientation-vertical': { kind: 'raw', initial: 'auto', inherited: true },
  'letter-spacing': { kind: 'raw', initial: 'normal', inherited: true },
  'lighting-color': { kind: 'color', initial: 'rgb(255, 255, 255)' },
  'flood-color': { kind: 'color', initial: 'rgb(0, 0, 0)' },
  'mask-type': { kind: 'enum', values: ['alpha', 'luminance'], initial: 'luminance' },
  mask: { kind: 'marker', initial: 'none' },
  filter: { kind: 'marker', initial: 'none' },
  overflow: { kind: 'enum', values: ['visible', 'hidden', 'scroll', 'auto'], initial: 'visible' },
  'text-decoration': { kind: 'raw', initial: 'none', inherited: true },
  'text-overflow': { kind: 'enum', values: ['clip', 'ellipsis'], initial: 'clip' },
  'transform-origin': { kind: 'raw', initial: '50% 50%' },
  'unicode-bidi': {
    kind: 'enum',
    values: ['normal', 'embed', 'isolate', 'bidi-override', 'isolate-override', 'plaintext'],
    initial: 'normal',
  },
  'white-space': {
    kind: 'enum',
    values: ['normal', 'pre', 'nowrap', 'pre-wrap', 'pre-line', 'break-spaces'],
    initial: 'normal',
    inherited: true,
  },
  'word-spacing': { kind: 'raw', initial: 'normal', inherited: true },
  'writing-mode': {
    kind: 'enum',
    values: ['horizontal-tb', 'vertical-rl', 'vertical-lr', 'sideways-rl', 'sideways-lr'],
    initial: 'horizontal-tb',
    inherited: true,
  },
  'text-orientation': {
    kind: 'enum',
    values: ['mixed', 'upright', 'sideways'],
    initial: 'mixed',
    inherited: true,
  },
  'text-combine-upright': {
    kind: 'raw',
    initial: 'none',
    inherited: true,
  },
};

export var CSS_COLOR_KEYWORDS = (
  'aliceblue antiquewhite aqua aquamarine azure beige bisque black ' +
  'blanchedalmond blue blueviolet brown burlywood cadetblue chartreuse ' +
  'chocolate coral cornflowerblue cornsilk crimson cyan darkblue darkcyan ' +
  'darkgoldenrod darkgray darkgreen darkgrey darkkhaki darkmagenta ' +
  'darkolivegreen darkorange darkorchid darkred darksalmon darkseagreen ' +
  'darkslateblue darkslategray darkslategrey darkturquoise darkviolet ' +
  'deeppink deepskyblue dimgray dimgrey dodgerblue firebrick floralwhite ' +
  'forestgreen fuchsia gainsboro ghostwhite gold goldenrod gray green ' +
  'greenyellow grey honeydew hotpink indianred indigo ivory khaki lavender ' +
  'lavenderblush lawngreen lemonchiffon lightblue lightcoral lightcyan ' +
  'lightgoldenrodyellow lightgray lightgreen lightgrey lightpink lightsalmon ' +
  'lightseagreen lightskyblue lightslategray lightslategrey lightsteelblue ' +
  'lightyellow lime limegreen linen magenta maroon mediumaquamarine ' +
  'mediumblue mediumorchid mediumpurple mediumseagreen mediumslateblue ' +
  'mediumspringgreen mediumturquoise mediumvioletred midnightblue mintcream ' +
  'mistyrose moccasin navajowhite navy oldlace olive olivedrab orange ' +
  'orangered orchid palegoldenrod palegreen paleturquoise palevioletred ' +
  'papayawhip peachpuff peru pink plum powderblue purple rebeccapurple red ' +
  'rosybrown royalblue saddlebrown salmon sandybrown seagreen seashell ' +
  'sienna silver skyblue slateblue slategray slategrey snow springgreen ' +
  'steelblue tan teal thistle tomato turquoise violet wheat white whitesmoke ' +
  'yellow yellowgreen'
).split(' ');

export var CSS_COLOR_SET: Record<string, boolean> = {};

export var CMS_KEYWORDS: Record<string, boolean> = {
  inherit: true,
  initial: true,
  unset: true,
  revert: true,
};

export interface StyleCtx {
  fontSize?: number;
  rootFontSize?: number;
  lineHeight?: number;
  rootLineHeight?: number;
  viewport?: { width: number; height: number };
  writingMode?: string;
  resolvePercent?: boolean;
}

export interface CalcValue {
  length: boolean;
  num?: number;
  px?: number;
  pct?: number;
}

// Mutable style state shared by the modules of the bundle.
export const S: {
  NEXT_NODE_KEY: number;
  COMPUTED_SCOPE_KEYS: Map<Document, string> | null;
  COMPUTED_SCOPE_SHEET_ITEMS: Map<Element, StyleItem[]> | null;
  COMPUTED_SCOPE_INLINE: Map<Element, StyleItem[]> | null;
  SNAPSHOT_SHEETS: Map<Element, StyleItem[]> | null;
  SNAPSHOT_ITEMS: Map<Element, StyleItem[]> | null;
  SKIP_ANIMATED_LOOKUP: boolean;
  CSSOM_EPOCH: number;
  LINK_EPOCH: number;
} = {
  NEXT_NODE_KEY: 1,
  COMPUTED_SCOPE_KEYS: null,
  COMPUTED_SCOPE_SHEET_ITEMS: null,
  COMPUTED_SCOPE_INLINE: null,
  SNAPSHOT_SHEETS: null,
  SNAPSHOT_ITEMS: null,
  SKIP_ANIMATED_LOOKUP: false,
  CSSOM_EPOCH: 0,
  LINK_EPOCH: 0,
};
