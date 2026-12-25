import { LENGTH_FACTORS, MATHML_NS, SVG_NS } from './state';
import { lengthFactor, numericToken } from './normalize-length';
import { isMathmlElement, mathmlAttribute } from './trees';
import { mathDepthFor, normalizeMathSize } from './mathml';
import { elementRaw } from './computed-values-raw';

export function fontSizeValue(
  raw: unknown,
  parentSize: number,
  lineHeight?: number,
  rootLineHeight?: number,
): number | null {
  var text = String(raw).trim();
  var lower = text.toLowerCase();
  if (lower === 'inherit' || lower === 'unset') return parentSize;
  if (lower === 'initial') return 16;
  var match = numericToken(text);
  if (match === null) return null;
  var number = Number(match[1]);
  var unit = match[2]!.toLowerCase();
  if (unit === '' || unit === 'px') return number;
  if (unit === '%') return (parentSize * number) / 100;
  if (unit === 'em') return parentSize * number;
  if (unit === 'rem') return 16 * number;
  if (unit === 'ex' || unit === 'ch') return parentSize * number * 0.5;
  if (unit === 'lh') return (lineHeight ?? parentSize * 1.2) * number;
  if (unit === 'rlh') return (rootLineHeight ?? 16 * 1.2) * number;
  var factor = LENGTH_FACTORS[unit];
  if (factor !== undefined) return number * factor;
  return null;
}

// The computed line-height in CSS pixels, or `null` when the value is
// `normal` or invalid. `lh` reads `lineHeight`, the inherited line height.
export function lineHeightPx(
  raw: unknown,
  fontSize: number,
  lineHeight: number,
  rootLineHeight: number,
): number | null {
  var text = String(raw).trim();
  var lower = text.toLowerCase();
  if (lower === '' || lower === 'normal') return null;
  if (/^[+]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(lower)) {
    return Number(lower) * fontSize;
  }
  if (lower.charAt(lower.length - 1) === '%') {
    var percent = Number(lower.slice(0, -1));
    return isFinite(percent) ? (percent * fontSize) / 100 : null;
  }
  var match = numericToken(text);
  if (match === null) return null;
  var number = Number(match[1]);
  var unit = match[2]!.toLowerCase();
  if (unit === '' || unit === 'px') return number;
  var factor = lengthFactor(unit, {
    fontSize: fontSize,
    rootFontSize: 16,
    lineHeight: lineHeight,
    rootLineHeight: rootLineHeight,
  });
  if (factor === null) return null;
  return number * factor;
}

export function computedFontSizeFor(element: Element): number {
  var chain: Element[] = [];
  var node: Node | null = element;
  var depth = 0;
  while (node !== null && node !== undefined && node.nodeType === 1 && depth < 64) {
    chain.push(node as Element);
    node = node.parentNode;
    depth++;
  }
  var size = 16;
  var currentLine = 16 * 1.2;
  var rootLine = 16 * 1.2;
  for (var index = chain.length - 1; index >= 0; index--) {
    var current = chain[index];
    var parentLine = currentLine;
    var found = elementRaw(current, 'font-size', current!.namespaceURI === SVG_NS);
    var rawSize = found === null ? null : found.raw;
    if (rawSize === null) {
      var shorthandFound = elementRaw(current, 'font', current!.namespaceURI === SVG_NS);
      if (shorthandFound !== null) {
        var shorthandText = String(shorthandFound.raw).trim();
        var sizeMatch = /(?:^|\s)([0-9.]+(?:px|pt|pc|cm|mm|in|em|rem|%))(?:\s|\/|$)/i.exec(
          shorthandText,
        );
        if (sizeMatch !== null) rawSize = sizeMatch[1]!;
      }
    }
    var mathmlNode = current!.namespaceURI === MATHML_NS;
    if (rawSize === null && mathmlNode) {
      var mathsize = mathmlAttribute(current, 'mathsize');
      if (mathsize !== null && mathsize !== '') {
        rawSize = normalizeMathSize(mathsize);
      }
    }
    var value = rawSize === null ? null : fontSizeValue(rawSize, size, parentLine, rootLine);
    if (value !== null && value >= 0) size = value;
    if (rawSize === null && mathmlNode) {
      var nodeDepth = mathDepthFor(current!);
      var parentDepth = isMathmlElement(current!.parentNode as Element)
        ? mathDepthFor(current!.parentNode as Element)
        : 0;
      var depthDelta = nodeDepth - parentDepth;
      if (depthDelta !== 0) size = size * Math.pow(0.71, depthDelta);
    }
    var lineFound = elementRaw(current, 'line-height', current!.namespaceURI === SVG_NS);
    var ownLine =
      lineFound === null ? null : lineHeightPx(lineFound.raw, size, parentLine, rootLine);
    currentLine = ownLine === null ? size * 1.2 : ownLine;
    if (index === chain.length - 1) rootLine = currentLine;
  }
  return size;
}
