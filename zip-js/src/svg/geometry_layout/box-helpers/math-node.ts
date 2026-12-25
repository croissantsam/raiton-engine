// The MathML layout node tree.

import type { FlowBox, MathLayoutNode, TreeNode } from './types';
import { styleValue } from './style';
import {
  isMathmlElement,
  mathDirection,
  mathFontConstants,
  mathFontSize,
  mathGlyphBox,
  mathLength,
  mathLinethickness,
  mathMathLength,
  mathMirroredText,
  mathTextWidth,
  mathVisibleChildren,
} from './math-font';
import {
  applyMathBox,
  buildMathMultiscripts,
  buildMathRow,
  buildMathRowChildren,
  buildMathScript,
  buildMathTable,
  mathCoreMo,
  mathIsEmbellishedContainerTag,
  mathOperatorBoolean,
  mathOperatorSpacing,
  mathOuterAscent,
  mathOuterDescent,
  mathOuterWidth,
  mathMarginLeft,
} from './math-row';
export function buildMathNode(element: TreeNode) {
  var node = buildMathNodeInner(element);
  if (node && !node.hidden && element && isMathmlElement(element)) {
    var embellishedTag = String(element.localName || '').toLowerCase();
    if (embellishedTag !== 'mo' && mathIsEmbellishedContainerTag(embellishedTag)) {
      var coreMo = mathCoreMo(element);
      if (coreMo !== null) {
        var coreFont = mathFontSize(coreMo);
        node.lspace = mathOperatorSpacing(coreMo, 'lspace', coreFont);
        node.rspace = mathOperatorSpacing(coreMo, 'rspace', coreFont);
      }
    }
  }
  return node;
}
export function buildMathNodeInner(element: TreeNode) {
  var node: MathLayoutNode = { element: element, width: 0, ascent: 0, descent: 0, children: [] };
  if (!element || !isMathmlElement(element)) return node;
  if (styleValue(element, 'display').toLowerCase() === 'none') {
    node.hidden = true;
    return node;
  }
  var tag = String(element.localName || '').toLowerCase();
  var parentTag =
    element.parentNode && element.parentNode.nodeType === 1
      ? String(element.parentNode.localName || '').toLowerCase()
      : '';
  if (
    (tag === 'none' && parentTag === 'mmultiscripts') ||
    tag === 'annotation' ||
    tag === 'annotation-xml'
  ) {
    node.hidden = true;
    return node;
  }
  var fontSize = mathFontSize(element);
  var fixedChildren =
    tag === 'mfrac' ||
    tag === 'mroot' ||
    tag === 'msub' ||
    tag === 'msup' ||
    tag === 'munder' ||
    tag === 'mover'
      ? 2
      : tag === 'msubsup' || tag === 'munderover'
        ? 3
        : -1;
  if (fixedChildren !== -1 && mathVisibleChildren(element).length !== fixedChildren) {
    buildMathRow(element, node);
    return applyMathBox(element, node);
  }
  if (tag === 'mmultiscripts') {
    var scriptKids = mathVisibleChildren(element);
    var prescripts = 0;
    var prescriptsFirst = false;
    for (var sk = 0; sk < scriptKids.length; sk++) {
      if (String(scriptKids[sk]!.localName || '').toLowerCase() === 'mprescripts') {
        prescripts++;
        if (sk === 0) prescriptsFirst = true;
      }
    }
    var scriptsWithoutPrescripts = scriptKids.length - prescripts;
    if (prescriptsFirst || prescripts > 1 || scriptsWithoutPrescripts % 2 === 0) {
      buildMathRow(element, node);
      return applyMathBox(element, node);
    }
  }
  if (tag === 'mspace') {
    var widthAttr = mathLength(element, element.getAttribute('width'), fontSize);
    var heightAttr = mathLength(element, element.getAttribute('height'), fontSize);
    var depthAttr = mathLength(element, element.getAttribute('depth'), fontSize);
    node.width = widthAttr !== null && widthAttr > 0 ? widthAttr : 0;
    node.ascent = heightAttr !== null && heightAttr > 0 ? heightAttr : 0;
    node.descent = depthAttr !== null && depthAttr > 0 ? depthAttr : 0;
    return applyMathBox(element, node);
  }
  if (tag === 'mi' || tag === 'mn' || tag === 'mo' || tag === 'mtext' || tag === 'ms') {
    var text = element.textContent || '';
    var metricText = tag === 'mo' ? mathMirroredText(element, text) : text;
    node.width = mathTextWidth(element, metricText, fontSize);
    if (tag === 'ms') node.width += fontSize * 0.5;
    var glyphBox = mathGlyphBox(element, metricText, fontSize);
    if (glyphBox !== null) {
      node.ascent = glyphBox.ascent;
      node.descent = glyphBox.descent;
    } else if (text === '') {
      node.ascent = 0;
      node.descent = 0;
    } else {
      node.ascent = fontSize * 0.8;
      node.descent = fontSize * 0.2;
    }
    node.text = text;
    if (tag === 'mo') {
      node.lspace = mathOperatorSpacing(element, 'lspace', fontSize);
      node.rspace = mathOperatorSpacing(element, 'rspace', fontSize);
      if (
        mathOperatorBoolean(element, 'largeop') &&
        styleValue(element, 'math-style').toLowerCase() !== 'compact'
      ) {
        var operatorConstants = mathFontConstants(element, fontSize);
        var minHeight = operatorConstants.displayOperatorMinHeight;
        var naturalHeight = node.ascent + node.descent;
        if (minHeight > naturalHeight) {
          var operatorAxis = operatorConstants.axisHeight;
          var axisTop;
          var axisBottom;
          if (mathOperatorBoolean(element, 'symmetric')) {
            axisTop = operatorAxis + minHeight / 2;
            axisBottom = minHeight / 2 - operatorAxis;
            if (axisBottom < 0) {
              axisTop = minHeight;
              axisBottom = 0;
            }
            if (axisTop > node.ascent) node.ascent = axisTop;
            if (axisBottom > node.descent) node.descent = axisBottom;
          } else {
            // A non-symmetric large operator stands on the baseline.
            axisTop = minHeight - node.descent;
            if (axisTop > node.ascent) node.ascent = axisTop;
          }
          if (naturalHeight > 0) {
            node.width *= minHeight / naturalHeight;
          }
        }
      }
    }
    return applyMathBox(element, node);
  }
  if (tag === 'mfrac') {
    node.centerChildren = true;
    var kids = mathVisibleChildren(element);
    var numerator =
      kids.length > 0
        ? buildMathNode(kids[0]!)
        : { element: null, width: 0, ascent: 0, descent: 0, children: [] };
    var denominator =
      kids.length > 1
        ? buildMathNode(kids[1]!)
        : { element: null, width: 0, ascent: 0, descent: 0, children: [] };
    var numWidth = mathOuterWidth(numerator);
    var numAscent = mathOuterAscent(numerator);
    var numDescent = mathOuterDescent(numerator);
    var denWidth = mathOuterWidth(denominator);
    var denAscent = mathOuterAscent(denominator);
    var denDescent = mathOuterDescent(denominator);
    var constants = mathFontConstants(element, fontSize);
    var axis = constants.axisHeight;
    var thickness = mathLinethickness(element, fontSize, constants);
    var displayStyle = styleValue(element, 'math-style').toLowerCase() !== 'compact';
    node.width = Math.max(numWidth, denWidth);
    var numeratorShift;
    var denominatorShift;
    if (thickness > 0) {
      var halfRule = thickness / 2;
      numeratorShift = Math.max(
        displayStyle
          ? constants.fractionNumeratorDisplayStyleShiftUp
          : constants.fractionNumeratorShiftUp,
        axis +
          halfRule +
          (displayStyle
            ? constants.fractionNumeratorDisplayStyleGapMin
            : constants.fractionNumeratorGapMin) +
          numDescent,
      );
      denominatorShift = Math.max(
        displayStyle
          ? constants.fractionDenominatorDisplayStyleShiftDown
          : constants.fractionDenominatorShiftDown,
        halfRule +
          (displayStyle
            ? constants.fractionDenominatorDisplayStyleGapMin
            : constants.fractionDenominatorGapMin) +
          denAscent -
          axis,
      );
      node.ascent = Math.max(
        numeratorShift + numAscent,
        -denominatorShift + denAscent,
        axis + halfRule,
      );
      node.descent = Math.max(
        -numeratorShift + numDescent,
        denominatorShift + denDescent,
        -axis + halfRule,
        0,
      );
    } else {
      var topShift = displayStyle
        ? constants.stackTopDisplayStyleShiftUp
        : constants.stackTopShiftUp;
      var bottomShift = displayStyle
        ? constants.stackBottomDisplayStyleShiftDown
        : constants.stackBottomShiftDown;
      var gap = bottomShift - denAscent + (topShift - numDescent);
      var gapMin = displayStyle ? constants.stackDisplayStyleGapMin : constants.stackGapMin;
      if (gapMin - gap > 0) {
        var delta = gapMin - gap;
        topShift += delta / 2;
        bottomShift += delta - delta / 2;
      }
      numeratorShift = topShift;
      denominatorShift = bottomShift;
      node.ascent = Math.max(numeratorShift + numAscent, -denominatorShift + denAscent);
      node.descent = Math.max(-numeratorShift + numDescent, denominatorShift + denDescent, 0);
    }
    node.children.push({
      node: numerator,
      dx: (node.width - numWidth) / 2 + mathMarginLeft(numerator),
      dy: -numeratorShift,
    });
    node.children.push({
      node: denominator,
      dx: (node.width - denWidth) / 2 + mathMarginLeft(denominator),
      dy: denominatorShift,
    });
    return applyMathBox(element, node);
  }
  if (tag === 'msqrt' || tag === 'mroot') {
    var rootKids = mathVisibleChildren(element);
    var base;
    if (tag === 'msqrt' && rootKids.length > 1) {
      base = { element: null, width: 0, ascent: 0, descent: 0, children: [] };
      buildMathRowChildren(element, base, rootKids);
    } else {
      base =
        rootKids.length > 0
          ? buildMathNode(rootKids[0]!)
          : { element: null, width: 0, ascent: 0, descent: 0, children: [] };
    }
    var radical = fontSize * 0.6;
    var rootWidth = mathOuterWidth(base);
    var rootAscent = mathOuterAscent(base);
    var rootDescent = mathOuterDescent(base);
    node.width = rootWidth + radical;
    node.ascent = rootAscent + fontSize * 0.1;
    node.descent = rootDescent + fontSize * 0.05;
    node.children.push({ node: base, dx: radical + mathMarginLeft(base), dy: 0 });
    if (tag === 'mroot' && rootKids.length > 1) {
      var degree = buildMathNode(rootKids[1]!);
      node.width += mathOuterWidth(degree) * 0.5;
      if (rootAscent + mathOuterAscent(degree) * 0.5 > node.ascent) {
        node.ascent = rootAscent + mathOuterAscent(degree) * 0.5;
      }
      node.children.push({
        node: degree,
        dx: radical * 0.1 + mathMarginLeft(degree),
        dy: -(rootAscent + mathOuterDescent(degree) * 0.5),
      });
    }
    return applyMathBox(element, node);
  }
  if (
    tag === 'msub' ||
    tag === 'msup' ||
    tag === 'msubsup' ||
    tag === 'munder' ||
    tag === 'mover' ||
    tag === 'munderover'
  ) {
    buildMathScript(element, node, tag);
    return applyMathBox(element, node);
  }
  if (tag === 'mmultiscripts') {
    buildMathMultiscripts(element, node);
    return applyMathBox(element, node);
  }
  if (tag === 'mpadded') {
    buildMathRow(element, node);
    var mpaddedWidth = mathMathLength(element, element.getAttribute('width'), node.width, fontSize);
    if (mpaddedWidth !== null && mpaddedWidth >= 0) node.width = mpaddedWidth;
    var mpaddedHeight = mathMathLength(
      element,
      element.getAttribute('height'),
      node.ascent,
      fontSize,
    );
    if (mpaddedHeight !== null && mpaddedHeight >= 0) node.ascent = mpaddedHeight;
    var mpaddedDepth = mathMathLength(
      element,
      element.getAttribute('depth'),
      node.descent,
      fontSize,
    );
    if (mpaddedDepth !== null && mpaddedDepth >= 0) node.descent = mpaddedDepth;
    var mpaddedLspace = mathMathLength(
      element,
      element.getAttribute('lspace'),
      node.width,
      fontSize,
    );
    var mpaddedVoffset = mathMathLength(
      element,
      element.getAttribute('voffset'),
      node.ascent,
      fontSize,
    );
    var shiftX = 0;
    var shiftY = 0;
    if (mpaddedLspace !== null && mpaddedLspace > 0) {
      shiftX = mathDirection(element) === 'rtl' ? -mpaddedLspace : mpaddedLspace;
    }
    if (mpaddedVoffset !== null) shiftY = -mpaddedVoffset;
    if (shiftX !== 0 || shiftY !== 0) {
      for (var mpi = 0; mpi < node.children.length; mpi++) {
        node.children[mpi]!.dx += shiftX;
        node.children[mpi]!.dy += shiftY;
      }
    }
    return applyMathBox(element, node);
  }
  if (tag === 'mphantom') {
    buildMathRow(element, node);
    return applyMathBox(element, node);
  }
  if (tag === 'mtable') {
    buildMathTable(element, node);
    return applyMathBox(element, node);
  }
  buildMathRow(element, node);
  if (tag === 'math') node.centerChildren = true;
  return applyMathBox(element, node);
}
export function placeMathNode(
  node: MathLayoutNode,
  x: number,
  baselineY: number,
  boxes: Map<TreeNode, FlowBox>,
) {
  if (!node || node.hidden) return;
  if (node.element) {
    var padding = node.padding || { top: 0, right: 0, bottom: 0, left: 0 };
    var border = node.border || { top: 0, right: 0, bottom: 0, left: 0 };
    var innerAscent = node.innerAscent === undefined ? node.ascent : node.innerAscent;
    var innerDescent = node.innerDescent === undefined ? node.descent : node.innerDescent;
    boxes.set(node.element, {
      kind: 'math',
      element: node.element,
      x: x,
      y: baselineY - node.ascent,
      width: node.width,
      height: node.ascent + node.descent,
      contentX: x + border.left + padding.left,
      contentY: baselineY - innerAscent,
      contentWidth: node.innerWidth === undefined ? node.width : node.innerWidth,
      contentHeight: innerAscent + innerDescent,
      margin: node.margin || { top: 0, right: 0, bottom: 0, left: 0 },
      padding: padding,
      border: border,
      paddingBox: {
        x: x + border.left,
        y: baselineY - node.ascent + border.top,
        width: node.width - border.left - border.right,
        height: node.ascent + node.descent - border.top - border.bottom,
      },
    });
  }
  var offsetX = x + (node.insetLeft || 0);
  for (var index = 0; index < node.children.length; index++) {
    var child = node.children[index]!;
    placeMathNode(child.node, offsetX + child.dx, baselineY + child.dy, boxes);
  }
}
