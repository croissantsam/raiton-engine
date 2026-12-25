import { host as zipHost } from 'zip:host';
import { ELEMENT_MAP } from './core.ts';
import type { PairEntry, PropertySpec, PropertyTable } from './constructors.ts';

export var ELEMENT_PROPS: Record<string, PropertyTable> = Object.create(null) as Record<
  string,
  PropertyTable
>;
export function props(localName: string): PropertyTable {
  var table = ELEMENT_PROPS[localName];
  if (table === undefined) {
    table = Object.create(null) as PropertyTable;
    ELEMENT_PROPS[localName] = table;
  }
  return table;
}
export function addProps(localNames: string[], entries: Record<string, PropertySpec>) {
  localNames.forEach(function (localName: string) {
    var table = props(localName);
    for (var name in entries) table[name] = entries[name]!;
  });
}
export function addLengths(localNames: string[], values: Record<string, unknown>) {
  localNames.forEach(function (localName: string) {
    var table = props(localName);
    for (var name in values) {
      table[name] = { kind: 'length', attr: name, defaultValue: values[name] };
    }
  });
}
export function addNumbers(localNames: string[], values: Record<string, unknown>) {
  localNames.forEach(function (localName: string) {
    var table = props(localName);
    for (var name in values) {
      table[name] = { kind: 'number', attr: name, defaultValue: values[name] };
    }
  });
}
export function addInteger(localNames: string[], values: Record<string, unknown>) {
  localNames.forEach(function (localName: string) {
    var table = props(localName);
    for (var name in values) {
      table[name] = { kind: 'integer', attr: name, defaultValue: values[name] };
    }
  });
}
export function addAngles(
  localNames: string[],
  values: Record<string, { attr: string; defaultValue?: unknown }>,
) {
  localNames.forEach(function (localName: string) {
    var table = props(localName);
    for (var name in values) {
      var entry = values[name]!;
      table[name] = { kind: 'angle', attr: entry.attr, defaultValue: entry.defaultValue || '0' };
    }
  });
}
export function addStrings(localNames: string[], values: Record<string, unknown>) {
  localNames.forEach(function (localName: string) {
    var table = props(localName);
    for (var name in values) {
      var attr = typeof values[name] === 'string' ? (values[name] as string) : name;
      table[name] = { kind: 'string', attr: attr };
    }
  });
}
export function addEnums(localNames: string[], entries: Record<string, PropertySpec>) {
  localNames.forEach(function (localName: string) {
    var table = props(localName);
    for (var name in entries) table[name] = entries[name]!;
  });
}
export function addPairs(localNames: string[], entries: PairEntry[]) {
  localNames.forEach(function (localName: string) {
    var table = props(localName);
    entries.forEach(function (entry: PairEntry) {
      var kind = entry.integer ? 'pairInteger' : 'pair';
      var integer = entry.integer === true;
      table[entry.x] = {
        kind: kind,
        attr: entry.attr,
        index: 0,
        integer: integer,
        defaultX: entry.defaultX,
        defaultY: entry.defaultY,
      };
      table[entry.y] = {
        kind: kind,
        attr: entry.attr,
        index: 1,
        integer: integer,
        defaultX: entry.defaultX,
        defaultY: entry.defaultY,
      };
    });
  });
}

