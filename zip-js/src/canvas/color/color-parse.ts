import {
  NAMED_COLORS,
  parseAlphaComponent,
  parseAngleToken,
  parseColorComponent,
  parseHexColor,
  parseNumberToken,
  parsePercentToken,
  splitColorArguments,
} from './color-base';
import type { ColorValue } from './color-base';
import { parseElementColor } from './color-modern';

export function parseRgbColor(inner: string): ColorValue | null {
  var args = splitColorArguments(inner);
  if (args === null) return null;
  var red = parseColorComponent(args.parts[0]!);
  var green = parseColorComponent(args.parts[1]!);
  var blue = parseColorComponent(args.parts[2]!);
  if (red === null || green === null || blue === null) return null;
  if (args.legacy) {
    var percentCount = 0;
    for (var i = 0; i < 3; i++) {
      var token = args.parts[i]!;
      if (token !== 'none' && token.charAt(token.length - 1) === '%') percentCount++;
      else if (parseNumberToken(token) === null) return null;
    }
    if (percentCount !== 0 && percentCount !== 3) return null;
  }
  var alpha: number | null = 1;
  if (args.alpha !== null) {
    alpha = parseAlphaComponent(args.alpha);
    if (alpha === null) return null;
  }
  return {
    r: Math.min(255, Math.max(0, red)),
    g: Math.min(255, Math.max(0, green)),
    b: Math.min(255, Math.max(0, blue)),
    a: Math.min(1, Math.max(0, alpha as number)),
  };
}

export function hslToRgb(hue: number, saturation: number, lightness: number) {
  var h = ((hue % 360) + 360) % 360;
  var s = Math.min(1, Math.max(0, saturation));
  var l = Math.min(1, Math.max(0, lightness));
  var c = (1 - Math.abs(2 * l - 1)) * s;
  var hp = h / 60;
  var x = c * (1 - Math.abs((hp % 2) - 1));
  var r = 0,
    g = 0,
    b = 0;
  if (hp < 1) {
    r = c;
    g = x;
  } else if (hp < 2) {
    r = x;
    g = c;
  } else if (hp < 3) {
    g = c;
    b = x;
  } else if (hp < 4) {
    g = x;
    b = c;
  } else if (hp < 5) {
    r = x;
    b = c;
  } else {
    r = c;
    b = x;
  }
  var m = l - c / 2;
  return { r: (r + m) * 255, g: (g + m) * 255, b: (b + m) * 255 };
}

export function parseHslColor(inner: string): ColorValue | null {
  var args = splitColorArguments(inner);
  if (args === null) return null;
  var hue = parseAngleToken(args.parts[0]!);
  if (hue === null) return null;
  var saturation = args.parts[1]! === 'none' ? 0 : parsePercentToken(args.parts[1]!);
  var lightness = args.parts[2]! === 'none' ? 0 : parsePercentToken(args.parts[2]!);
  if (saturation === null || lightness === null) return null;
  var alpha: number | null = 1;
  if (args.alpha !== null) {
    alpha = parseAlphaComponent(args.alpha);
    if (alpha === null) return null;
  }
  var rgb = hslToRgb(isFinite(hue) ? hue : 0, saturation / 100, lightness / 100);
  return {
    r: Math.min(255, Math.max(0, rgb.r)),
    g: Math.min(255, Math.max(0, rgb.g)),
    b: Math.min(255, Math.max(0, rgb.b)),
    a: Math.min(1, Math.max(0, alpha as number)),
  };
}

export function parseHwbColor(inner: string): ColorValue | null {
  var args = splitColorArguments(inner);
  if (args === null) return null;
  var hue = parseAngleToken(args.parts[0]!);
  if (hue === null) return null;
  var whiteness = args.parts[1]! === 'none' ? 0 : parsePercentToken(args.parts[1]!);
  var blackness = args.parts[2]! === 'none' ? 0 : parsePercentToken(args.parts[2]!);
  if (whiteness === null || blackness === null) return null;
  var alpha: number | null = 1;
  if (args.alpha !== null) {
    alpha = parseAlphaComponent(args.alpha);
    if (alpha === null) return null;
  }
  var w = whiteness / 100;
  var bl = blackness / 100;
  if (w + bl >= 1) {
    var grey = (w / (w + bl)) * 255;
    return { r: grey, g: grey, b: grey, a: Math.min(1, Math.max(0, alpha as number)) };
  }
  var rgb = hslToRgb(hue, 1, 0.5);
  var factor = 1 - w - bl;
  return {
    r: Math.min(255, ((rgb.r / 255) * factor + w) * 255),
    g: Math.min(255, ((rgb.g / 255) * factor + w) * 255),
    b: Math.min(255, ((rgb.b / 255) * factor + w) * 255),
    a: Math.min(1, Math.max(0, alpha as number)),
  };
}

