// HTML and nested SVG children of a foreign box.

import { host as zipHost } from 'zip:host';
import type { FlowBox, LineState, TreeNode, ViewportSize } from './types';
import { HTML_NS, MATHML_NS, SVG_NS } from './context';
import {
  borderSides,
  hasMarginDeclaration,
  isRendered,
  parseLength,
  parseSides,
  styleValue,
} from './style';
import { flatElementChildren, htmlTextSize, makeSvgBox } from './viewport';
import { isMathmlElement } from './math-font';
import { buildMathNode, placeMathNode } from './math-node';
import { resetMathLayoutCaches } from './math-row';
import { fallbackControlSize } from './flow-hints';
import { inlineEdges, isInlineHtmlElement, shiftBoxY } from './flow-inline';
import { layoutBlock, objectSizing } from './flow-block';

export function layoutSvgChildren(
  parent: TreeNode,
  parentBox: FlowBox,
  boxes: Map<TreeNode, FlowBox>,
  viewport: ViewportSize,
) {
  var children = parent.children;
  if (!children) return;
  for (var index = 0; index < children.length; index++) {
    var child = children[index]!;
    if (child.namespaceURI !== SVG_NS || !isRendered(child)) continue;
    var name = child.localName;
    if (name !== 'svg' && name !== 'foreignObject') continue;
    var basisWidth = parentBox.contentWidth;
    var basisHeight = parentBox.contentHeight;
    var childX = parseLength(child.getAttribute('x'), basisWidth) || 0;
    var childY = parseLength(child.getAttribute('y'), basisHeight) || 0;
    if (name === 'svg') {
      var nested = makeSvgBox(
        child,
        parentBox.contentX + childX,
        parentBox.contentY + childY,
        basisWidth,
        basisHeight,
        viewport,
        false,
      );
      boxes.set(child, nested);
      layoutSvgChildren(child, nested, boxes, viewport);
    } else {
      var margin = parseSides(child, 'margin', basisWidth, 0);
      var padding = parseSides(child, 'padding', basisWidth, 0);
      var border = borderSides(child, basisWidth);
      var width = parseLength(styleValue(child, 'width'), basisWidth);
      var height = parseLength(styleValue(child, 'height'), basisHeight);
      if (width === null) width = parseLength(child.getAttribute('width'), basisWidth);
      if (height === null) height = parseLength(child.getAttribute('height'), basisHeight);
      width = Math.max(0, width === null ? 0 : width);
      height = Math.max(0, height === null ? 0 : height);
      var x = parentBox.contentX + childX + margin.left;
      var y = parentBox.contentY + childY + margin.top;
      var foWidth = width + padding.left + padding.right + border.left + border.right;
      var foHeight = height + padding.top + padding.bottom + border.top + border.bottom;
      var fo: FlowBox = {
        kind: 'foreignObject',
        element: child,
        x: x,
        y: y,
        width: foWidth,
        height: foHeight,
        contentX: x + border.left + padding.left,
        contentY: y + border.top + padding.top,
        contentWidth: width,
        contentHeight: height,
        margin: margin,
        padding: padding,
        border: border,
      };
      fo.paddingBox = {
        x: x + border.left,
        y: y + border.top,
        width: foWidth - border.left - border.right,
        height: foHeight - border.top - border.bottom,
      };
      boxes.set(child, fo);
      layoutHtmlChildren(child, fo, fo, boxes, viewport);
    }
  }
}
export function placeInlineHtml(
  child: TreeNode,
  parentBox: FlowBox,
  flowY: number,
  line: LineState,
  positionedAncestor: FlowBox | null,
  boxes: Map<TreeNode, FlowBox>,
  viewport: ViewportSize,
) {
  var basis = parentBox.contentWidth;
  var edges = inlineEdges(child, basis);
  var margin = edges.margin;
  var padding = edges.padding;
  var border = edges.border;
  var layout = (
    typeof zipHost.__zipSvgHtmlTextLayout === 'function'
      ? zipHost.__zipSvgHtmlTextLayout(child)
      : { width: 0, height: 0 }
  ) as { width?: number; height?: number };
  var contentWidth = Math.max(0, layout.width || 0);
  var contentHeight = Math.max(0, layout.height || 0);
  var controlSize = fallbackControlSize(child);
  if (controlSize !== null) {
    contentWidth = controlSize.width;
    contentHeight = controlSize.height;
  }
  var inlineCssWidth = parseLength(styleValue(child, 'width'), basis);
  var inlineCssHeight = parseLength(styleValue(child, 'height'), parentBox.contentHeight);
  if (inlineCssWidth !== null && inlineCssWidth >= 0) contentWidth = inlineCssWidth;
  if (inlineCssHeight !== null && inlineCssHeight >= 0) contentHeight = inlineCssHeight;
  if (child.localName === 'object') {
    var cssWidth = parseLength(styleValue(child, 'width'), basis);
    var cssHeight = parseLength(styleValue(child, 'height'), parentBox.contentHeight);
    var replaced = objectSizing(child, parentBox, cssWidth, cssHeight, margin);
    if (replaced !== null) {
      contentWidth = replaced.width;
      contentHeight = replaced.height;
    }
  } else if (child.localName === 'iframe' || child.localName === 'frame') {
    var frameWidth = parseLength(styleValue(child, 'width'), basis);
    var frameHeight = parseLength(styleValue(child, 'height'), parentBox.contentHeight);
    if (frameWidth === null) frameWidth = parseLength(child.getAttribute('width'), basis);
    if (frameHeight === null)
      frameHeight = parseLength(child.getAttribute('height'), parentBox.contentHeight);
    contentWidth = Math.max(0, frameWidth === null ? 300 : frameWidth);
    contentHeight = Math.max(0, frameHeight === null ? 150 : frameHeight);
  }
  if (child.namespaceURI === HTML_NS) {
    var inlineMathKids = flatElementChildren(child);
    var hasInlineMath = false;
    for (var im = 0; im < inlineMathKids.length; im++) {
      if (isMathmlElement(inlineMathKids[im]!)) {
        hasInlineMath = true;
        break;
      }
    }
    if (hasInlineMath) {
      var outsideText = '';
      var outsideNodes = child.childNodes;
      for (var on = 0; outsideNodes && on < outsideNodes.length; on++) {
        var outsideNode = outsideNodes[on]!;
        if (outsideNode.nodeType === 3) outsideText += String(outsideNode.textContent || '');
        else if (outsideNode.nodeType === 1 && !isMathmlElement(outsideNode)) {
          outsideText += String(outsideNode.textContent || '');
        }
      }
      if (outsideText.trim() === '') contentWidth = 0;
    }
    for (var im = 0; im < inlineMathKids.length; im++) {
      if (!isMathmlElement(inlineMathKids[im]!)) continue;
      resetMathLayoutCaches();
      var inlineMathNode = buildMathNode(inlineMathKids[im]!);
      var inlineMathMargin = parseSides(inlineMathKids[im]!, 'margin', basis, 0);
      contentWidth = Math.max(
        contentWidth,
        inlineMathNode.width + inlineMathMargin.left + inlineMathMargin.right,
      );
      contentHeight = Math.max(
        contentHeight,
        inlineMathNode.ascent +
          inlineMathNode.descent +
          inlineMathMargin.top +
          inlineMathMargin.bottom,
      );
    }
  }
  var width = contentWidth + padding.left + padding.right + border.left + border.right;
  var height = contentHeight + padding.top + padding.bottom + border.top + border.bottom;
  var childDisplay = styleValue(child, 'display').toLowerCase();
  var isEmpty =
    String(child.textContent || '').trim() === '' && flatElementChildren(child).length === 0;
  var bottomBaseline =
    isEmpty &&
    (childDisplay === 'inline-block' ||
      childDisplay === 'inline-flex' ||
      childDisplay === 'inline-grid' ||
      child.localName === 'object' ||
      child.localName === 'iframe' ||
      child.localName === 'frame');
  var itemAscent;
  var itemDescent;
  if (bottomBaseline) {
    itemAscent = margin.top + height + margin.bottom;
    itemDescent = 0;
  } else {
    var contentBaseline = contentHeight * 0.8;
    itemAscent = margin.top + border.top + padding.top + contentBaseline;
    itemDescent =
      margin.bottom + border.bottom + padding.bottom + (contentHeight - contentBaseline);
  }
  if (itemAscent > line.ascent) {
    var delta = itemAscent - line.ascent;
    for (var li = 0; li < line.items.length; li++) {
      shiftBoxY(line.items[li]!, delta, boxes);
    }
    line.ascent = itemAscent;
  }
  if (itemDescent > line.descent) line.descent = itemDescent;
  var boxTop = flowY + (line.ascent - itemAscent);
  var x = parentBox.contentX + line.cursor + margin.left;
  var y = boxTop + margin.top;
  var box: FlowBox = {
    kind: 'inline',
    element: child,
    x: x,
    y: y,
    width: width,
    height: height,
    contentX: x + border.left + padding.left,
    contentY: y + border.top + padding.top,
    contentWidth: contentWidth,
    contentHeight: contentHeight,
    margin: margin,
    padding: padding,
    border: border,
  };
  box.paddingBox = {
    x: x + border.left,
    y: y + border.top,
    width: width - border.left - border.right,
    height: height - border.top - border.bottom,
  };
  boxes.set(child, box);
  line.items.push(child);
  line.cursor += margin.left + width + margin.right;
  var childPosition = styleValue(child, 'position').toLowerCase();
  var childPositioned = childPosition === 'relative' ? box : positionedAncestor;
  layoutHtmlChildren(child, box, childPositioned, boxes, viewport);
}