addLengths(['circle'], { cx: '0', cy: '0', r: '0' });
addLengths(['ellipse'], { cx: '0', cy: '0', rx: '0', ry: '0' });
addLengths(['line'], { x1: '0', y1: '0', x2: '0', y2: '0' });
addLengths(['rect'], { x: '0', y: '0', width: '0', height: '0', rx: '0', ry: '0' });
addLengths(['svg', 'symbol'], { x: '0', y: '0', width: '100%', height: '100%' });
addLengths(['use', 'image', 'foreignObject'], { x: '0', y: '0', width: '0', height: '0' });
addLengths(['marker'], { refX: '0', refY: '0', markerWidth: '3', markerHeight: '3' });
addLengths(['mask'], { x: '-10%', y: '-10%', width: '120%', height: '120%' });
addLengths(['pattern'], { x: '0', y: '0', width: '0', height: '0' });
addLengths(['filter'], { x: '-10%', y: '-10%', width: '120%', height: '120%' });
addLengths(['linearGradient'], { x1: '0%', y1: '0%', x2: '100%', y2: '0%' });
addLengths(['radialGradient'], {
  cx: '50%',
  cy: '50%',
  r: '50%',
  fx: '50%',
  fy: '50%',
  fr: '0%',
});
export var UNIT_VALUES: Record<number, string> = { 1: 'userSpaceOnUse', 2: 'objectBoundingBox' };
addEnums(['clipPath'], {
  clipPathUnits: { kind: 'enum', attr: 'clipPathUnits', initial: 1, values: UNIT_VALUES },
});
addEnums(['feFuncA', 'feFuncB', 'feFuncG', 'feFuncR'], {
  type: {
    kind: 'enum',
    attr: 'type',
    initial: 1,
    values: { 1: 'identity', 2: 'table', 3: 'discrete', 4: 'linear', 5: 'gamma' },
  },
});
addEnums(['feBlend'], {
  mode: {
    kind: 'enum',
    attr: 'mode',
    initial: 1,
    values: {
      1: 'normal',
      2: 'multiply',
      3: 'screen',
      4: 'darken',
      5: 'lighten',
      6: 'overlay',
      7: 'color-dodge',
      8: 'color-burn',
      9: 'hard-light',
      10: 'soft-light',
      11: 'difference',
      12: 'exclusion',
      13: 'hue',
      14: 'saturation',
      15: 'color',
      16: 'luminosity',
    },
  },
});
addEnums(['feColorMatrix'], {
  type: {
    kind: 'enum',
    attr: 'type',
    initial: 1,
    values: { 1: 'matrix', 2: 'saturate', 3: 'hueRotate', 4: 'luminanceToAlpha' },
  },
});
addEnums(['feComposite'], {
  operator: {
    kind: 'enum',
    attr: 'operator',
    initial: 1,
    values: { 1: 'over', 2: 'in', 3: 'out', 4: 'atop', 5: 'xor', 6: 'lighter', 7: 'arithmetic' },
  },
});
addEnums(['feConvolveMatrix'], {
  edgeMode: {
    kind: 'enum',
    attr: 'edgeMode',
    initial: 1,
    values: { 1: 'duplicate', 2: 'wrap', 3: 'none' },
  },
});
addEnums(['feGaussianBlur'], {
  edgeMode: {
    kind: 'enum',
    attr: 'edgeMode',
    initial: 3,
    values: { 1: 'duplicate', 2: 'wrap', 3: 'none' },
  },
});
addEnums(['feDisplacementMap'], {
  xChannelSelector: {
    kind: 'enum',
    attr: 'xChannelSelector',
    initial: 4,
    values: { 1: 'R', 2: 'G', 3: 'B', 4: 'A' },
  },
  yChannelSelector: {
    kind: 'enum',
    attr: 'yChannelSelector',
    initial: 4,
    values: { 1: 'R', 2: 'G', 3: 'B', 4: 'A' },
  },
});
addEnums(['feMorphology'], {
  operator: { kind: 'enum', attr: 'operator', initial: 1, values: { 1: 'erode', 2: 'dilate' } },
});
addEnums(['feTurbulence'], {
  type: {
    kind: 'enum',
    attr: 'type',
    initial: 2,
    values: { 1: 'fractalNoise', 2: 'turbulence' },
  },
  stitchTiles: {
    kind: 'enum',
    attr: 'stitchTiles',
    initial: 2,
    values: { 1: 'stitch', 2: 'noStitch' },
  },
});
addEnums(['filter'], {
  filterUnits: { kind: 'enum', attr: 'filterUnits', initial: 2, values: UNIT_VALUES },
  primitiveUnits: { kind: 'enum', attr: 'primitiveUnits', initial: 1, values: UNIT_VALUES },
});
addEnums(['linearGradient', 'radialGradient'], {
  gradientUnits: { kind: 'enum', attr: 'gradientUnits', initial: 2, values: UNIT_VALUES },
  spreadMethod: {
    kind: 'enum',
    attr: 'spreadMethod',
    initial: 1,
    values: { 1: 'pad', 2: 'reflect', 3: 'repeat' },
  },
});
addEnums(['marker'], {
  markerUnits: {
    kind: 'enum',
    attr: 'markerUnits',
    initial: 2,
    values: { 1: 'userSpaceOnUse', 2: 'strokeWidth' },
  },
  orientType: { kind: 'enum', attr: 'orient', initial: 2, orient: true, values: {} },
});
addEnums(['mask'], {
  maskUnits: { kind: 'enum', attr: 'maskUnits', initial: 2, values: UNIT_VALUES },
  maskContentUnits: { kind: 'enum', attr: 'maskContentUnits', initial: 1, values: UNIT_VALUES },
});
addEnums(['pattern'], {
  patternUnits: { kind: 'enum', attr: 'patternUnits', initial: 2, values: UNIT_VALUES },
  patternContentUnits: {
    kind: 'enum',
    attr: 'patternContentUnits',
    initial: 1,
    values: UNIT_VALUES,
  },
});
addEnums(['text', 'tspan', 'textPath'], {
  lengthAdjust: {
    kind: 'enum',
    attr: 'lengthAdjust',
    initial: 1,
    values: { 1: 'spacing', 2: 'spacingAndGlyphs' },
  },
});
addEnums(['textPath'], {
  method: { kind: 'enum', attr: 'method', initial: 1, values: { 1: 'align', 2: 'stretch' } },
  spacing: { kind: 'enum', attr: 'spacing', initial: 2, values: { 1: 'auto', 2: 'exact' } },
  side: { kind: 'enum', attr: 'side', initial: 1, values: { 1: 'left', 2: 'right' } },
});

