import { host as zipHost } from 'zip:host';
import { ELEMENT_MAP, PARENTS, isSvg } from './core.ts';
import type { SvgConstructor } from './core.ts';

export var CONSTRUCTORS: Record<string, SvgConstructor> = Object.create(null) as Record<
  string,
  SvgConstructor
>;
export var NAMES = Object.keys(PARENTS);

export function makeConstructor(name: string, parent: string | undefined) {
  var constructor = function (this: unknown) {
    throw new TypeError('Illegal constructor');
  };
  Object.defineProperty(constructor, 'name', { value: name, configurable: true });
  Object.defineProperty(constructor, 'length', { value: 0, configurable: true });
  var parentIsInterface = parent && parent !== 'Element';
  var parentPrototype = parentIsInterface ? CONSTRUCTORS[parent!]!.prototype : Element.prototype;
  constructor.prototype = Object.create(parentPrototype);
  Object.defineProperty(constructor, 'prototype', {
    value: constructor.prototype,
    writable: false,
    enumerable: false,
    configurable: false,
  });
  Object.setPrototypeOf(constructor, parentIsInterface ? CONSTRUCTORS[parent!]! : Element);
  Object.defineProperty(constructor.prototype, 'constructor', {
    value: constructor,
    writable: true,
    configurable: true,
  });
  Object.defineProperty(constructor.prototype, Symbol.toStringTag, {
    value: name,
    configurable: true,
  });
  Object.defineProperty(constructor, Symbol.hasInstance, {
    value: function (value: unknown) {
      if (value === null || typeof value !== 'object' || !isSvg(value)) return false;
      var current: string | null = interfaceOf((value as Element).localName);
      while (current !== null) {
        if (current === name) return true;
        current = PARENTS[current] || null;
      }
      return false;
    },
    configurable: true,
  });
  return constructor;
}

// The order of NAMES guarantees that a parent exists before its child; the
// table lists each child directly after its parent chain.
export function buildConstructors() {
  var pending = NAMES.slice();
  while (pending.length > 0) {
    var remaining: string[] = [];
    for (var index = 0; index < pending.length; index++) {
      var name = pending[index]!;
      var parent = PARENTS[name];
      if (parent !== 'Element' && CONSTRUCTORS[parent!] === undefined) {
        remaining.push(name);
        continue;
      }
      var constructor = makeConstructor(name, parent);
      CONSTRUCTORS[name] = constructor;
      Object.defineProperty(globalThis, name, {
        value: constructor,
        writable: true,
        enumerable: false,
        configurable: true,
      });
    }
    if (remaining.length === pending.length) break;
    pending = remaining;
  }
}
buildConstructors();

// ----- Enumeration constants -------------------------------------------

export function makeConstantsHolder(name: string, constants: Record<string, unknown>) {
  var constructor = function (this: unknown) {
    throw new TypeError('Illegal constructor');
  };
  Object.defineProperty(constructor, 'name', { value: name, configurable: true });
  Object.defineProperty(constructor.prototype, 'constructor', {
    value: constructor,
    writable: true,
    configurable: true,
  });
  Object.defineProperty(constructor.prototype, Symbol.toStringTag, {
    value: name,
    configurable: true,
  });
  Object.defineProperty(constructor, 'prototype', {
    writable: false,
    enumerable: false,
    configurable: false,
  });
  defineConstants(constructor, constants);
  return constructor;
}
export function defineConstants(constructor: SvgConstructor, constants: Record<string, unknown>) {
  for (var key in constants) {
    var descriptor = { value: constants[key], enumerable: true, configurable: false };
    Object.defineProperty(constructor, key, descriptor);
    Object.defineProperty(constructor.prototype, key, descriptor);
  }
}

