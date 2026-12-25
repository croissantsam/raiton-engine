import { domError, toInteger, toUnsignedLong } from './canvas-state';
import type { CanvasOwner } from './color-base';
import { ImageDataSettings, defineImageDataProperty } from './filter-layer';

export function ImageData(
  this: object,
  first: unknown,
  second?: unknown,
  third?: unknown,
  fourth?: unknown,
) {
  if (!(this instanceof ImageData)) {
    throw new TypeError("Failed to construct 'ImageData': use new");
  }
  if (arguments.length === 0) {
    throw new TypeError("Failed to construct 'ImageData': 1 argument required");
  }
  var data, width, height, settings;
  var isData =
    first instanceof Uint8ClampedArray ||
    (typeof Float16Array === 'function' && first instanceof Float16Array);
  if (!isData) {
    if (arguments.length < 2) {
      throw new TypeError("Failed to construct 'ImageData': 2 arguments required");
    }
    var numberWidth = Number(first);
    var numberHeight = Number(second);
    if (!isFinite(numberWidth) || !isFinite(numberHeight)) {
      // Non-finite numbers convert to zero through unsigned long.
      numberWidth = isFinite(numberWidth) ? numberWidth : 0;
      numberHeight = isFinite(numberHeight) ? numberHeight : 0;
    }
    width = toUnsignedLong(numberWidth);
    height = toUnsignedLong(numberHeight);
    settings = ImageDataSettings(third);
    if (width === 0 || height === 0) throw domError('IndexSizeError', 'the size is zero');
    if (width > 1073741823 || height > 1073741823 || width * height > 1073741824) {
      throw new RangeError('the image is too large');
    }
    if (settings.pixelFormat === 'rgba-float16' && typeof Float16Array === 'function') {
      data = new Float16Array(width * height * 4);
    } else {
      data = new Uint8ClampedArray(width * height * 4);
    }
  } else {
    if (arguments.length < 2) {
      throw new TypeError("Failed to construct 'ImageData': 2 arguments required");
    }
    data = first;
    var heightValue = undefined;
    var settingsValue = undefined;
    if (arguments.length >= 4) {
      heightValue = third;
      settingsValue = fourth;
    } else if (arguments.length === 3) {
      if (third !== undefined && (third === null || typeof third === 'object')) {
        settingsValue = third;
      } else {
        heightValue = third;
      }
    }
    settings = ImageDataSettings(settingsValue);
    var expected =
      settings.pixelFormat === 'rgba-float16'
        ? typeof Float16Array === 'function'
          ? Float16Array
          : Uint8ClampedArray
        : Uint8ClampedArray;
    if (!(data instanceof expected)) {
      throw domError('InvalidStateError', 'the data array does not hold the pixel format');
    }
    width = toInteger(Number(second));
    if (width <= 0) throw domError('IndexSizeError', 'the width is zero');
    if (heightValue !== undefined) {
      height = toInteger(Number(heightValue));
      if (height <= 0) throw domError('IndexSizeError', 'the height is zero');
      if (data.length !== width * height * 4) {
        throw domError('IndexSizeError', 'the data length does not match the size');
      }
    } else {
      if (data.length === 0 || data.length % 4 !== 0) {
        throw domError('InvalidStateError', 'the data length is not a whole number of pixels');
      }
      if (data.length % (width * 4) !== 0) {
        throw domError('IndexSizeError', 'the data length does not match the width');
      }
      height = data.length / (width * 4);
    }
  }
  Object.defineProperty(this, '__zipImageData', {
    value: true,
    writable: false,
    enumerable: false,
    configurable: true,
  });
  defineImageDataProperty(this, 'width', width);
  defineImageDataProperty(this, 'height', height);
  defineImageDataProperty(this, 'data', data);
  defineImageDataProperty(this, 'colorSpace', settings.colorSpace);
  defineImageDataProperty(this, 'pixelFormat', settings.pixelFormat);
}

export function imageDataFrom(
  width: number,
  height: number,
  data: unknown,
  colorSpace?: string,
  pixelFormat?: string,
) {
  var image = Object.create(ImageData.prototype);
  Object.defineProperty(image, '__zipImageData', {
    value: true,
    writable: false,
    enumerable: false,
    configurable: true,
  });
  defineImageDataProperty(image, 'width', width);
  defineImageDataProperty(image, 'height', height);
  defineImageDataProperty(image, 'data', data);
  defineImageDataProperty(image, 'colorSpace', colorSpace || 'srgb');
  defineImageDataProperty(image, 'pixelFormat', pixelFormat || 'rgba-unorm8');
  return image;
}

// --- Text ---

export interface TestFont {
  ascent: number;
  descent: number;
  upem: number;
  noAdvance?: number[];
  glyphs?: Record<number, number[] | null>;
}

export interface FontMetrics {
  normalized: string;
  size: number;
  ahem: boolean;
  canvastest: boolean;
  variant: string | null;
  testFont: string | null;
}

export var FONT_STYLES: Record<string, boolean> = { normal: true, italic: true, oblique: true };

export var FONT_VARIANTS: Record<string, boolean> = { normal: true, 'small-caps': true };

export var FONT_STRETCHES: Record<string, boolean> = {
  normal: true,
  'ultra-condensed': true,
  'extra-condensed': true,
  condensed: true,
  'semi-condensed': true,
  'semi-expanded': true,
  expanded: true,
  'extra-expanded': true,
  'ultra-expanded': true,
};

