// Stretching of MathML operators to the size of their row.

import type { MathLayoutNode, TreeNode } from './types';
import { mathFontConstants, mathFontSize } from './math-font';
import { mathCoreMo, mathOperatorBoolean, mathOperatorEntry, mathStretchLimit } from './math-atoms';

function mathElementStretchesVertically(element: TreeNode) {
  var core = mathCoreMo(element);
  if (core === null) return false;
  if (!mathOperatorBoolean(core, 'stretchy')) return false;
  var entry = mathOperatorEntry(core);
  return !(entry !== null && entry.horizontal === true);
}
function mathStretchesVertically(node: MathLayoutNode) {
  if (!node || !node.element || node.hidden) return false;
  return mathElementStretchesVertically(node.element);
}
function mathFindNode(root: MathLayoutNode, element: TreeNode): MathLayoutNode | null {
  if (root.element === element) return root;
  for (var index = 0; index < root.children.length; index++) {
    var child = root.children[index]!.node;
    if (!child) continue;
    var found = mathFindNode(child, element);
    if (found !== null) return found;
  }
  return null;
}
function mathApplyOperatorStretch(child: MathLayoutNode, rowAscent: number, rowDescent: number) {
  var element = child.element!;
  var fontSize = mathFontSize(element);
  var constants = mathFontConstants(element, fontSize);
  var axis = constants.axisHeight;
  var symmetric = mathOperatorBoolean(element, 'symmetric');
  var targetAscent = rowAscent;
  var targetDescent = rowDescent;
  if (symmetric) {
    var half = Math.max(rowAscent - axis, rowDescent + axis, 0);
    targetAscent = axis + half;
    targetDescent = Math.max(0, half - axis);
  }
  var unstretched = child.ascent + child.descent;
  var minLimit = mathStretchLimit(element, 'minsize', unstretched);
  var maxLimit = mathStretchLimit(element, 'maxsize', unstretched);
  var minSize = minLimit !== null ? Math.max(minLimit, unstretched) : unstretched;
  var maxSize = maxLimit !== null ? Math.max(maxLimit, minSize) : Infinity;
  var targetTotal = targetAscent + targetDescent;
  var size = Math.min(Math.max(targetTotal, minSize), maxSize);
  if (symmetric) {
    var halfSize = size / 2;
    if (halfSize >= axis) {
      child.ascent = axis + halfSize;
      child.descent = halfSize - axis;
    } else {
      child.ascent = size;
      child.descent = 0;
    }
  } else if (targetTotal > 0) {
    // A non-symmetric operator scales the part above the math axis, then
    // keeps the axis height fixed, as MathML Core says.
    var aboveAxis = Math.max(0, targetAscent - axis);
    var stretchedAscent = (aboveAxis * size) / targetTotal + axis;
    if (stretchedAscent > size) stretchedAscent = size;
    child.ascent = stretchedAscent;
    child.descent = size - stretchedAscent;
  } else {
    child.ascent = size;
    child.descent = 0;
  }
}
// Recomputes the size of a container after a nested stretchy core grew.
function mathReflowContainer(node: MathLayoutNode) {
  if (!node || !node.element) return;
  var tag = String(node.element.localName || '').toLowerCase();
  if (
    tag === 'mrow' ||
    tag === 'mstyle' ||
    tag === 'mphantom' ||
    tag === 'merror' ||
    tag === 'menclose' ||
    tag === 'maction' ||
    tag === 'semantics' ||
    tag === 'a' ||
    tag === 'unknown' ||
    tag === 'mfenced' ||
    tag === 'math'
  ) {
    var ascent = 0;
    var descent = 0;
    for (var index = 0; index < node.children.length; index++) {
      var entry = node.children[index]!;
      if (!entry.node || entry.node.hidden) continue;
      var top = entry.dy - entry.node.ascent;
      var bottom = entry.dy + entry.node.descent;
      if (-top > ascent) ascent = -top;
      if (bottom > descent) descent = bottom;
    }
    node.ascent = ascent;
    node.descent = descent;
    return;
  }
  if (
    (tag === 'munder' || tag === 'mover' || tag === 'munderover') &&
    node.centerChildren === true &&
    node.children.length > 0
  ) {
    var baseEntry = node.children[0]!;
    var base = baseEntry.node;
    if (!base) return;
    var over = tag === 'munder' ? null : node.children[1] || null;
    var under =
      tag === 'munder'
        ? node.children[1] || null
        : tag === 'mover'
          ? null
          : node.children[2] || null;
    var maxWidth = base.width;
    if (over && over.node.width > maxWidth) maxWidth = over.node.width;
    if (under && under.node.width > maxWidth) maxWidth = under.node.width;
    var gap = mathFontSize(node.element) * 0.05;
    baseEntry.dx = (maxWidth - base.width) / 2;
    baseEntry.dy = 0;
    node.ascent = base.ascent;
    node.descent = base.descent;
    if (over) {
      over.dx = (maxWidth - over.node.width) / 2;
      over.dy = -(base.ascent + gap + over.node.descent);
      node.ascent = base.ascent + gap + over.node.ascent + over.node.descent;
    }
    if (under) {
      under.dx = (maxWidth - under.node.width) / 2;
      under.dy = base.descent + gap + under.node.ascent;
      node.descent = base.descent + gap + under.node.ascent + under.node.descent;
    }
    node.width = maxWidth;
  }
}
// Recomputes the containers between a stretched core node and its row child.
function mathReflowTo(node: MathLayoutNode, target: TreeNode): boolean {
  if (node.element === target) return true;
  for (var index = 0; index < node.children.length; index++) {
    var child = node.children[index]!.node;
    if (!child) continue;
    if (mathReflowTo(child, target)) {
      mathReflowContainer(node);
      return true;
    }
  }
  return false;
}
// Stretches the stretchy mo children (and embellished operators) of a row to
// the row size. The target is the size of the non-stretchy siblings; a row
// with only stretchy operators uses their largest base size. minsize/maxsize
// clamp the target and the unstretched size is always a lower bound.
export function mathStretchRowOperators(node: MathLayoutNode) {
  // Save the natural size of every child: the target of one operator must not
  // depend on the stretched size of its siblings.
  var naturalAscent: number[] = [];
  var naturalDescent: number[] = [];
  var stretches: boolean[] = [];
  for (var n = 0; n < node.children.length; n++) {
    var natural = node.children[n]!.node;
    naturalAscent.push(natural ? natural.ascent : 0);
    naturalDescent.push(natural ? natural.descent : 0);
    stretches.push(mathStretchesVertically(natural));
  }
  for (var index = 0; index < node.children.length; index++) {
    var entry = node.children[index]!;
    var child = entry.node;
    if (!child || !child.element || child.hidden) continue;
    if (!stretches[index]) continue;
    if (String(child.element.localName || '').toLowerCase() === 'mo' && child.width <= 0) continue;
    var rowAscent = 0;
    var rowDescent = 0;
    var stretchyAscent = 0;
    var stretchyDescent = 0;
    var hasNonStretchy = false;
    for (var other = 0; other < node.children.length; other++) {
      if (other === index) continue;
      var sibling = node.children[other]!.node;
      if (!sibling || sibling.hidden) continue;
      if (stretches[other]) {
        if (naturalAscent[other]! > stretchyAscent) stretchyAscent = naturalAscent[other]!;
        if (naturalDescent[other]! > stretchyDescent) stretchyDescent = naturalDescent[other]!;
        continue;
      }
      hasNonStretchy = true;
      if (naturalAscent[other]! > rowAscent) rowAscent = naturalAscent[other]!;
      if (naturalDescent[other]! > rowDescent) rowDescent = naturalDescent[other]!;
    }
    if (!hasNonStretchy) {
      rowAscent = stretchyAscent;
      rowDescent = stretchyDescent;
    }
    var tag = String(child.element.localName || '').toLowerCase();
    if (tag === 'mo') {
      mathApplyOperatorStretch(child, rowAscent, rowDescent);
      continue;
    }
    var coreElement = mathCoreMo(child.element);
    if (coreElement === null) continue;
    var coreNode = mathFindNode(child, coreElement);
    if (coreNode === null) continue;
    mathApplyOperatorStretch(coreNode, rowAscent, rowDescent);
    mathReflowTo(child, coreElement);
  }
  for (var m = 0; m < node.children.length; m++) {
    var item = node.children[m]!;
    if (!item.node || item.node.hidden) continue;
    var top = item.dy - item.node.ascent;
    var bottom = item.dy + item.node.descent;
    if (-top > node.ascent) node.ascent = -top;
    if (bottom > node.descent) node.descent = bottom;
  }
}