defineConstants(CONSTRUCTORS['SVGComponentTransferFunctionElement']!, {
  SVG_FECOMPONENTTRANSFER_TYPE_UNKNOWN: 0,
  SVG_FECOMPONENTTRANSFER_TYPE_IDENTITY: 1,
  SVG_FECOMPONENTTRANSFER_TYPE_TABLE: 2,
  SVG_FECOMPONENTTRANSFER_TYPE_DISCRETE: 3,
  SVG_FECOMPONENTTRANSFER_TYPE_LINEAR: 4,
  SVG_FECOMPONENTTRANSFER_TYPE_GAMMA: 5,
});
defineConstants(CONSTRUCTORS['SVGFEBlendElement']!, {
  SVG_FEBLEND_MODE_UNKNOWN: 0,
  SVG_FEBLEND_MODE_NORMAL: 1,
  SVG_FEBLEND_MODE_MULTIPLY: 2,
  SVG_FEBLEND_MODE_SCREEN: 3,
  SVG_FEBLEND_MODE_DARKEN: 4,
  SVG_FEBLEND_MODE_LIGHTEN: 5,
  SVG_FEBLEND_MODE_OVERLAY: 6,
  SVG_FEBLEND_MODE_COLOR_DODGE: 7,
  SVG_FEBLEND_MODE_COLOR_BURN: 8,
  SVG_FEBLEND_MODE_HARD_LIGHT: 9,
  SVG_FEBLEND_MODE_SOFT_LIGHT: 10,
  SVG_FEBLEND_MODE_DIFFERENCE: 11,
  SVG_FEBLEND_MODE_EXCLUSION: 12,
  SVG_FEBLEND_MODE_HUE: 13,
  SVG_FEBLEND_MODE_SATURATION: 14,
  SVG_FEBLEND_MODE_COLOR: 15,
  SVG_FEBLEND_MODE_LUMINOSITY: 16,
});
defineConstants(CONSTRUCTORS['SVGFEColorMatrixElement']!, {
  SVG_FECOLORMATRIX_TYPE_UNKNOWN: 0,
  SVG_FECOLORMATRIX_TYPE_MATRIX: 1,
  SVG_FECOLORMATRIX_TYPE_SATURATE: 2,
  SVG_FECOLORMATRIX_TYPE_HUEROTATE: 3,
  SVG_FECOLORMATRIX_TYPE_LUMINANCETOALPHA: 4,
});
defineConstants(CONSTRUCTORS['SVGFECompositeElement']!, {
  SVG_FECOMPOSITE_OPERATOR_UNKNOWN: 0,
  SVG_FECOMPOSITE_OPERATOR_OVER: 1,
  SVG_FECOMPOSITE_OPERATOR_IN: 2,
  SVG_FECOMPOSITE_OPERATOR_OUT: 3,
  SVG_FECOMPOSITE_OPERATOR_ATOP: 4,
  SVG_FECOMPOSITE_OPERATOR_XOR: 5,
  SVG_FECOMPOSITE_OPERATOR_LIGHTER: 6,
  SVG_FECOMPOSITE_OPERATOR_ARITHMETIC: 7,
});
defineConstants(CONSTRUCTORS['SVGFEConvolveMatrixElement']!, {
  SVG_EDGEMODE_UNKNOWN: 0,
  SVG_EDGEMODE_DUPLICATE: 1,
  SVG_EDGEMODE_WRAP: 2,
  SVG_EDGEMODE_NONE: 3,
});
defineConstants(CONSTRUCTORS['SVGFEGaussianBlurElement']!, {
  SVG_EDGEMODE_UNKNOWN: 0,
  SVG_EDGEMODE_DUPLICATE: 1,
  SVG_EDGEMODE_WRAP: 2,
  SVG_EDGEMODE_NONE: 3,
});
defineConstants(CONSTRUCTORS['SVGFEDisplacementMapElement']!, {
  SVG_CHANNEL_UNKNOWN: 0,
  SVG_CHANNEL_R: 1,
  SVG_CHANNEL_G: 2,
  SVG_CHANNEL_B: 3,
  SVG_CHANNEL_A: 4,
});
defineConstants(CONSTRUCTORS['SVGFEMorphologyElement']!, {
  SVG_MORPHOLOGY_OPERATOR_UNKNOWN: 0,
  SVG_MORPHOLOGY_OPERATOR_ERODE: 1,
  SVG_MORPHOLOGY_OPERATOR_DILATE: 2,
});
defineConstants(CONSTRUCTORS['SVGFETurbulenceElement']!, {
  SVG_TURBULENCE_TYPE_UNKNOWN: 0,
  SVG_TURBULENCE_TYPE_FRACTALNOISE: 1,
  SVG_TURBULENCE_TYPE_TURBULENCE: 2,
  SVG_STITCHTYPE_UNKNOWN: 0,
  SVG_STITCHTYPE_STITCH: 1,
  SVG_STITCHTYPE_NOSTITCH: 2,
});
defineConstants(CONSTRUCTORS['SVGGradientElement']!, {
  SVG_SPREADMETHOD_UNKNOWN: 0,
  SVG_SPREADMETHOD_PAD: 1,
  SVG_SPREADMETHOD_REFLECT: 2,
  SVG_SPREADMETHOD_REPEAT: 3,
});
defineConstants(CONSTRUCTORS['SVGMarkerElement']!, {
  SVG_MARKERUNITS_UNKNOWN: 0,
  SVG_MARKERUNITS_USERSPACEONUSE: 1,
  SVG_MARKERUNITS_STROKEWIDTH: 2,
  SVG_MARKER_ORIENT_UNKNOWN: 0,
  SVG_MARKER_ORIENT_AUTO: 1,
  SVG_MARKER_ORIENT_ANGLE: 2,
  SVG_MARKER_ORIENT_AUTO_START_REVERSE: 3,
});
defineConstants(CONSTRUCTORS['SVGTextContentElement']!, {
  LENGTHADJUST_UNKNOWN: 0,
  LENGTHADJUST_SPACING: 1,
  LENGTHADJUST_SPACINGANDGLYPHS: 2,
});
defineConstants(CONSTRUCTORS['SVGTextPathElement']!, {
  TEXTPATH_METHODTYPE_UNKNOWN: 0,
  TEXTPATH_METHODTYPE_ALIGN: 1,
  TEXTPATH_METHODTYPE_STRETCH: 2,
  TEXTPATH_SPACINGTYPE_UNKNOWN: 0,
  TEXTPATH_SPACINGTYPE_AUTO: 1,
  TEXTPATH_SPACINGTYPE_EXACT: 2,
  TEXTPATH_SIDETYPE_UNKNOWN: 0,
  TEXTPATH_SIDETYPE_LEFT: 1,
  TEXTPATH_SIDETYPE_RIGHT: 2,
});
Object.defineProperty(globalThis, 'SVGUnitTypes', {
  value: makeConstantsHolder('SVGUnitTypes', {
    SVG_UNIT_TYPE_UNKNOWN: 0,
    SVG_UNIT_TYPE_USERSPACEONUSE: 1,
    SVG_UNIT_TYPE_OBJECTBOUNDINGBOX: 2,
  }),
  writable: true,
  enumerable: false,
  configurable: true,
});