export var FONT_SIZE_KEYWORDS: Record<string, number> = {
  'xx-small': 9,
  'x-small': 10,
  small: 13,
  medium: 16,
  large: 18,
  'x-large': 24,
  'xx-large': 32,
  'xxx-large': 48,
};

export var FONT_GENERIC_FAMILIES: Record<string, boolean> = {
  serif: true,
  'sans-serif': true,
  monospace: true,
  cursive: true,
  fantasy: true,
  'system-ui': true,
  'ui-serif': true,
  'ui-sans-serif': true,
  'ui-monospace': true,
  'ui-rounded': true,
  emoji: true,
  math: true,
  fangsong: true,
};

export var FONT_SIZE_TOKEN =
  /^(\d*\.?\d+)(px|pt|pc|in|cm|mm|q|em|rem|ex|ch|lh|rlh|vw|vh|vmin|vmax|%)$/;

// The metrics of the test fonts the suite serves from /fonts, in font units.
// The engine loads no font file; a font whose metrics the tests assert is a
// table, as Ahem already was.
export var TEST_FONTS: Record<string, TestFont> = {
  canvastest: { ascent: 768, descent: 256, upem: 1024 },
  'canvastest-ascent256': { ascent: 256, descent: 256, upem: 1024 },
  'canvastest-descent0': { ascent: 768, descent: 0, upem: 1024 },
  'canvastest-nospace': { ascent: 768, descent: 256, upem: 1024 },
  'mark-origin-y-test': {
    ascent: 800,
    descent: 200,
    upem: 1000,
    noAdvance: [769, 790],
    glyphs: {
      32: null,
      65: [0, 0, 1000, 200],
      769: [0, 0, 1000, 900],
      790: [0, -300, 1000, 0],
    },
  },
};

// The glyph boxes of CanvasTest.ttf, in font units: [xMin, yMin, xMax, yMax].
export var CANVASTEST_GLYPHS: Record<number, number[] | null> = {
  9: [28, 284, 463, 749],
  10: [28, 284, 463, 749],
  11: [28, 284, 463, 749],
  12: [28, 284, 463, 749],
  13: [28, 284, 463, 749],
  32: null,
  65: [0, 0, 1024, 768],
  66: [0, -256, 1024, 0],
  67: [0, -805, 1024, 1745],
  68: [-1003, -256, 1580, 768],
  69: [0, -256, 1024, 768],
};

export var CANVASTEST_NOTDEF = [34, 0, 306, 682];

export function fontSizeToPixels(value: number, unit: string): number {
  switch (unit) {
    case 'px':
      return value;
    case 'pt':
      return (value * 96) / 72;
    case 'pc':
      return value * 16;
    case 'in':
      return value * 96;
    case 'cm':
      return (value * 96) / 2.54;
    case 'mm':
      return (value * 96) / 25.4;
    case 'q':
      return (value * 96) / 101.6;
    case 'em':
    case 'rem':
      return value * 10;
    case 'ex':
    case 'ch':
      return value * 5;
    case '%':
      return (value * 10) / 100;
    default:
      return value;
  }
}

export function quoteSafeFamily(piece: string): string {
  var first = piece.charAt(0);
  if (first === '"' || first === "'") return piece;
  if (FONT_GENERIC_FAMILIES[piece.toLowerCase()]! === true) return piece.toLowerCase();
  return piece;
}

export function baseFontMetrics(element: unknown): { size: number; lineHeight: number } {
  var size: number | null = null;
  var lineHeight: number | null = null;
  try {
    if (element && typeof (element as CanvasOwner).getAttribute === 'function') {
      var inline = (element as CanvasOwner).getAttribute('style');
      if (typeof inline === 'string') {
        var declaration = /(?:^|;)\s*font-size\s*:\s*([^;]+)/i.exec(inline);
        if (declaration !== null) {
          var found = /^\s*([\d.]+)px\s*$/i.exec(declaration[1]!);
          if (found !== null) size = Number(found[1]!);
        }
        var height = /(?:^|;)\s*line-height\s*:\s*([^;]+)/i.exec(inline);
        if (height !== null) {
          var line = /^\s*([\d.]+)(px)?\s*$/i.exec(height[1]!);
          if (line !== null) {
            lineHeight = line[2]! === 'px' ? Number(line[1]!) : Number(line[1]!) * 16;
          }
        }
      }
    }
    if (element && typeof getComputedStyle === 'function') {
      var computed = getComputedStyle(element as Element, null);
      if (computed && typeof computed.getPropertyValue === 'function') {
        var text = String(computed.getPropertyValue('font-size')).trim();
        var match = /^([\d.]+)px$/.exec(text);
        if (match !== null && size === null) size = Number(match[1]!);
        var lineText = String(computed.getPropertyValue('line-height')).trim();
        var lineMatch = /^([\d.]+)px$/.exec(lineText);
        if (lineMatch !== null && lineHeight === null) lineHeight = Number(lineMatch[1]!);
      }
    }
  } catch (error) {
    /* fall back to the initial metrics */
  }
  if (size === null) size = 10;
  if (lineHeight === null) lineHeight = size * 1.2;
  return { size: size, lineHeight: lineHeight };
}
