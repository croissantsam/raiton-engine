// MathML font metrics and lengths.

import { host as zipHost } from 'zip:host';
import type { MathFontConstants, MathLayoutNode, TreeNode } from './types';
import { MATHML_NS } from './context';
import { parseLength, styleValue } from './style';
import { flatElementChildren, viewportRect } from './viewport';
export function isMathmlElement(element: TreeNode) {
  return (
    element !== null &&
    element !== undefined &&
    element.nodeType === 1 &&
    element.namespaceURI === MATHML_NS
  );
}
export function mathFontSize(element: TreeNode) {
  var size = parseLength(styleValue(element, 'font-size'), 16);
  return size !== null && size > 0 ? size : 16;
}
export function mathFontFamily(element: TreeNode) {
  var node: TreeNode | null = element;
  var depth = 0;
  while (node !== null && node !== undefined && node.nodeType === 1 && depth < 64) {
    var family = styleValue(node, 'font-family');
    if (family !== '') return family;
    node = node.parentNode;
    depth++;
  }
  return '';
}
export function mathUsesAhem(element: TreeNode) {
  return /(^|[\s,"'])ahem(?=[,\s"']|$)/i.test(mathFontFamily(element));
}
export function mathFirstFamily(element: TreeNode) {
  var family = mathFontFamily(element);
  if (family === '') return '';
  return family
    .split(',')[0]!
    .trim()
    .replace(/^['"]+|['"]+$/g, '')
    .toLowerCase();
}
export function mathFontConstants(element: TreeNode, fontSize: number): MathFontConstants {
  var family = mathFirstFamily(element);
  var tables = (zipHost.__zipMathFonts || {}) as unknown as Record<
    string,
    { hasMath?: boolean; unitsPerEm?: number; [key: string]: unknown }
  >;
  var metrics = tables[family]!;
  var hasMath = metrics !== undefined && metrics !== null && (metrics.hasMath as boolean);
  var units = hasMath && metrics.unitsPerEm! > 0 ? metrics.unitsPerEm! : 1000;
  var scale = fontSize / units;
  var ahem = family === 'ahem' || mathUsesAhem(element);
  function read(name: string, fallback: number) {
    if (hasMath) {
      var value = metrics[name]!;
      if (typeof value === 'number' && isFinite(value)) return value * scale;
    }
    return fallback;
  }
  var axis = read('axisHeight', ahem ? 0.4 * fontSize : 0.25 * fontSize);
  var rule = read('fractionRuleThickness', ahem ? 0.02 * fontSize : 0.05 * fontSize);
  var gap = read('fractionNumeratorGapMin', ahem ? rule : 3 * rule);
  var denGap = read('fractionDenominatorGapMin', gap);
  var displayGap = read('fractionNumeratorDisplayStyleGapMin', 3 * rule);
  var denDisplayGap = read('fractionDenominatorDisplayStyleGapMin', displayGap);
  var stackGap = read('stackGapMin', 3 * rule);
  var stackDisplayGap = read('stackDisplayStyleGapMin', 7 * rule);
  return {
    axisHeight: axis,
    fractionRuleThickness: rule,
    fractionNumeratorGapMin: gap,
    fractionDenominatorGapMin: denGap,
    fractionNumeratorDisplayStyleGapMin: displayGap,
    fractionDenominatorDisplayStyleGapMin: denDisplayGap,
    fractionNumeratorShiftUp: read('fractionNumeratorShiftUp', 0),
    fractionNumeratorDisplayStyleShiftUp: read('fractionNumeratorDisplayStyleShiftUp', 0),
    fractionDenominatorShiftDown: read('fractionDenominatorShiftDown', 0),
    fractionDenominatorDisplayStyleShiftDown: read('fractionDenominatorDisplayStyleShiftDown', 0),
    stackTopShiftUp: read('stackTopShiftUp', 0),
    stackTopDisplayStyleShiftUp: read('stackTopDisplayStyleShiftUp', 0),
    stackBottomShiftDown: read('stackBottomShiftDown', 0),
    stackBottomDisplayStyleShiftDown: read('stackBottomDisplayStyleShiftDown', 0),
    stackGapMin: stackGap,
    stackDisplayStyleGapMin: stackDisplayGap,
    displayOperatorMinHeight: read('displayOperatorMinHeight', 2 * fontSize),
    subscriptShiftDown: read('subscriptShiftDown', 0),
    superscriptShiftUp: read('superscriptShiftUp', 0),
    superscriptShiftUpCramped: read('superscriptShiftUpCramped', 0),
    subSuperscriptGapMin: read('subSuperscriptGapMin', 0),
    superscriptBottomMin: read('superscriptBottomMin', 0),
    subscriptTopMax: read('subscriptTopMax', 0),
    upperLimitGapMin: read('upperLimitGapMin', 0),
    upperLimitBaselineRiseMin: read('upperLimitBaselineRiseMin', 0),
    lowerLimitGapMin: read('lowerLimitGapMin', 0),
    lowerLimitBaselineDropMin: read('lowerLimitBaselineDropMin', 0),
  };
}
export function mathLinethickness(
  element: TreeNode,
  fontSize: number,
  constants: MathFontConstants,
) {
  var raw = element.getAttribute('linethickness');
  if (raw === null || raw === undefined) return constants.fractionRuleThickness;
  var text = String(raw).replace(/^\s+|\s+$/g, '');
  var match = /^(-?(?:[0-9]+(?:\.[0-9]+)?|\.[0-9]+))([a-zA-Z%]*)$/.exec(text);
  if (match === null) return constants.fractionRuleThickness;
  var value = Number(match[1]);
  var unit = match[2]!.toLowerCase();
  var thickness;
  if (unit === '%') thickness = (constants.fractionRuleThickness * value) / 100;
  else {
    thickness = mathLength(element, text, fontSize);
    if (thickness === null) return constants.fractionRuleThickness;
  }
  return thickness > 0 ? thickness : 0;
}
export function mathLength(element: TreeNode, raw: unknown, basis: number | undefined) {
  if (raw === null || raw === undefined) return null;
  var text = String(raw).replace(/^\s+|\s+$/g, '');
  if (text === '') return null;
  var match = /^(-?(?:[0-9]+(?:\.[0-9]+)?|\.[0-9]+))([a-zA-Z%]*)$/.exec(text);
  if (match === null) return null;
  var number = Number(match[1]);
  var unit = match[2]!.toLowerCase();
  var fontSize = element ? mathFontSize(element) : 16;
  var viewport = viewportRect();
  // Absolute units use the exact 96 px per inch ratios (1 in = 2.54 cm =
  // 25.4 mm = 101.6 q), so a length such as 152.4mm gives exactly 576px and
  // not 576.0000000000001.
  var ratio: [number, number] | null = null;
  var factor = 1;
  if (unit === '' || unit === 'px') factor = 1;
  else if (unit === 'em') factor = fontSize;
  else if (unit === 'ex') factor = fontSize * 0.5;
  else if (unit === 'ch') {
    var chTable = mathGlyphTable(element, fontSize);
    var chAdvance = null;
    if (chTable !== null) {
      var chAt = mathGlyphOffset(chTable.data, chTable.count, 0x30);
      if (chAt >= 0) chAdvance = chTable.data[chAt + 3]! * chTable.scale;
    }
    factor = chAdvance !== null ? chAdvance : fontSize * 0.5;
  } else if (unit === 'cap') factor = fontSize * 0.7;
  else if (unit === 'ic') factor = fontSize;
  else if (unit === 'rem') factor = 16;
  else if (unit === 'cm') ratio = [4800, 127];
  else if (unit === 'mm') ratio = [480, 127];
  else if (unit === 'q') ratio = [120, 127];
  else if (unit === 'in') factor = 96;
  else if (unit === 'pt') ratio = [4, 3];
  else if (unit === 'pc') factor = 16;
  else if (unit === 'vw') factor = viewport.width / 100;
  else if (unit === 'vh') factor = viewport.height / 100;
  else if (unit === 'vi' || unit === 'vb') {
    // MathML elements force horizontal-tb in their computed style, so read
    // the writing mode from the nearest non-MathML ancestor.
    var modeNode: TreeNode | null = element;
    while (
      modeNode !== null &&
      modeNode !== undefined &&
      modeNode.nodeType === 1 &&
      String(modeNode.namespaceURI || '').indexOf('MathML') !== -1 &&
      modeNode.parentNode !== null &&
      modeNode.parentNode !== undefined &&
      modeNode.parentNode.nodeType === 1
    ) {
      modeNode = modeNode.parentNode as unknown as TreeNode;
    }
    var verticalMode = /^(vertical|sideways)/.test(
      (modeNode ? styleValue(modeNode, 'writing-mode') : '').toLowerCase(),
    );
    var inlineSize = verticalMode ? viewport.height : viewport.width;
    var blockSize = verticalMode ? viewport.width : viewport.height;
    factor = (unit === 'vi' ? inlineSize : blockSize) / 100;
  } else if (unit === 'vmin') factor = Math.min(viewport.width, viewport.height) / 100;
  else if (unit === 'vmax') factor = Math.max(viewport.width, viewport.height) / 100;
  else if (unit === '%') factor = (basis === undefined ? fontSize : basis) / 100;
  else if (unit === 'lh' || unit === 'rlh') {
    var lineElement: TreeNode | null =
      unit === 'lh'
        ? element
        : element && element.ownerDocument
          ? (element.ownerDocument.documentElement as unknown as TreeNode)
          : null;
    var lineSize = lineElement
      ? parseLength(styleValue(lineElement, 'line-height'), lineElement === element ? fontSize : 16)
      : null;
    factor = lineSize !== null && lineSize > 0 ? lineSize : unit === 'lh' ? fontSize * 1.2 : 19.2;
  } else return null;
  if (ratio !== null) return (number * ratio[0]) / ratio[1];
  return number * factor;
}
export function mathMathLength(
  element: TreeNode,
  raw: unknown,
  basis: number | undefined,
  fontSize: number,
) {
  if (raw === null || raw === undefined) return null;
  var text = String(raw).replace(/^\s+|\s+$/g, '');
  if (text === '' || text.indexOf('%') !== -1) return null;
  return mathLength(element, text, basis);
}
function mathCombiningCode(code: number) {
  return (
    (code >= 0x0300 && code <= 0x036f) ||
    (code >= 0x1ab0 && code <= 0x1aff) ||
    (code >= 0x1dc0 && code <= 0x1dff) ||
    (code >= 0x20d0 && code <= 0x20ff) ||
    (code >= 0xfe20 && code <= 0xfe2f)
  );
}
function mathGlyphTable(element: TreeNode, fontSize: number) {
  var tables = (zipHost.__zipMathFonts || {}) as unknown as Record<
    string,
    { unitsPerEm?: number; glyphData?: number[] }
  >;
  var metrics = tables[mathFirstFamily(element)];
  if (!metrics || !Array.isArray(metrics.glyphData)) return null;
  var units = metrics.unitsPerEm && metrics.unitsPerEm > 0 ? metrics.unitsPerEm : 1000;
  return {
    data: metrics.glyphData,
    scale: fontSize / units,
    count: Math.floor(metrics.glyphData.length / 4),
  };
}
// Returns the glyph record offset in the flat [codepoint, ascent, descent,
// advance] table, or -1 when the font has no glyph for the codepoint.
function mathGlyphOffset(data: number[], count: number, code: number) {
  var low = 0;
  var high = count - 1;
  while (low <= high) {
    var middle = (low + high) >> 1;
    var point = data[middle * 4]!;
    if (point === code) return middle * 4;
    if (point < code) low = middle + 1;
    else high = middle - 1;
  }
  return -1;
}
export function mathGlyphBox(element: TreeNode, text: string, fontSize: number) {
  if (text === '') return null;
  var table = mathGlyphTable(element, fontSize);
  if (table === null) return null;
  var ascent = 0;
  var descent = 0;
  var found = false;
  for (var index = 0; index < text.length;) {
    var code = text.codePointAt(index)!;
    index += code > 0xffff ? 2 : 1;
    if (mathCombiningCode(code)) continue;
    var at = mathGlyphOffset(table.data, table.count, code);
    if (at < 0) continue;
    if (table.data[at + 1]! > ascent) ascent = table.data[at + 1]!;
    if (table.data[at + 2]! > descent) descent = table.data[at + 2]!;
    found = true;
  }
  if (!found) return null;
  return { ascent: ascent * table.scale, descent: descent * table.scale };
}
var MATH_MIRROR: Record<string, string> = {
  '(': ')',
  ')': '(',
  '[': ']',
  ']': '[',
  '{': '}',
  '}': '{',
  '\u27e8': '\u27e9',
  '\u27e9': '\u27e8',
  '\u2308': '\u2309',
  '\u2309': '\u2308',
  '\u230a': '\u230b',
  '\u230b': '\u230a',
  '\u2329': '\u232a',
  '\u232a': '\u2329',
};
// Mirrors the operator text under RTL direction (character-level mirroring).
export function mathMirroredText(element: TreeNode, text: string) {
  if (mathDirection(element) !== 'rtl') return text;
  var out = '';
  for (var index = 0; index < text.length; index++) {
    var character = text[index]!;
    out += MATH_MIRROR[character] || character;
  }
  return out;
}
export function mathTextWidth(element: TreeNode, text: string, fontSize: number) {
  var ahem = mathUsesAhem(element);
  var table = mathGlyphTable(element, fontSize);
  var width = 0;
  for (var index = 0; index < text.length; index++) {
    var code = text.charCodeAt(index);
    if (mathCombiningCode(code)) continue;
    if (table !== null) {
      var at = mathGlyphOffset(table.data, table.count, code);
      if (at >= 0) {
        width += table.data[at + 3]! * table.scale;
        continue;
      }
    }
    if (ahem) width += fontSize;
    else if (code === 32) width += fontSize * 0.25;
    else if (code >= 0x41 && code <= 0x5a) width += fontSize * 0.72;
    else if (code >= 0x61 && code <= 0x7a) width += fontSize * 0.5;
    else if (code >= 0x30 && code <= 0x39) width += fontSize * 0.5;
    else if (code >= 0x391) width += fontSize * 0.65;
    else width += fontSize * 0.55;
  }
  return width;
}
export function mathDirection(element: TreeNode) {
  var own = styleValue(element, 'direction').toLowerCase();
  if (own === 'rtl') return 'rtl';
  var rawStyle = element.getAttribute ? String(element.getAttribute('style') || '') : '';
  if (/(?:^|;)\s*direction\s*:\s*ltr\b/i.test(rawStyle)) return 'ltr';
  var ownDir = element.getAttribute ? element.getAttribute('dir') : null;
  if (ownDir !== null && ownDir !== undefined && String(ownDir).trim().toLowerCase() === 'ltr') {
    return 'ltr';
  }
  var node: TreeNode | null = element;
  var guard = 0;
  while (node !== null && node !== undefined && node.nodeType === 1 && guard < 64) {
    var attr = typeof node.getAttribute === 'function' ? node.getAttribute('dir') : null;
    if (attr !== null && attr !== undefined && String(attr).trim().toLowerCase() === 'rtl') {
      return 'rtl';
    }
    if (styleValue(node, 'direction').toLowerCase() === 'rtl') return 'rtl';
    node = node.parentNode;
    guard++;
  }
  return own === 'ltr' ? 'ltr' : 'ltr';
}
export function mathVisibleChildren(element: TreeNode): TreeNode[] {
  var children = flatElementChildren(element);
  var out: TreeNode[] = [];
  for (var index = 0; index < children.length; index++) {
    var child = children[index]!;
    if (!isMathmlElement(child)) continue;
    if (styleValue(child, 'display').toLowerCase() === 'none') continue;
    var position = styleValue(child, 'position').toLowerCase();
    if (position === 'absolute' || position === 'fixed') continue;
    out.push(child);
  }
  return out;
}