// Splits text at commas that are not inside parentheses.
export function splitTopLevelCommas(text: string): string[] {
  var parts: string[] = [];
  var depth = 0;
  var start = 0;
  for (var index = 0; index < text.length; index++) {
    var character = text.charAt(index);
    if (character === '(') depth++;
    else if (character === ')') {
      if (depth > 0) depth--;
    } else if (character === ',' && depth === 0) {
      parts.push(text.slice(start, index));
      start = index + 1;
    }
  }
  parts.push(text.slice(start));
  return parts;
}

// Splits text at spaces that are not inside parentheses.
export function splitTopLevelWords(text: string): string[] {
  var words: string[] = [];
  var depth = 0;
  var token = '';
  for (var index = 0; index < text.length; index++) {
    var character = text.charAt(index);
    if (character === '(') {
      depth++;
      token += character;
    } else if (character === ')') {
      if (depth > 0) depth--;
      token += character;
    } else if (
      character === ' ' ||
      character === '\t' ||
      character === '\n' ||
      character === '\r' ||
      character === '\f'
    ) {
      if (depth === 0) {
        if (token !== '') {
          words.push(token);
          token = '';
        }
      } else {
        token += character;
      }
    } else {
      token += character;
    }
  }
  if (token !== '') words.push(token);
  return words;
}

export function clampUnit(value: number): number {
  if (!(value > 0)) return 0;
  if (value > 1) return 1;
  return value;
}

// An sRGB color in the CSS color() form: channels 0..1, alpha 0..1.
export function makeSrgbColor(
  red: number,
  green: number,
  blue: number,
  alpha?: number,
): ColorValue {
  var r = clampUnit(red),
    g = clampUnit(green),
    b = clampUnit(blue);
  var a = clampUnit(alpha === undefined ? 1 : alpha);
  return {
    r: r * 255,
    g: g * 255,
    b: b * 255,
    a: a,
    srgb: { r: r, g: g, b: b },
  };
}

export function srgbChannelValue(token: string): number | null {
  if (token === 'none') return 0;
  var percent = token.charAt(token.length - 1) === '%';
  var number = Number(percent ? token.slice(0, -1) : token);
  if (!isFinite(number)) return null;
  return percent ? number / 100 : number;
}

export function parseColorSpaceColor(inner: string): ColorValue | null {
  var words = splitTopLevelWords(inner.trim().toLowerCase());
  if (words.length < 4 || words[0]! !== 'srgb') return null;
  var red = srgbChannelValue(words[1]!);
  var green = srgbChannelValue(words[2]!);
  var blue = srgbChannelValue(words[3]!);
  if (red === null || green === null || blue === null) return null;
  var alpha = 1;
  if (words.length >= 6 && words[4]! === '/') {
    var slashAlpha = srgbChannelValue(words[5]!);
    if (slashAlpha === null) return null;
    alpha = slashAlpha;
  } else if (words.length !== 4) {
    return null;
  }
  return makeSrgbColor(red, green, blue, alpha);
}

// Parses a CSS color string. Returns a color object, { current: true },
// or null when the text is not a color this module supports.
export function parseColor(text: unknown): ColorValue | null {
  if (typeof text !== 'string') return null;
  var body = text.trim().toLowerCase();
  if (body === '') return null;
  if (body === 'transparent') return { r: 0, g: 0, b: 0, a: 0 };
  if (body === 'currentcolor') return { current: true } as unknown as ColorValue;
  if (body.charAt(0) === '#') return parseHexColor(body);
  var open = body.indexOf('(');
  if (open > 0 && body.indexOf(')', open) < 0) body += ')';
  if (open > 0 && body.charAt(body.length - 1) === ')') {
    var name = body.slice(0, open).trim();
    var inner = body.slice(open + 1, -1);
    if (name === 'rgb' || name === 'rgba') return parseRgbColor(inner);
    if (name === 'hsl' || name === 'hsla') return parseHslColor(inner);
    if (name === 'hwb') return parseHwbColor(inner);
    if (name === 'color') return parseColorSpaceColor(inner);
    return null;
  }
  var hex = (NAMED_COLORS as Record<string, string | undefined>)[body]!;
  if (typeof hex === 'string') return parseHexColor('#' + hex);
  var system = (SYSTEM_COLORS as Record<string, number[] | undefined>)[body]!;
  if (system !== undefined) return { r: system[0]!, g: system[1]!, b: system[2]!, a: 1 };
  return null;
}

