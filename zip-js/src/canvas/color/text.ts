import { ensureSurface } from './canvas-state';
import type { CanvasContextLike, CanvasState } from './color-base';
import {
  CANVASTEST_GLYPHS,
  CANVASTEST_NOTDEF,
  FONT_SIZE_KEYWORDS,
  FONT_SIZE_TOKEN,
  FONT_STRETCHES,
  FONT_STYLES,
  FONT_VARIANTS,
  TEST_FONTS,
  fontSizeToPixels,
  quoteSafeFamily,
} from './image-data';
import type { FontMetrics, TestFont } from './image-data';

export function normalizeFont(
  text: string,
  baseSize?: number,
  baseLineHeight?: number,
): FontMetrics | null {
  var base = baseSize === undefined ? 10 : baseSize;
  if (baseLineHeight === undefined) baseLineHeight = base * 1.2;
  var raw = text.trim().replace(/\s+/g, ' ');
  if (raw === '') return null;
  var lower = raw.toLowerCase();
  if (
    lower === 'caption' ||
    lower === 'icon' ||
    lower === 'menu' ||
    lower === 'message-box' ||
    lower === 'small-caption' ||
    lower === 'status-bar'
  ) {
    return {
      normalized: '16px sans-serif',
      size: 16,
      ahem: false,
      canvastest: false,
      variant: null,
      testFont: null,
    };
  }
  var tokens = raw.split(' ');
  var style: string | null = null,
    variant: string | null = null,
    weight: string | null = null,
    stretch: string | null = null;
  var size: { value?: number; unit?: string; pixels?: number } | null = null,
    lineHeight: string | null = null;
  var index = 0;
  for (; index < tokens.length; index++) {
    var token = tokens[index]!;
    var lowerToken = token.toLowerCase();
    if (lowerToken.indexOf('/') >= 0) {
      var pieces = lowerToken.split('/');
      var match = FONT_SIZE_TOKEN.exec(pieces[0]!);
      var keywordSize = FONT_SIZE_KEYWORDS[pieces[0]!]!;
      if (match !== null) {
        size = { value: Number(match[1]!), unit: match[2]! };
        lineHeight = pieces[1]!;
        index++;
        break;
      }
      if (keywordSize !== undefined) {
        size = { pixels: keywordSize };
        lineHeight = pieces[1]!;
        index++;
        break;
      }
      return null;
    }
    var sizeMatch = FONT_SIZE_TOKEN.exec(lowerToken);
    if (sizeMatch !== null) {
      size = { value: Number(sizeMatch[1]!), unit: sizeMatch[2]! };
      index++;
      break;
    }
    if (FONT_SIZE_KEYWORDS[lowerToken]! !== undefined) {
      size = { pixels: FONT_SIZE_KEYWORDS[lowerToken]! };
      index++;
      break;
    }
    if (lowerToken === 'smaller' || lowerToken === 'larger') {
      size = { pixels: lowerToken === 'smaller' ? 8 : 12 };
      index++;
      break;
    }
    if (FONT_STYLES[lowerToken]! && lowerToken !== 'normal') {
      style = lowerToken;
      continue;
    }
    if (FONT_VARIANTS[lowerToken]! && lowerToken !== 'normal') {
      variant = lowerToken;
      continue;
    }
    if (FONT_STRETCHES[lowerToken]! && lowerToken !== 'normal') {
      stretch = lowerToken;
      continue;
    }
    if (lowerToken === 'bold' || lowerToken === 'bolder' || lowerToken === 'lighter') {
      weight = lowerToken;
      continue;
    }
    if (/^[1-9]00$/.test(lowerToken)) {
      weight = lowerToken === '400' ? null : lowerToken;
      continue;
    }
    if (lowerToken === 'normal') continue;
    return null;
  }
  if (size === null || index >= tokens.length) return null;
  var familyText = tokens.slice(index).join(' ');
  var pieces: string[] = [];
  var current = '';
  var quote: string | null = null;
  for (var c = 0; c < familyText.length; c++) {
    var ch = familyText.charAt(c);
    if (quote !== null) {
      current += ch;
      if (ch === '\\' && c + 1 < familyText.length) {
        c++;
        current += familyText.charAt(c);
        continue;
      }
      if (ch === quote) quote = null;
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      current += ch;
      continue;
    }
    if (ch === ',') {
      pieces.push(current.trim());
      current = '';
      continue;
    }
    current += ch;
  }
  pieces.push(current.trim());
  if (quote !== null) return null;
  var families: string[] = [];
  for (var p = 0; p < pieces.length; p++) {
    var piece = pieces[p]!;
    if (piece === '') return null;
    if (piece.charAt(0) === '"' || piece.charAt(0) === "'") {
      families.push(piece);
    } else if (/^-?[A-Za-z_][\w-]*(\s+-?[A-Za-z_][\w-]*)*$/.test(piece)) {
      var reserved = piece.toLowerCase();
      if (
        reserved === 'initial' ||
        reserved === 'inherit' ||
        reserved === 'unset' ||
        reserved === 'revert' ||
        reserved === 'revert-layer' ||
        reserved === 'default'
      ) {
        return null;
      }
      families.push(quoteSafeFamily(piece));
    } else {
      return null;
    }
  }
  var pixels: number;
  if (size.pixels !== undefined) pixels = size.pixels;
  else if (size.unit === 'em' || size.unit === 'rem') pixels = (size.value as number) * base;
  else if (size.unit === 'ex' || size.unit === 'ch') pixels = (size.value as number) * base * 0.5;
  else if (size.unit === 'lh' || size.unit === 'rlh')
    pixels = (size.value as number) * baseLineHeight;
  else if (size.unit === '%') pixels = ((size.value as number) * base) / 100;
  else pixels = fontSizeToPixels(size.value as number, size.unit as string);
  if (!isFinite(pixels) || pixels <= 0) return null;
  var parts: string[] = [];
  if (style !== null) parts.push(style);
  if (variant !== null) parts.push(variant);
  if (stretch !== null) parts.push(stretch);
  if (weight !== null) parts.push(weight);
  var rounded = Math.round(pixels * 1000) / 1000;
  parts.push(String(rounded) + 'px');
  var normalized = parts.join(' ') + ' ' + families.join(', ');
  var ahem = false;
  var canvastest = false;
  var testFont: string | null = null;
  for (var f = 0; f < families.length; f++) {
    var familyName = families[f]!.toLowerCase().replace(/["']/g, '');
    if (familyName === 'ahem') ahem = true;
    if (TEST_FONTS[familyName]! !== undefined) {
      testFont = familyName;
      canvastest = true;
      ahem = true;
    }
  }
  return {
    normalized: normalized,
    size: pixels,
    ahem: ahem,
    canvastest: canvastest,
    variant: variant,
    testFont: testFont,
  };
}

export function fontMetrics(ctx: CanvasContextLike): FontMetrics {
  var data = ensureSurface(ctx);
  var parsed = normalizeFont(data.state.font);
  if (parsed === null) {
    parsed = {
      normalized: '10px sans-serif',
      size: 10,
      ahem: false,
      canvastest: false,
      variant: null,
      testFont: null,
    };
  }
  return parsed;
}

export function fontBoxes(metrics: FontMetrics) {
  var size = metrics.size;
  if (metrics.testFont !== null) {
    var font = TEST_FONTS[metrics.testFont]! as TestFont;
    var total = font.ascent + font.descent;
    var emAscent = total > 0 ? (size * font.ascent) / total : size;
    return {
      emAscent: emAscent,
      emDescent: size - emAscent,
      fontAscent: (size * font.ascent) / font.upem,
      fontDescent: (size * font.descent) / font.upem,
      font: font,
      scale: size / font.upem,
    };
  }
  var ascent = metrics.canvastest ? size * 0.75 : size * 0.8;
  var descent = metrics.canvastest ? size * 0.25 : size * 0.2;
  return {
    emAscent: ascent,
    emDescent: descent,
    fontAscent: ascent,
    fontDescent: descent,
    font: null,
    scale: 0,
  };
}

export function resolveSpacing(text: unknown, metrics: FontMetrics): number {
  if (text === undefined || text === null) return 0;
  var value = String(text).trim().toLowerCase();
  if (value === '' || value === 'normal' || value === '0px') return 0;
  var match = /^([+-]?(?:\d+(?:\.\d+)?|\.\d+))([a-z%]+)$/.exec(value);
  if (match === null) return 0;
  var number = Number(match[1]!);
  switch (match[2]!) {
    case 'px':
      return number;
    case 'em':
      return number * metrics.size;
    case 'rem':
      return number * 10;
    case 'ex':
    case 'ch':
      return number * metrics.size * 0.5;
    case 'pt':
      return (number * 96) / 72;
    case 'pc':
      return number * 16;
    case 'in':
      return number * 96;
    case 'cm':
      return (number * 96) / 2.54;
    case 'mm':
      return (number * 96) / 25.4;
    case 'q':
      return (number * 96) / 101.6;
    case '%':
      return (number * metrics.size) / 100;
    default:
      return 0;
  }
}

// The advance of one code unit before letter and word spacing. `count` is the
// number of code units already set, so the first glyph takes no kerning.
export function glyphAdvance(
  metrics: FontMetrics,
  state: CanvasState,
  code: number,
  count: number,
): number {
  var size = metrics.size;
  if (code === 0xfe0e) return 0;
  if (code === 0xfe0f) return size;
  if (metrics.testFont !== null) {
    var test = TEST_FONTS[metrics.testFont]! as TestFont;
    if (test.noAdvance !== undefined && test.noAdvance.indexOf(code) >= 0) return 0;
    return size;
  }
  if (metrics.ahem) return size;
  var advance = code === 32 ? size * 0.25 : size * 0.5;
  var smallCaps = metrics.variant === 'small-caps' || state.fontVariantCaps === 'small-caps';
  if (smallCaps && code >= 97 && code <= 122) advance *= 0.8;
  if (state.fontKerning !== 'none' && count > 0) {
    advance = advance - size * 0.01;
    if (advance < 0) advance = 0;
  }
  return advance;
}

// Lays out `text` once: its advance width and the ink box relative to the pen
// start (null when no glyph has ink).
export function textLayout(metrics: FontMetrics, state: CanvasState, text: string) {
  var size = metrics.size;
  var letter = resolveSpacing(state.letterSpacing, metrics);
  var word = resolveSpacing(state.wordSpacing, metrics);
  var boxes = fontBoxes(metrics);
  var pen = 0;
  var advances = 0;
  var count = 0;
  var spaces = 0;
  var inkLeft: number | null = null,
    inkRight: number | null = null,
    inkAscent: number | null = null,
    inkDescent: number | null = null;
  for (var i = 0; i < text.length; i++) {
    var code = text.charCodeAt(i);
    if (code === 0) continue;
    var advance = glyphAdvance(metrics, state, code, count);
    var box: number[] | null = null;
    if (code !== 0xfe0e && code !== 0xfe0f) {
      if (boxes.font !== null) {
        if (!isBlankCode(code)) {
          var glyphs = (
            boxes.font.glyphs !== undefined ? boxes.font.glyphs : CANVASTEST_GLYPHS
          ) as Record<number, number[] | null>;
          var units: number[] | null | undefined = glyphs[code]!;
          if (units === undefined) {
            units = boxes.font.glyphs !== undefined ? null : CANVASTEST_NOTDEF;
          }
          if (units !== null && units !== undefined) box = units;
        }
      } else if (metrics.ahem) {
        box = [0, -256, 1024, 768];
      }
    }
    if (box !== null) {
      var left: number, right: number, top: number, bottom: number;
      if (boxes.font !== null) {
        left = box[0]! * boxes.scale;
        bottom = box[1]! * boxes.scale;
        right = box[2]! * boxes.scale;
        top = box[3]! * boxes.scale;
      } else {
        left = 0;
        bottom = -size * 0.2;
        right = advance;
        top = size * 0.8;
      }
      var x0 = pen + left,
        x1 = pen + right;
      if (inkLeft === null) {
        inkLeft = x0;
        inkRight = x1;
        inkAscent = top;
        inkDescent = -bottom;
      } else {
        if (x0 < inkLeft) inkLeft = x0;
        if (x1 > (inkRight as number)) inkRight = x1;
        if (top > (inkAscent as number)) inkAscent = top;
        if (-bottom > (inkDescent as number)) inkDescent = -bottom;
      }
      if (!((inkDescent as number) > 0)) inkDescent = 0;
    }
    count++;
    if (code === 32 || code === 0x3000) spaces++;
    advances += advance;
    pen += advance + letter;
    if (code === 32) pen += word;
  }
  if (inkLeft === null && count > 0 && boxes.font === null && !metrics.ahem) {
    inkLeft = 0;
    inkRight = advances;
    inkAscent = size * 0.8;
    inkDescent = size * 0.2;
  }
  return {
    width: advances + count * letter + spaces * word,
    inkLeft: inkLeft,
    inkRight: inkRight,
    inkAscent: inkAscent,
    inkDescent: inkDescent,
  };
}

// Whitespace has an advance but no ink, whichever glyph a test font maps it to.
export function isBlankCode(code: number): boolean {
  return code === 32 || code === 0x3000 || (code >= 9 && code <= 13) || code === 0xa0;
}