export function interfaceOf(localName: string): string {
  return ELEMENT_MAP[localName] || 'SVGElement';
}
(zipHost as unknown as { __zipSvgClassGet: unknown }).__zipSvgClassGet = function (
  element: Element,
) {
  return zipHost.__zipSvgAnimatedString(element, 'class');
};
(zipHost as unknown as { __zipSvgClassSet: unknown }).__zipSvgClassSet = function (
  element: Element,
  value: unknown,
) {
  (zipHost.__zipSvgAnimatedString(element, 'class') as { baseVal: unknown }).baseVal = value;
};
(zipHost as unknown as { __zipSvgInterfaceConstructor: unknown }).__zipSvgInterfaceConstructor =
  function (element: { localName: string }) {
    if (!isSvg(element)) return null;
    return CONSTRUCTORS[interfaceOf(element.localName)] || CONSTRUCTORS['SVGElement'];
  };
(zipHost as unknown as { __zipSvgInterfaceName: unknown }).__zipSvgInterfaceName =
  function (element: { localName: string }) {
    if (!isSvg(element)) return 'Element';
    return interfaceOf(element.localName);
  };

// ----- Element property reflection ------------------------------------

export interface PropertySpec {
  kind: string;
  attr?: string | undefined;
  defaultValue?: unknown;
  index?: number | undefined;
  integer?: boolean | undefined;
  defaultX?: unknown;
  defaultY?: unknown;
  initial?: unknown;
  values?: unknown;
  orient?: boolean | undefined;
}
export type PropertyTable = Record<string, PropertySpec>;
export interface PairEntry {
  attr: string;
  x: string;
  y: string;
  integer?: boolean | undefined;
  defaultX?: unknown;
  defaultY?: unknown;
}
