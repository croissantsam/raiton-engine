// The box model of a MathML layout node.

import type { MathLayoutNode, TreeNode } from './types';
import { borderSides, parseLength, parseSides, styleValue } from './style';
import { mathDirection } from './math-font';

function mathMarginOf(node: MathLayoutNode) {
  return node.margin || { top: 0, right: 0, bottom: 0, left: 0 };
}
export function mathOuterWidth(node: MathLayoutNode) {
  var margin = mathMarginOf(node);
  return node.width + margin.left + margin.right;
}
export function mathOuterAscent(node: MathLayoutNode) {
  return node.ascent + mathMarginOf(node).top;
}
export function mathOuterDescent(node: MathLayoutNode) {
  return node.descent + mathMarginOf(node).bottom;
}
export function mathMarginLeft(node: MathLayoutNode) {
  return mathMarginOf(node).left;
}
export function applyMathBox(element: TreeNode, node: MathLayoutNode) {
  var basis = node.width;
  var boxTag = String(element.localName || '').toLowerCase();
  var attrAscent = node.ascent;
  var intrinsicWidth = node.width;
  var widthStyle = parseLength(styleValue(element, 'width'), basis);
  if (widthStyle === null) widthStyle = parseLength(styleValue(element, 'inline-size'), basis);
  var heightStyle = parseLength(styleValue(element, 'height'), basis);
  if (heightStyle === null) heightStyle = parseLength(styleValue(element, 'block-size'), basis);
  var contentWidth = node.width;
  var contentHeight = node.ascent + node.descent;
  if (widthStyle !== null && widthStyle >= 0) contentWidth = widthStyle;
  if (heightStyle !== null && heightStyle >= 0) contentHeight = heightStyle;
  var contain = styleValue(element, 'contain').toLowerCase();
  if (/(^|\s)size(\s|$)/.test(contain)) {
    var intrinsic = parseLength(styleValue(element, 'contain-intrinsic-inline-size'), contentWidth);
    if (intrinsic !== null && intrinsic >= 0) contentWidth = intrinsic;
  }
  var maxW = parseLength(styleValue(element, 'max-width'), basis);
  if (maxW === null) maxW = parseLength(styleValue(element, 'max-inline-size'), basis);
  if (maxW !== null && maxW >= 0 && contentWidth > maxW) contentWidth = maxW;
  var minW = parseLength(styleValue(element, 'min-width'), basis);
  if (minW === null) minW = parseLength(styleValue(element, 'min-inline-size'), basis);
  if (minW !== null && minW >= 0 && contentWidth < minW) contentWidth = minW;
  var maxH = parseLength(styleValue(element, 'max-height'), basis);
  if (maxH === null) maxH = parseLength(styleValue(element, 'max-block-size'), basis);
  if (maxH !== null && maxH >= 0 && contentHeight > maxH) contentHeight = maxH;
  var minH = parseLength(styleValue(element, 'min-height'), basis);
  if (minH === null) minH = parseLength(styleValue(element, 'min-block-size'), basis);
  if (minH !== null && minH >= 0 && contentHeight < minH) contentHeight = minH;
  var ascent = node.ascent;
  var descent = node.descent;
  var total = ascent + descent;
  if (boxTag === 'mspace' && heightStyle !== null && heightStyle >= 0) {
    ascent = attrAscent;
    descent = contentHeight - ascent;
  } else if (
    (heightStyle !== null && heightStyle >= 0) ||
    (maxH !== null && maxH >= 0 && total > maxH) ||
    (minH !== null && minH >= 0 && total < minH)
  ) {
    if (total > 0) {
      var ratio = ascent / total;
      ascent = contentHeight * ratio;
      descent = contentHeight - ascent;
    } else {
      ascent = contentHeight;
      descent = 0;
    }
  }
  if (node.centerChildren && contentWidth !== intrinsicWidth) {
    var adjustX;
    if (boxTag === 'math' && contentWidth < intrinsicWidth) {
      // Safe centering of an overflowing math root: start at the inline-start
      // edge. Fractions and scripts keep centering their overflowing children.
      adjustX = mathDirection(element) === 'rtl' ? contentWidth - intrinsicWidth : 0;
    } else {
      adjustX = (contentWidth - intrinsicWidth) / 2;
    }
    for (var ca = 0; ca < node.children.length; ca++) {
      node.children[ca]!!.dx += adjustX;
    }
  }
  node.margin = parseSides(element, 'margin', basis, 0);
  var padding = parseSides(element, 'padding', basis, 0);
  var border = borderSides(element, basis);
  node.innerWidth = contentWidth;
  node.innerAscent = ascent;
  node.innerDescent = descent;
  node.insetLeft = border.left + padding.left;
  node.padding = padding;
  node.border = border;
  node.width = contentWidth + padding.left + padding.right + border.left + border.right;
  node.ascent = ascent + padding.top + border.top;
  node.descent = descent + padding.bottom + border.bottom;
  return node;
}
