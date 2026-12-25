// MathML scripts, tables and multiscripts.

import type { MathLayoutNode, MathRow, TreeNode } from './types';
import { styleValue } from './style';
import { flatElementChildren } from './viewport';
import {
  isMathmlElement,
  mathDirection,
  mathFontConstants,
  mathFontSize,
  mathVisibleChildren,
} from './math-font';
import { buildMathNode } from './math-node';
import { mathCoreMo, mathOperatorBoolean } from './math-atoms';
import { mathMarginLeft, mathOuterAscent, mathOuterDescent, mathOuterWidth } from './math-box';

export function buildMathScript(element: TreeNode, node: MathLayoutNode, tag: string) {
  var kids = mathVisibleChildren(element);
  var base: MathLayoutNode =
    kids.length > 0
      ? buildMathNode(kids[0]!)
      : { element: null, width: 0, ascent: 0, descent: 0, children: [] };
  var scripts = [];
  for (var index = 1; index < kids.length; index++) {
    scripts.push(buildMathNode(kids[index]!));
  }
  var baseFont = kids.length > 0 ? mathFontSize(kids[0]!) : mathFontSize(element);
  var movable = false;
  if (tag === 'munder' || tag === 'mover' || tag === 'munderover') {
    var baseElement: TreeNode | null = kids.length > 0 ? kids[0]! : null;
    if (baseElement !== null) {
      var core = mathCoreMo(baseElement) || baseElement;
      // The display style of the under/over element decides whether limits
      // move next to the base, not the display style of the base itself.
      movable =
        mathOperatorBoolean(core, 'movablelimits') &&
        styleValue(element, 'math-style').toLowerCase() !== 'normal';
    }
  }
  var baseOuterWidth = mathOuterWidth(base);
  var baseOuterAscent = mathOuterAscent(base);
  var baseOuterDescent = mathOuterDescent(base);
  if (tag === 'msub' || tag === 'msup' || tag === 'msubsup' || (movable && scripts.length > 0)) {
    var sub = null;
    var sup = null;
    if (tag === 'msub' || tag === 'munder') sub = scripts[0] || null;
    else if (tag === 'msup' || tag === 'mover') sup = scripts[0] || null;
    else {
      sub = scripts[0] || null;
      sup = scripts[1] || null;
    }
    var shifts = mathScriptShifts(base, sub, sup, baseFont);
    node.width = baseOuterWidth;
    node.children.push({ node: base, dx: mathMarginLeft(base), dy: 0 });
    node.ascent = baseOuterAscent;
    node.descent = baseOuterDescent;
    var scriptX = baseOuterWidth;
    if (sub !== null && !sub.hidden) {
      node.children.push({ node: sub, dx: scriptX + mathMarginLeft(sub), dy: shifts.sub });
      var subWidth = mathOuterWidth(sub);
      if (subWidth > node.width - baseOuterWidth) node.width = baseOuterWidth + subWidth;
      var subTop = shifts.sub - mathOuterAscent(sub);
      if (-subTop > node.ascent) node.ascent = -subTop;
      var subBottom = shifts.sub + mathOuterDescent(sub);
      if (subBottom > node.descent) node.descent = subBottom;
    }
    if (sup !== null && !sup.hidden) {
      node.children.push({ node: sup, dx: scriptX + mathMarginLeft(sup), dy: shifts.sup });
      var supWidth = mathOuterWidth(sup);
      if (supWidth > node.width - baseOuterWidth) node.width = baseOuterWidth + supWidth;
      var supTop = shifts.sup - mathOuterAscent(sup);
      if (-supTop > node.ascent) node.ascent = -supTop;
      var supBottom = shifts.sup + mathOuterDescent(sup);
      if (supBottom > node.descent) node.descent = supBottom;
    }
    return;
  }
  node.centerChildren = true;
  var maxWidth = baseOuterWidth;
  for (var w = 0; w < scripts.length; w++) {
    var scriptWidth = mathOuterWidth(scripts[w]!);
    if (scriptWidth > maxWidth) maxWidth = scriptWidth;
  }
  var gap = baseFont * 0.05;
  var under = null;
  var over = null;
  if (tag === 'munder' || tag === 'munderover') {
    under = scripts[0] || null;
    if (tag === 'munderover') over = scripts[1] || null;
  } else if (tag === 'mover') over = scripts[0] || null;
  node.ascent = baseOuterAscent;
  node.descent = baseOuterDescent;
  if (over !== null) {
    var overOuterWidth = mathOuterWidth(over);
    var overOuterAscent = mathOuterAscent(over);
    var overOuterDescent = mathOuterDescent(over);
    node.children.push({
      node: over,
      dx: (maxWidth - overOuterWidth) / 2 + mathMarginLeft(over),
      dy: -(baseOuterAscent + gap + overOuterDescent),
    });
    node.ascent = baseOuterAscent + gap + overOuterAscent + overOuterDescent;
  }
  if (under !== null) {
    var underOuterWidth = mathOuterWidth(under);
    var underOuterAscent = mathOuterAscent(under);
    var underOuterDescent = mathOuterDescent(under);
    node.children.push({
      node: under,
      dx: (maxWidth - underOuterWidth) / 2 + mathMarginLeft(under),
      dy: baseOuterDescent + gap + underOuterAscent,
    });
    node.descent = baseOuterDescent + gap + underOuterAscent + underOuterDescent;
  }
  node.children.unshift({
    node: base,
    dx: (maxWidth - baseOuterWidth) / 2 + mathMarginLeft(base),
    dy: 0,
  });
  node.width = maxWidth;
}
export function buildMathTable(element: TreeNode, node: MathLayoutNode) {
  var rows: MathRow[] = [];
  var children = mathVisibleChildren(element);
  for (var r = 0; r < children.length; r++) {
    if (String(children[r]!.localName || '').toLowerCase() !== 'mtr') continue;
    var cells: MathLayoutNode[] = [];
    var rowKids = mathVisibleChildren(children[r]!!);
    for (var c = 0; c < rowKids.length; c++) {
      if (String(rowKids[c]!!.localName || '').toLowerCase() !== 'mtd') continue;
      cells.push(buildMathNode(rowKids[c]!!));
    }
    rows.push({ element: children[r]!!, cells: cells, ascent: 0, descent: 0 });
  }
  var columnWidths: number[] = [];
  for (var r2 = 0; r2 < rows.length; r2++) {
    for (var c2 = 0; c2 < rows[r2]!!.cells.length; c2++) {
      var width = rows[r2]!!.cells[c2]!!.width;
      if (!(columnWidths[c2]! >= width)) columnWidths[c2]! = width;
    }
  }
  var totalWidth = 0;
  for (var ci = 0; ci < columnWidths.length; ci++) totalWidth += columnWidths[ci]! || 0;
  for (var r3 = 0; r3 < rows.length; r3++) {
    var rowAscent = 0;
    var rowDescent = 0;
    for (var c3 = 0; c3 < rows[r3]!!.cells.length; c3++) {
      var cell = rows[r3]!!.cells[c3]!!;
      var colWidth = columnWidths[c3]! || 0;
      if (colWidth > cell.width) {
        var extra = colWidth - cell.width;
        cell.width = colWidth;
        cell.innerWidth =
          (cell.innerWidth === undefined ? cell.width - extra : cell.innerWidth) + extra;
        cell.insetLeft = (cell.insetLeft || 0) + extra / 2;
      }
      if (cell.ascent > rowAscent) rowAscent = cell.ascent;
      if (cell.descent > rowDescent) rowDescent = cell.descent;
    }
    rows[r3]!!.ascent = rowAscent;
    rows[r3]!!.descent = rowDescent;
    rows[r3]!!.cells.forEach(function (cellNode: MathLayoutNode, index: number) {
      cellNode.columnX = 0;
    });
  }
  var yCursor = 0;
  var first = true;
  var minTop = 0;
  var maxBottom = 0;
  for (var r4 = 0; r4 < rows.length; r4++) {
    var row4 = rows[r4]!!;
    var baseline = first ? 0 : yCursor + row4.ascent;
    first = false;
    yCursor = baseline + row4.descent;
    if (baseline - row4.ascent < minTop) minTop = baseline - row4.ascent;
    if (baseline + row4.descent > maxBottom) maxBottom = baseline + row4.descent;
    var rowNode: MathLayoutNode = {
      element: row4.element,
      width: totalWidth,
      ascent: row4.ascent,
      descent: row4.descent,
      children: [],
    };
    var colX = 0;
    var tableRtl = mathDirection(element) === 'rtl';
    for (var c4 = 0; c4 < row4.cells.length; c4++) {
      var cellDx = tableRtl ? totalWidth - colX - (columnWidths[c4]! || 0) : colX;
      rowNode.children.push({ node: row4.cells[c4]!!, dx: cellDx, dy: 0 });
      colX += columnWidths[c4]! || 0;
    }
    node.children.push({ node: rowNode, dx: 0, dy: baseline });
  }
  node.width = totalWidth;
  // A table is centered vertically on the math axis.
  var tableAxis = mathFontConstants(element, mathFontSize(element)).axisHeight;
  var tableHeight = maxBottom - minTop;
  var desiredTop = -tableAxis - tableHeight / 2;
  var tableShift = desiredTop - minTop;
  for (var ts = 0; ts < node.children.length; ts++) {
    node.children[ts]!.dy += tableShift;
  }
  node.ascent = -desiredTop;
  node.descent = tableHeight / 2 - tableAxis;
}
export function mathScriptShifts(
  base: MathLayoutNode,
  sub: MathLayoutNode | null,
  sup: MathLayoutNode | null,
  fontSize: number,
) {
  var gap = fontSize * 0.1;
  var result = { sub: 0, sup: 0 };
  var baseAscent = mathOuterAscent(base);
  var baseDescent = mathOuterDescent(base);
  if (sub !== null && !sub.hidden) {
    result.sub = Math.max(baseDescent, mathOuterAscent(sub) - baseAscent + gap);
  }
  if (sup !== null && !sup.hidden) {
    result.sup = -Math.max(baseAscent, mathOuterDescent(sup) - baseDescent + gap);
  }
  if (sub !== null && !sub.hidden && sup !== null && !sup.hidden) {
    var subTop = result.sub - mathOuterAscent(sub);
    var supBottom = result.sup + mathOuterDescent(sup);
    if (subTop <= supBottom) {
      result.sub += supBottom - subTop + gap;
    }
  }
  return result;
}
export function buildMathMultiscripts(element: TreeNode, node: MathLayoutNode) {
  var all: TreeNode[] = [];
  var rawKids = flatElementChildren(element);
  for (var i = 0; i < rawKids.length; i++) {
    var child = rawKids[i]!;
    if (!isMathmlElement(child)) continue;
    if (styleValue(child, 'display').toLowerCase() === 'none') continue;
    var pos = styleValue(child, 'position').toLowerCase();
    if (pos === 'absolute' || pos === 'fixed') continue;
    all.push(child);
  }
  var base: MathLayoutNode =
    all.length > 0
      ? buildMathNode(all[0]!)
      : { element: null, width: 0, ascent: 0, descent: 0, children: [] };
  var post: MathLayoutNode[] = [];
  var pre: MathLayoutNode[] = [];
  var current: MathLayoutNode[] = post;
  var prescriptNode: MathLayoutNode | null = null;
  for (var j = 1; j < all.length; j++) {
    var name = String(all[j]!!.localName || '').toLowerCase();
    if (name === 'mprescripts') {
      if (prescriptNode === null) prescriptNode = buildMathNode(all[j]!!);
      current = pre;
      continue;
    }
    current.push(buildMathNode(all[j]!!));
  }
  function pairs(
    list: MathLayoutNode[],
  ): Array<{ sub: MathLayoutNode | null; sup: MathLayoutNode | null }> {
    var out: Array<{ sub: MathLayoutNode | null; sup: MathLayoutNode | null }> = [];
    for (var k = 0; k < list.length; k += 2) {
      out.push({ sub: list[k]! || null, sup: list[k + 1] || null });
    }
    return out;
  }
  var postPairs = pairs(post);
  var prePairs = pairs(pre);
  var fontSize = mathFontSize(element);
  function pairWidth(pair: { sub: MathLayoutNode | null; sup: MathLayoutNode | null }) {
    var width = 0;
    if (pair.sub !== null && !pair.sub.hidden && mathOuterWidth(pair.sub) > width) {
      width = mathOuterWidth(pair.sub);
    }
    if (pair.sup !== null && !pair.sup.hidden && mathOuterWidth(pair.sup) > width) {
      width = mathOuterWidth(pair.sup);
    }
    return width;
  }
  var preWidth = 0;
  for (var pr = 0; pr < prePairs.length; pr++) preWidth += pairWidth(prePairs[pr]!!);
  var postWidth = 0;
  for (var po = 0; po < postPairs.length; po++) postWidth += pairWidth(postPairs[po]!!);
  var baseX = preWidth;
  var baseOuterWidth = mathOuterWidth(base);
  node.children.push({ node: base, dx: baseX + mathMarginLeft(base), dy: 0 });
  node.width = preWidth + baseOuterWidth + postWidth;
  node.ascent = mathOuterAscent(base);
  node.descent = mathOuterDescent(base);
  function placePairs(
    list: Array<{ sub: MathLayoutNode | null; sup: MathLayoutNode | null }>,
    startX: number,
  ) {
    var x = startX;
    for (var index = 0; index < list.length; index++) {
      var pair = list[index]!!;
      var width = pairWidth(pair);
      var shifts = mathScriptShifts(base, pair.sub, pair.sup, fontSize);
      if (pair.sub !== null && !pair.sub.hidden) {
        node.children.push({
          node: pair.sub,
          dx: x + mathMarginLeft(pair.sub),
          dy: shifts.sub,
        });
        var subTop = shifts.sub - mathOuterAscent(pair.sub);
        if (-subTop > node.ascent) node.ascent = -subTop;
        var subBottom = shifts.sub + mathOuterDescent(pair.sub);
        if (subBottom > node.descent) node.descent = subBottom;
      }
      if (pair.sup !== null && !pair.sup.hidden) {
        node.children.push({
          node: pair.sup,
          dx: x + mathMarginLeft(pair.sup),
          dy: shifts.sup,
        });
        var supTop = shifts.sup - mathOuterAscent(pair.sup);
        if (-supTop > node.ascent) node.ascent = -supTop;
        var supBottom = shifts.sup + mathOuterDescent(pair.sup);
        if (supBottom > node.descent) node.descent = supBottom;
      }
      x += width;
    }
  }
  placePairs(prePairs, 0);
  placePairs(postPairs, baseX + baseOuterWidth);
  if (prescriptNode !== null) {
    var baseCenter = (mathOuterDescent(base) - mathOuterAscent(base)) / 2;
    // `mprescripts` centers its own box on the base; its margins do not move
    // the prescript box.
    var prescriptCenter = (prescriptNode.descent - prescriptNode.ascent) / 2;
    var prescriptX =
      mathDirection(element) === 'rtl' ? baseX + baseOuterWidth - prescriptNode.width : baseX;
    node.children.push({
      node: prescriptNode,
      dx: prescriptX,
      dy: baseCenter - prescriptCenter,
    });
  }
}