addLengths(['text', 'tspan', 'textPath'], { textLength: '0' });
addLengths(['textPath'], { startOffset: '0' });
export var PRIMITIVES = [
  'feBlend',
  'feColorMatrix',
  'feComponentTransfer',
  'feComposite',
  'feConvolveMatrix',
  'feDiffuseLighting',
  'feDisplacementMap',
  'feDropShadow',
  'feFlood',
  'feGaussianBlur',
  'feImage',
  'feMerge',
  'feMorphology',
  'feOffset',
  'feSpecularLighting',
  'feTile',
  'feTurbulence',
];
addLengths(PRIMITIVES, { x: '0%', y: '0%', width: '100%', height: '100%' });
addStrings(PRIMITIVES.concat(['feConvolveMatrix']), { result: 'result' });

export var GEOMETRY = ['circle', 'ellipse', 'line', 'path', 'polygon', 'polyline', 'rect'];
addNumbers(GEOMETRY, { pathLength: 0 });
addNumbers(['stop'], { offset: 0 });
addNumbers(['feFuncA', 'feFuncB', 'feFuncG', 'feFuncR'], {
  slope: 1,
  intercept: 0,
  amplitude: 1,
  exponent: 1,
  offset: 0,
});
addNumbers(['feComposite'], { k1: 0, k2: 0, k3: 0, k4: 0 });
addNumbers(['feConvolveMatrix'], { divisor: 1, bias: 0 });
props('feConvolveMatrix')['kernelMatrix'] = { kind: 'numberList', attr: 'kernelMatrix' };
addInteger(['feConvolveMatrix'], { targetX: 0, targetY: 0 });
addInteger(['feTurbulence'], { numOctaves: 1 });
addNumbers(['feDiffuseLighting'], { surfaceScale: 1, diffuseConstant: 1 });
addNumbers(['feDisplacementMap'], { scale: 0 });
addNumbers(['feDistantLight'], { azimuth: 0, elevation: 0 });
addNumbers(['feDropShadow'], { dx: 2, dy: 2 });
addNumbers(['fePointLight'], { x: 0, y: 0, z: 0 });
addNumbers(['feSpotLight'], {
  x: 0,
  y: 0,
  z: 0,
  pointsAtX: 0,
  pointsAtY: 0,
  pointsAtZ: 0,
  specularExponent: 1,
  limitingConeAngle: 0,
});
addNumbers(['feSpecularLighting'], { surfaceScale: 1, specularConstant: 1, specularExponent: 1 });
addNumbers(['feTurbulence'], { seed: 0 });
addNumbers(['feOffset'], { dx: 0, dy: 0 });
addAngles(['marker'], { orientAngle: { attr: 'orient', defaultValue: '0' } });
['svg', 'symbol', 'marker', 'pattern', 'view', 'image', 'feImage'].forEach(function (localName) {
  props(localName)['viewBox'] = { kind: 'rect', attr: 'viewBox' };
  props(localName)['preserveAspectRatio'] = {
    kind: 'preserveAspectRatio',
    attr: 'preserveAspectRatio',
  };
});
addPairs(
  ['feGaussianBlur'],
  [{ attr: 'stdDeviation', x: 'stdDeviationX', y: 'stdDeviationY', defaultX: 0, defaultY: 0 }],
);
addPairs(
  ['feDropShadow'],
  [{ attr: 'stdDeviation', x: 'stdDeviationX', y: 'stdDeviationY', defaultX: 2, defaultY: 2 }],
);
addPairs(
  ['feMorphology'],
  [{ attr: 'radius', x: 'radiusX', y: 'radiusY', defaultX: 0, defaultY: 0 }],
);
addPairs(
  ['feTurbulence'],
  [{ attr: 'baseFrequency', x: 'baseFrequencyX', y: 'baseFrequencyY', defaultX: 0, defaultY: 0 }],
);
addPairs(
  ['feConvolveMatrix'],
  [{ attr: 'order', x: 'orderX', y: 'orderY', defaultX: 3, defaultY: 3, integer: true }],
);
addPairs(
  ['feConvolveMatrix', 'feDiffuseLighting', 'feSpecularLighting'],
  [
    {
      attr: 'kernelUnitLength',
      x: 'kernelUnitLengthX',
      y: 'kernelUnitLengthY',
      defaultX: 0,
      defaultY: 0,
    },
  ],
);

