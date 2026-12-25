import type { SvgFont, SvgPoint, TextCluster, TextContext } from './types';
import { LATO, styleValue } from './api';
import { computedStyleValue } from './style';
import { computedOrPresentation } from './attributes';

export function writingModeOf(element: Element, inherited: TextContext | null | undefined): string {
  var text = computedOrPresentation(element, 'writing-mode');
  if (text === null) return inherited ? inherited.writingMode : 'horizontal-tb';
  text = text.toLowerCase();
  if (
    text === 'horizontal-tb' ||
    text === 'vertical-rl' ||
    text === 'vertical-lr' ||
    text === 'sideways-rl' ||
    text === 'sideways-lr'
  )
    return text;
  return inherited ? inherited.writingMode : 'horizontal-tb';
}
export function directionOf(element: Element, inherited: TextContext | null | undefined): string {
  var text = computedOrPresentation(element, 'direction');
  if (text === null) return inherited ? inherited.direction : 'ltr';
  return text.toLowerCase() === 'rtl' ? 'rtl' : 'ltr';
}
export function orientationOf(element: Element, inherited: TextContext | null | undefined): string {
  var text = computedOrPresentation(element, 'text-orientation');
  if (text === null) return inherited ? inherited.orientation : 'mixed';
  text = text.toLowerCase();
  if (text === 'mixed' || text === 'upright' || text === 'sideways') return text;
  return inherited ? inherited.orientation : 'mixed';
}
export function baseDirection(writingMode: string, direction: string): SvgPoint {
  if (writingMode === 'horizontal-tb') {
    return direction === 'rtl' ? { x: -1, y: 0 } : { x: 1, y: 0 };
  }
  if (writingMode === 'sideways-lr') return { x: 0, y: -1 };
  return { x: 0, y: 1 };
}
export function isWideChar(code: number): boolean {
  return (
    (code >= 0x2e80 && code <= 0x30ff) ||
    (code >= 0x3400 && code <= 0x4dbf) ||
    (code >= 0x4e00 && code <= 0x9fff) ||
    (code >= 0xac00 && code <= 0xd7af) ||
    (code >= 0xf900 && code <= 0xfaff) ||
    (code >= 0xff00 && code <= 0xffef)
  );
}
export function orientationRotationFor(character: string, ctx: TextContext): number {
  var mode = ctx.writingMode;
  if (mode === 'horizontal-tb') return 0;
  if (mode === 'sideways-rl') return 90;
  if (mode === 'sideways-lr') return -90;
  if (ctx.orientation === 'sideways') return 90;
  if (ctx.orientation === 'upright') return 0;
  return isWideChar(character.charCodeAt(0)) ? 0 : 90;
}
export function pathRotationDelta(character: string, ctx: TextContext): number {
  var mode = ctx.writingMode;
  if (mode === 'sideways-lr') return 180;
  if (mode === 'sideways-rl' || mode === 'horizontal-tb') return 0;
  if (isWideChar(character.charCodeAt(0)) && ctx.orientation === 'mixed') return -90;
  return 0;
}
export function isCombiningMark(code: number): boolean {
  return (
    (code >= 0x0300 && code <= 0x036f) ||
    (code >= 0x1ab0 && code <= 0x1aff) ||
    (code >= 0x1dc0 && code <= 0x1dff) ||
    (code >= 0x20d0 && code <= 0x20ff) ||
    (code >= 0xfe20 && code <= 0xfe2f) ||
    (code >= 0xfe00 && code <= 0xfe0f) ||
    code === 0x200c ||
    code === 0x200d
  );
}
export function isDependentVowel(code: number): boolean {
  if (code < 0x0900 || code > 0x0dff) return false;
  if (code >= 0x093e && code <= 0x094d) return true;
  if (code >= 0x094e && code <= 0x094f) return true;
  if (code >= 0x0951 && code <= 0x0957) return true;
  if (code >= 0x0962 && code <= 0x0963) return true;
  if (code >= 0x09be && code <= 0x09cd) return true;
  if (code >= 0x0a3e && code <= 0x0a4d) return true;
  if (code >= 0x0abe && code <= 0x0acd) return true;
  if (code >= 0x0b3e && code <= 0x0b4d) return true;
  if (code >= 0x0bbe && code <= 0x0bcd) return true;
  if (code >= 0x0c3e && code <= 0x0c4d) return true;
  if (code >= 0x0cbe && code <= 0x0ccd) return true;
  if (code >= 0x0d3e && code <= 0x0d4d) return true;
  return false;
}
// Maps a Mathematical Alphanumeric Symbol to the ASCII letter or digit it
// designs, so the synthetic default font uses that base glyph's width.
function mathAlphanumericBase(code: number): string | null {
  if (code >= 0x1d400 && code <= 0x1d6a3) {
    var upperStarts = [
      0x1d400, 0x1d434, 0x1d468, 0x1d49c, 0x1d4d0, 0x1d504, 0x1d538, 0x1d56c, 0x1d5a0, 0x1d5d4,
      0x1d608, 0x1d63c, 0x1d670,
    ];
    for (var style = 0; style < upperStarts.length; style++) {
      var upper = upperStarts[style]!;
      if (code >= upper && code < upper + 26) {
        return String.fromCharCode(65 + code - upper);
      }
      var lower = upper + 26;
      if (code >= lower && code < lower + 26) {
        return String.fromCharCode(97 + code - lower);
      }
    }
  }
  if (code >= 0x1d7ce && code <= 0x1d7ff) {
    var digitStarts = [0x1d7ce, 0x1d7d8, 0x1d7e2, 0x1d7ec, 0x1d7f6];
    for (var d = 0; d < digitStarts.length; d++) {
      var start = digitStarts[d]!;
      if (code >= start && code < start + 10) {
        return String.fromCharCode(48 + code - start);
      }
    }
  }
  return null;
}
export function glyphWidth(font: SvgFont, character: string): number {
  if (font.ahem) return font.size;
  if (font.lato && LATO !== null) return LATO.advance(character) * font.size;
  var code = character.codePointAt(0) || character.charCodeAt(0);
  if (code >= 0x1d400 && code <= 0x1d7ff) {
    var baseWidthChar = mathAlphanumericBase(code);
    if (baseWidthChar !== null) return glyphWidth(font, baseWidthChar);
  }
  if (code > 0x02ff) return font.size * 0.55;
  if ("ijlI1.,;:!|'`".indexOf(character) !== -1) return font.size * 0.28;
  if ('frt()-[]"'.indexOf(character) !== -1) return font.size * 0.34;
  if ('mwMW'.indexOf(character) !== -1) return font.size * 0.86;
  if (character === ' ') return font.size * 0.28;
  return font.size * 0.55;
}

