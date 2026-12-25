// MathML row, script and table layout.
//
// The pass is split by responsibility: box model, atoms, stretching and
// scripts. This module keeps the public surface unchanged.

import type { MathLayoutNode, TreeNode } from './types';
import { mathDirection, mathVisibleChildren } from './math-font';
import { buildMathNode } from './math-node';
import { mathCoreMo, mathIsMrowLikeTag } from './math-atoms';
import { mathStretchRowOperators } from './math-stretch';

export function buildMathRow(element: TreeNode, node: MathLayoutNode) {
  buildMathRowChildren(element, node, mathVisibleChildren(element));
}
export function buildMathRowChildren(
  element: TreeNode,
  node: MathLayoutNode,
  children: TreeNode[],
) {
  var cursor = 0;
  var ascent = 0;
  var descent = 0;
  var tag = String(element.localName || '').toLowerCase();
  var suppressSpacing = mathIsMrowLikeTag(tag) && mathCoreMo(element) !== null;
  var rtl = mathDirection(element) === 'rtl';
  var entries: { node: MathLayoutNode; leftGap: number; rightGap: number; dx: number }[] = [];
  for (var index = 0; index < children.length; index++) {
    var childNode = buildMathNode(children[index]!!);
    if (childNode.hidden) continue;
    var childMargin = childNode.margin || { top: 0, right: 0, bottom: 0, left: 0 };
    var logicalStart = suppressSpacing ? 0 : childNode.lspace || 0;
    var logicalEnd = suppressSpacing ? 0 : childNode.rspace || 0;
    // CSS margins stay on their physical side. Operator lspace/rspace follow
    // the inline direction: lspace is on the inline-start side.
    var leftGap = rtl ? childMargin.left + logicalEnd : childMargin.left + logicalStart;
    var rightGap = rtl ? childMargin.right + logicalStart : childMargin.right + logicalEnd;
    entries.push({ node: childNode, leftGap: leftGap, rightGap: rightGap, dx: 0 });
    if (childNode.ascent + childMargin.top > ascent) {
      ascent = childNode.ascent + childMargin.top;
    }
    if (childNode.descent + childMargin.bottom > descent) {
      descent = childNode.descent + childMargin.bottom;
    }
  }
  if (rtl) {
    for (var r = entries.length - 1; r >= 0; r--) {
      var entry = entries[r]!;
      cursor += entry.leftGap;
      entry.dx = cursor;
      cursor += entry.node.width + entry.rightGap;
    }
  } else {
    for (var e = 0; e < entries.length; e++) {
      var ltrEntry = entries[e]!;
      cursor += ltrEntry.leftGap;
      ltrEntry.dx = cursor;
      cursor += ltrEntry.node.width + ltrEntry.rightGap;
    }
  }
  for (var p = 0; p < entries.length; p++) {
    var placedEntry = entries[p]!;
    node.children.push({ node: placedEntry.node, dx: placedEntry.dx, dy: 0 });
  }
  node.width = cursor;
  node.ascent = ascent;
  node.descent = descent;
  mathStretchRowOperators(node);
  return node;
}

export {
  applyMathBox,
  mathMarginLeft,
  mathOuterAscent,
  mathOuterDescent,
  mathOuterWidth,
} from './math-box';
export {
  mathCoreMo,
  mathIsEmbellishedContainerTag,
  mathIsMrowLikeTag,
  mathIsSpaceLikeElement,
  mathOperatorBoolean,
  mathOperatorEntry,
  mathOperatorForm,
  mathOperatorSpacing,
  mathOperatorText,
  mathStretchLimit,
  resetMathLayoutCaches,
} from './math-atoms';
export { mathStretchRowOperators } from './math-stretch';
export {
  buildMathMultiscripts,
  buildMathScript,
  buildMathTable,
  mathScriptShifts,
} from './math-script';