props('a')['target'] = { kind: 'string', attr: 'target' };
props('a')['hreflang'] = { kind: 'plain', attr: 'hreflang' };
props('a')['type'] = { kind: 'plain', attr: 'type' };
props('a')['rel'] = { kind: 'plain', attr: 'rel' };
props('a')['ping'] = { kind: 'plain', attr: 'ping' };
props('a')['download'] = { kind: 'plain', attr: 'download' };
props('a')['referrerPolicy'] = { kind: 'referrerPolicy', attr: 'referrerpolicy' };
props('marker')['orient'] = { kind: 'plain', attr: 'orient' };
addStrings(['a', 'script'], { href: 'href' });
props('script')['type'] = { kind: 'plain', attr: 'type' };
props('script')['async'] = { kind: 'reflectedBoolean', attr: 'async' };
props('script')['referrerPolicy'] = { kind: 'referrerPolicy', attr: 'referrerpolicy' };
props('script')['crossOrigin'] = { kind: 'crossOrigin', attr: 'crossorigin' };
props('style')['media'] = { kind: 'plain', attr: 'media' };
props('style')['title'] = { kind: 'plain', attr: 'title' };
props('style')['type'] = { kind: 'plain', attr: 'type' };
props('style')['disabled'] = { kind: 'reflectedBoolean', attr: 'disabled' };
props('image')['referrerPolicy'] = { kind: 'referrerPolicy', attr: 'referrerpolicy' };
props('image')['fetchPriority'] = { kind: 'fetchPriority', attr: 'fetchpriority' };
props('image')['crossOrigin'] = { kind: 'crossOrigin', attr: 'crossorigin' };
addStrings(
  [
    'image',
    'use',
    'feImage',
    'linearGradient',
    'radialGradient',
    'pattern',
    'filter',
    'textPath',
    'animate',
    'set',
    'animateMotion',
    'animateTransform',
    'mpath',
  ],
  { href: 'href' },
);

['feConvolveMatrix'].forEach(function (localName) {
  props(localName)['preserveAlpha'] = { kind: 'boolean', attr: 'preserveAlpha' };
});

// className is an SVGAnimatedString on every SVG element.
addStrings(Object.keys(ELEMENT_MAP), { className: 'class' });
['text', 'tspan'].forEach(function (localName) {
  var table = props(localName);
  ['x', 'y', 'dx', 'dy'].forEach(function (name) {
    table[name] = { kind: 'lengthList', attr: name };
  });
  table['rotate'] = { kind: 'numberList', attr: 'rotate' };
});
['polyline', 'polygon'].forEach(function (localName) {
  props(localName)['points'] = { kind: 'points', attr: 'points' };
  props(localName)['animatedPoints'] = { kind: 'animatedPoints', attr: 'points' };
});
Object.keys(ELEMENT_MAP).forEach(function (localName) {
  var table = props(localName);
  if (table['transform'] === undefined) {
    table['transform'] = { kind: 'transformList', attr: 'transform' };
  }
  if (table['requiredExtensions'] === undefined) {
    table['requiredExtensions'] = { kind: 'stringList', attr: 'requiredExtensions' };
  }
  if (table['systemLanguage'] === undefined) {
    table['systemLanguage'] = { kind: 'stringList', attr: 'systemLanguage' };
  }
});
props('linearGradient')['gradientTransform'] = {
  kind: 'transformList',
  attr: 'gradientTransform',
};
props('radialGradient')['gradientTransform'] = {
  kind: 'transformList',
  attr: 'gradientTransform',
};
props('pattern')['patternTransform'] = { kind: 'transformList', attr: 'patternTransform' };

export function findProperty(element: Element, name: string): PropertySpec | undefined {
  var table = ELEMENT_PROPS[element.localName];
  if (table === undefined) return undefined;
  return table[name];
}

export function parseNumber(text: string) {
  return zipHost.__zipSvgParseNumber(text) as number | null;
}
export function parseInteger(text: string) {
  return zipHost.__zipSvgParseInteger(text) as number | null;
}
export function parsePair(raw: unknown, spec: PropertySpec, animatedOnly: boolean) {
  var defaults: unknown[] = [spec.defaultX, spec.defaultY];
  if (raw === null) return defaults;
  var text = String(raw).replace(/^[\t\n\f\r ]+|[\t\n\f\r ]+$/g, '');
  if (text === '') return defaults;
  var parts = text.split(/[\s,]+/);
  if (parts.length > 2) return defaults;
  var strictInteger = spec.integer && !animatedOnly;
  var first: number | null = strictInteger ? parseInteger(parts[0]!) : parseNumber(parts[0]!);
  if (first === null) return defaults;
  if (spec.integer && animatedOnly) first = Math.round(first);
  if (parts.length === 1) return [first, first];
  var second: number | null = strictInteger ? parseInteger(parts[1]!) : parseNumber(parts[1]!);
  if (second === null) return defaults;
  if (spec.integer && animatedOnly) second = Math.round(second);
  return [first, second];
}