export function textClusters(text: string, font: SvgFont): TextCluster[] {
  var clusters: TextCluster[] = [];
  var shaping = !font.ahem && font.letterSpacing === 0;
  var latoLigatures = shaping && font.ligatures !== false && font.lato && LATO !== null;
  var legacyLigatures = shaping && font.ligatures !== false && !font.lato;
  var index = 0;
  while (index < text.length) {
    var start = index;
    var character = text.charAt(index);
    var isSurrogatePair = false;
    if (
      character.charCodeAt(0) >= 0xd800 &&
      character.charCodeAt(0) <= 0xdbff &&
      index + 1 < text.length
    ) {
      var lowSurrogate = text.charCodeAt(index + 1);
      if (lowSurrogate >= 0xdc00 && lowSurrogate <= 0xdfff) {
        character = text.substr(index, 2);
        isSurrogatePair = true;
      }
    }
    if (latoLigatures) {
      var latoMatch: { length: number; width: number } | null = null;
      var candidates = ['ffi', 'ffl', 'ff', 'fi', 'fl'];
      for (var candidate = 0; candidate < candidates.length; candidate++) {
        var piece = candidates[candidate]!;
        if (text.substr(index, piece.length) === piece) {
          var ligatureWidth = LATO!.ligature(piece);
          if (ligatureWidth !== undefined) {
            latoMatch = { length: piece.length, width: ligatureWidth };
            break;
          }
        }
      }
      if (latoMatch !== null) {
        clusters.push({
          start: start,
          end: start + latoMatch.length,
          advance: latoMatch.width * font.size,
        });
        index += latoMatch.length;
        continue;
      }
    } else if (legacyLigatures) {
      var three = text.substr(index, 3);
      var two = text.substr(index, 2);
      if (three === 'ffi' || three === 'ffl') {
        var threeSum =
          glyphWidth(font, three.charAt(0)) +
          glyphWidth(font, three.charAt(1)) +
          glyphWidth(font, three.charAt(2));
        clusters.push({ start: start, end: start + 3, advance: threeSum * 0.72 });
        index += 3;
        continue;
      }
      if (two === 'fi' || two === 'fl' || two === 'ff') {
        var twoSum = glyphWidth(font, two.charAt(0)) + glyphWidth(font, two.charAt(1));
        clusters.push({ start: start, end: start + 2, advance: twoSum * 0.72 });
        index += 2;
        continue;
      }
    }
    index += isSurrogatePair ? 2 : 1;
    while (index < text.length) {
      var nextCode = text.charCodeAt(index);
      if (isCombiningMark(nextCode) || isDependentVowel(nextCode)) {
        index++;
        continue;
      }
      break;
    }
    clusters.push({ start: start, end: index, advance: glyphWidth(font, character) });
  }
  if (shaping && font.kerning !== false && font.lato && LATO !== null) {
    for (var k = 0; k + 1 < clusters.length; k++) {
      var left = text.charAt(clusters[k]!.end - 1);
      var right = text.charAt(clusters[k + 1]!.start);
      clusters[k]!.advance += LATO!.kerning(left, right) * font.size;
    }
  }
  return clusters;
}
export function isRtlCharacter(character: string): boolean {
  var code = character.charCodeAt(0);
  return (
    (code >= 0x0590 && code <= 0x05ff) ||
    (code >= 0x0600 && code <= 0x08ff) ||
    (code >= 0xfb1d && code <= 0xfdff) ||
    (code >= 0xfe70 && code <= 0xfeff)
  );
}
export function bidiVisualOrder(clusters: TextCluster[], text: string, rtl: boolean): number[] {
  var count = clusters.length;
  var order: number[] = [];
  for (var i = 0; i < count; i++) order.push(i);
  if (count <= 1) return order;
  var classes: number[] = [];
  for (var c = 0; c < count; c++) {
    var ch =
      clusters[c]!.character !== undefined
        ? clusters[c]!.character!
        : text.charAt(clusters[c]!.start);
    if (isRtlCharacter(ch)) classes.push(1);
    else if (/[A-Za-z0-9\u00c0-\u02ff]/.test(ch)) classes.push(2);
    else classes.push(0);
  }
  var base = rtl ? 1 : 2;
  var index = 0;
  while (index < count) {
    if (classes[index] !== 0) {
      index++;
      continue;
    }
    var start = index;
    while (index < count && classes[index] === 0) index++;
    var end = index;
    var before: number | null = null,
      after: number | null = null;
    for (var p = start - 1; p >= 0; p--) {
      if (classes[p] !== 0) {
        before = classes[p]!;
        break;
      }
    }
    for (var q = end; q < count; q++) {
      if (classes[q] !== 0) {
        after = classes[q]!;
        break;
      }
    }
    var resolved: number = before !== null && after !== null && before === after ? before : base;
    for (var r = start; r < end; r++) classes[r] = resolved;
  }
  function levelOf(value: number): number {
    if (value === 1) return 1;
    if (rtl) return 2;
    return 0;
  }
  var levels: number[] = [];
  var highest = 0;
  for (var l = 0; l < count; l++) {
    var level = levelOf(classes[l]!);
    levels.push(level);
    if (level > highest) highest = level;
  }
  for (var level = highest; level >= 1; level--) {
    var pos = 0;
    while (pos < count) {
      if (levels[order[pos]!]! >= level) {
        var begin = pos;
        while (pos < count && levels[order[pos]!]! >= level) pos++;
        for (var a = begin, b = pos - 1; a < b; a++, b--) {
          var swap = order[a]!;
          order[a] = order[b]!;
          order[b] = swap;
        }
      } else {
        pos++;
      }
    }
  }
  return order;
}
export function assignVisualPositions(
  clusters: TextCluster[],
  text: string,
  rtl: boolean,
  lineLeft: number,
): void {
  var order = bidiVisualOrder(clusters, text, rtl);
  var cursor = lineLeft;
  for (var o = 0; o < order.length; o++) {
    var cluster = clusters[order[o]!]!;
    var advance = cluster.advance;
    var character =
      cluster.character !== undefined ? cluster.character : text.charAt(cluster.start);
    var charRtl = isRtlCharacter(character);
    cluster.visualStart = charRtl ? cursor + advance : cursor;
    cluster.visualEnd = charRtl ? cursor : cursor + advance;
    cluster.visualLeft = cursor;
    cursor += advance + (cluster.spacing || 0);
  }
}
export function htmlDirection(element: Element): string {
  var attribute = element.getAttribute && element.getAttribute('dir');
  if (attribute !== null && attribute !== undefined && String(attribute).trim() !== '') {
    return String(attribute).trim().toLowerCase() === 'rtl' ? 'rtl' : 'ltr';
  }
  if (typeof (element as HTMLElement).dir === 'string' && (element as HTMLElement).dir !== '') {
    return (element as HTMLElement).dir.toLowerCase() === 'rtl' ? 'rtl' : 'ltr';
  }
  var value = computedStyleValue(element, 'direction') || styleValue(element, 'direction');
  return value !== null && String(value).trim().toLowerCase() === 'rtl' ? 'rtl' : 'ltr';
}