export var SYSTEM_COLORS = {
  canvas: [255, 255, 255],
  canvastext: [0, 0, 0],
  linktext: [0, 0, 238],
  visitedtext: [85, 26, 139],
  activetext: [255, 0, 0],
  buttonface: [239, 239, 239],
  buttontext: [0, 0, 0],
  buttonborder: [118, 118, 118],
  field: [255, 255, 255],
  fieldtext: [0, 0, 0],
  highlight: [0, 120, 215],
  highlighttext: [255, 255, 255],
  mark: [255, 255, 0],
  marktext: [0, 0, 0],
  graytext: [109, 109, 109],
  accentcolor: [0, 120, 215],
  accentcolortext: [255, 255, 255],
  activeborder: [180, 180, 180],
  activecaption: [153, 180, 209],
  appworkspace: [171, 171, 171],
  background: [99, 99, 206],
  buttonhighlight: [255, 255, 255],
  buttonshadow: [160, 160, 160],
  captiontext: [0, 0, 0],
  inactiveborder: [244, 247, 252],
  inactivecaption: [191, 205, 219],
  inactivecaptiontext: [0, 0, 0],
  infobackground: [255, 255, 225],
  infotext: [0, 0, 0],
  menu: [240, 240, 240],
  menutext: [0, 0, 0],
  scrollbar: [200, 200, 200],
  threeddarkshadow: [105, 105, 105],
  threedface: [192, 192, 192],
  threedhighlight: [255, 255, 255],
  threedlightshadow: [227, 227, 227],
  threedshadow: [160, 160, 160],
  window: [255, 255, 255],
  windowframe: [100, 100, 100],
  windowtext: [0, 0, 0],
};

export function roundByte(value: number): number {
  if (!(value > 0)) return 0;
  if (value >= 255) return 255;
  return Math.round(value);
}

export function colorHexByte(value: number): string {
  var text = roundByte(value).toString(16);
  return text.length === 1 ? '0' + text : text;
}

export function numberText(value: number): string {
  var rounded = Math.round(value * 1000000) / 1000000;
  if (rounded === 0) rounded = 0;
  return String(rounded);
}

export function serializeColor(color: ColorValue): string {
  if (color.srgb !== undefined) {
    var text =
      'color(srgb ' +
      numberText(color.srgb.r) +
      ' ' +
      numberText(color.srgb.g) +
      ' ' +
      numberText(color.srgb.b);
    if (color.a < 1) text += ' / ' + numberText(color.a);
    return text + ')';
  }
  if (color.a >= 1) {
    return '#' + colorHexByte(color.r) + colorHexByte(color.g) + colorHexByte(color.b);
  }
  return (
    'rgba(' +
    roundByte(color.r) +
    ', ' +
    roundByte(color.g) +
    ', ' +
    roundByte(color.b) +
    ', ' +
    String(color.a) +
    ')'
  );
}

// Resolves `currentcolor` against the element that owns the canvas.
export function resolveCurrentColor(element: unknown): ColorValue {
  // An element outside the document has no parent to take the color from.
  if (element !== undefined && element !== null && (element as Element).isConnected === false) {
    return { r: 0, g: 0, b: 0, a: 1 };
  }
  try {
    if (typeof getComputedStyle === 'function' && element !== undefined && element !== null) {
      var computed = getComputedStyle(element as Element, null);
      if (computed && typeof computed.getPropertyValue === 'function') {
        var text = computed.getPropertyValue('color');
        var color = parseColor(text);
        if (color !== null && !(color as { current?: boolean }).current) return color;
      }
    }
  } catch (error) {
    // A style engine that throws for this element gives the initial color.
  }
  return { r: 0, g: 0, b: 0, a: 1 };
}

export function colorChannels(color: ColorValue): { r: number; g: number; b: number; a: number } {
  if (color.srgb !== undefined) {
    return {
      r: color.srgb.r,
      g: color.srgb.g,
      b: color.srgb.b,
      a: color.a === undefined ? 1 : color.a,
    };
  }
  return {
    r: clampUnit(color.r / 255),
    g: clampUnit(color.g / 255),
    b: clampUnit(color.b / 255),
    a: color.a === undefined ? 1 : color.a,
  };
}

export function parseLightDark(text: string, element: unknown): ColorValue | null {
  var open = text.indexOf('(');
  var close = text.lastIndexOf(')');
  if (open < 0 || close !== text.length - 1) return null;
  var parts = splitTopLevelCommas(text.slice(open + 1, close));
  if (parts.length !== 2) return null;
  var scheme = 'light';
  if (element !== null && element !== undefined) {
    try {
      if (typeof getComputedStyle === 'function') {
        var computed = getComputedStyle(element as Element, null);
        if (computed && typeof computed.getPropertyValue === 'function') {
          var found = String(computed.getPropertyValue('color-scheme') || '')
            .trim()
            .toLowerCase();
          if (found !== '' && found !== 'normal') {
            scheme = found.split(/\s+/)[0]! === 'dark' ? 'dark' : 'light';
          }
        }
      }
    } catch (error) {
      scheme = 'light';
    }
  }
  var light = parseElementColor(parts[0]!.trim(), element);
  var dark = parseElementColor(parts[1]!.trim(), element);
  if (light === null || dark === null) return null;
  return scheme === 'dark' ? dark : light;
}