function hasListMarker(element: TreeNode): boolean {
  if (styleValue(element, 'display').toLowerCase() !== 'list-item') return false;
  var image = styleValue(element, 'list-style-image').toLowerCase();
  if (image !== '' && image !== 'none') return true;
  var type = styleValue(element, 'list-style-type').toLowerCase();
  return type !== 'none';
}

function collapsesTopMargin(parent: TreeNode, parentBox: FlowBox): boolean {
  if (parent.namespaceURI !== HTML_NS) return false;
  if (parentBox.border.top > 0 || parentBox.padding.top > 0) return false;
  var display = styleValue(parent, 'display').toLowerCase();
  if (display !== '' && display !== 'block' && display !== 'list-item') return false;
  var height = styleValue(parent, 'height').toLowerCase();
  if (height !== '' && height !== 'auto') return false;
  var overflow = styleValue(parent, 'overflow').toLowerCase();
  if (overflow !== '' && overflow !== 'visible' && overflow !== 'visible visible') return false;
  var overflowY = styleValue(parent, 'overflow-y').toLowerCase();
  if (overflowY !== '' && overflowY !== 'visible') return false;
  return true;
}

export function layoutHtmlChildren(
  parent: TreeNode,
  parentBox: FlowBox,
  positionedAncestor: FlowBox | null,
  boxes: Map<TreeNode, FlowBox>,
  viewport: ViewportSize,
) {
  var flowY = parentBox.contentY;
  var previousBottom = 0;
  var havePrevious = false;
  var line: LineState = { cursor: 0, ascent: 0, descent: 0, items: [] };
  function flushLine() {
    var height = line.ascent + line.descent;
    if (height > 0) flowY += height;
    line = { cursor: 0, ascent: 0, descent: 0, items: [] };
  }
  var children = flatElementChildren(parent);
  if (!children) return flowY;
  for (var index = 0; index < children.length; index++) {
    var child = children[index]!;
    if (!isRendered(child)) continue;
    if (child.namespaceURI === SVG_NS && child.localName === 'svg') {
      flushLine();
      var svgPosition = styleValue(child, 'position').toLowerCase();
      var svgX = parentBox.contentX;
      var svgY = flowY;
      if (svgPosition === 'absolute' || svgPosition === 'fixed') {
        var svgCb =
          svgPosition === 'fixed'
            ? viewport
            : positionedAncestor
              ? positionedAncestor.paddingBox!
              : viewport;
        var svgLeft = parseLength(styleValue(child, 'left'), svgCb.width);
        var svgTop = parseLength(styleValue(child, 'top'), svgCb.height);
        svgX = svgCb.x + (svgLeft === null ? 0 : svgLeft);
        svgY = svgCb.y + (svgTop === null ? 0 : svgTop);
      }
      var svgBox = makeSvgBox(
        child,
        svgX,
        svgY,
        parentBox.contentWidth,
        parentBox.contentHeight,
        viewport,
        false,
      );
      boxes.set(child, svgBox);
      layoutSvgChildren(child, svgBox, boxes, viewport);
      if (svgPosition !== 'absolute' && svgPosition !== 'fixed') {
        flowY = flowY + svgBox.margin.top + svgBox.height + svgBox.margin.bottom;
      }
    } else if (child.namespaceURI === MATHML_NS) {
      var mathDisplay = styleValue(child, 'display').toLowerCase();
      var mathPositionValue = styleValue(child, 'position').toLowerCase();
      var mathOutOfFlow = mathPositionValue === 'absolute' || mathPositionValue === 'fixed';
      var mathChildMargin = parseSides(child, 'margin', parentBox.contentWidth, 0);
      resetMathLayoutCaches();
      var mathChildNode = buildMathNode(child);
      if (mathDisplay === 'block' || mathOutOfFlow) {
        flushLine();
      }
      if (mathDisplay === 'block' && !mathOutOfFlow) {
        var mathWidthStyle = parseLength(styleValue(child, 'width'), parentBox.contentWidth);
        if (mathWidthStyle === null)
          mathWidthStyle = parseLength(styleValue(child, 'inline-size'), parentBox.contentWidth);
        if (mathWidthStyle === null) {
          var mathAvailable = parentBox.contentWidth - mathChildMargin.left - mathChildMargin.right;
          var mathExtra = mathAvailable - mathChildNode.width;
          if (mathExtra > 0) {
            for (var mathShift = 0; mathShift < mathChildNode.children.length; mathShift++) {
              mathChildNode.children[mathShift]!.dx += mathExtra / 2;
            }
            mathChildNode.innerWidth =
              (mathChildNode.innerWidth === undefined
                ? mathChildNode.width
                : mathChildNode.innerWidth) + mathExtra;
            mathChildNode.width += mathExtra;
          }
        }
      }
      var inlineMath = mathDisplay !== 'block' && !mathOutOfFlow;
      if (inlineMath) {
        var mathAscent = mathChildMargin.top + mathChildNode.ascent;
        var mathDescent = mathChildMargin.bottom + mathChildNode.descent;
        if (mathAscent > line.ascent) {
          var mathDelta = mathAscent - line.ascent;
          for (var mi = 0; mi < line.items.length; mi++) {
            shiftBoxY(line.items[mi]!, mathDelta, boxes);
          }
          line.ascent = mathAscent;
        }
        if (mathDescent > line.descent) line.descent = mathDescent;
        var inlineMathX = parentBox.contentX + line.cursor + mathChildMargin.left;
        placeMathNode(mathChildNode, inlineMathX, flowY + line.ascent, boxes);
        line.cursor += mathChildMargin.left + mathChildNode.width + mathChildMargin.right;
        line.items.push(child);
      } else {
        var mathX = parentBox.contentX + mathChildMargin.left;
        var mathY = flowY + mathChildMargin.top;
        placeMathNode(mathChildNode, mathX, mathY + mathChildNode.ascent, boxes);
        if (!mathOutOfFlow) {
          flowY = mathY + mathChildNode.ascent + mathChildNode.descent + mathChildMargin.bottom;
        }
      }
    } else if (child.namespaceURI === HTML_NS) {
      if (child.localName === 'br') {
        flushLine();
        continue;
      }
      var childPosition = styleValue(child, 'position').toLowerCase();
      var childOutOfFlow = childPosition === 'absolute' || childPosition === 'fixed';
      if (!childOutOfFlow && isInlineHtmlElement(child)) {
        placeInlineHtml(child, parentBox, flowY, line, positionedAncestor, boxes, viewport);
        continue;
      }
      flushLine();
      var collapseFirstChild = false;
      if (!childOutOfFlow) {
        var childMargin = parseSides(child, 'margin', parentBox.contentWidth, 0);
        if (child.localName === 'body' && !hasMarginDeclaration(child)) {
          childMargin = { top: 8, right: 8, bottom: 8, left: 8 };
        }
        if (
          !havePrevious &&
          line.items.length === 0 &&
          flowY === parentBox.contentY &&
          collapsesTopMargin(parent, parentBox)
        ) {
          flowY -= childMargin.top;
          collapseFirstChild = true;
        }
      }
      var flowBefore = flowY;
      if (!childOutOfFlow && havePrevious) {
        flowY -= Math.min(previousBottom, childMargin.top);
      }
      var nextFlowY = layoutBlock(child, parentBox, flowY, positionedAncestor, boxes, viewport);
      if (!childOutOfFlow) {
        var ownMargin = parseSides(child, 'margin', parentBox.contentWidth, 0);
        if (child.localName === 'body' && !hasMarginDeclaration(child)) {
          ownMargin = { top: 8, right: 8, bottom: 8, left: 8 };
        }
        var childBox = boxes.get(child);
        var collapsesThrough =
          !collapseFirstChild &&
          childBox !== undefined &&
          childBox.height === 0 &&
          childBox.border.top === 0 &&
          childBox.border.bottom === 0 &&
          childBox.padding.top === 0 &&
          childBox.padding.bottom === 0 &&
          !hasListMarker(child);
        if (collapsesThrough) {
          var combinedBottom = Math.max(
            havePrevious ? previousBottom : 0,
            childMargin === undefined ? 0 : childMargin.top,
            ownMargin.bottom,
          );
          flowY = flowBefore - (havePrevious ? previousBottom : 0) + combinedBottom;
          previousBottom = combinedBottom;
        } else {
          flowY = nextFlowY;
          previousBottom = ownMargin.bottom;
        }
        havePrevious = true;
      }
    }
  }
  var directText = false;
  if (parent.namespaceURI === HTML_NS && parent.childNodes) {
    for (var ti = 0; ti < parent.childNodes.length; ti++) {
      var textNode = parent.childNodes[ti]!;
      if (
        textNode.nodeType === 3 &&
        /\S/.test(String(textNode.data || textNode.textContent || ''))
      ) {
        directText = true;
        break;
      }
    }
  }
  if (directText) {
    var textHeight = htmlTextSize(parent).height || 0;
    if (textHeight > 0) {
      var lineHeight = line.ascent + line.descent;
      if (lineHeight > 0) {
        flowY += Math.max(lineHeight, textHeight);
        line = { cursor: 0, ascent: 0, descent: 0, items: [] };
      } else {
        flowY += textHeight;
      }
    }
  }
  flushLine();
  return flowY;
}
