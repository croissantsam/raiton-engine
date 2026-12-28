// Block boxes inside a foreign box: placement, sizing and their HTML subtree.

import type { FlowBox, SideValues, TreeNode, ViewportSize } from './types';
import { HTML_NS, SVG_NS } from './context';
import {
  borderSides,
  hasMarginDeclaration,
  isRendered,
  parseLength,
  parseSides,
  splitSides,
  styleValue,
} from './style';
import { flatElementChildren, htmlTextSize } from './viewport';
import { outerHintWidth } from './flow-hints';
import { shiftSubtree } from './flow-inline';
import { layoutHtmlChildren } from './flow-html';

export function addHtmlElement(
  element: TreeNode,
  elementBox: FlowBox,
  boxes: Map<TreeNode, FlowBox>,
  viewport: ViewportSize,
  positionedAncestor: FlowBox | null,
) {
  boxes.set(element, elementBox);
  var ownPosition = styleValue(element, 'position').toLowerCase();
  var childPositioned =
    ownPosition === 'relative' || ownPosition === 'absolute' || ownPosition === 'fixed'
      ? elementBox
      : positionedAncestor;
  var flowEnd = layoutHtmlChildren(element, elementBox, childPositioned, boxes, viewport);
  elementBox.contentHeight = Math.max(0, flowEnd - elementBox.contentY);
  if (elementBox.heightFixed === undefined || !elementBox.heightFixed) {
    elementBox.height =
      elementBox.contentHeight +
      elementBox.padding.top +
      elementBox.padding.bottom +
      elementBox.border.top +
      elementBox.border.bottom;
  }
  if (elementBox.paddingBox) {
    elementBox.paddingBox.height =
      elementBox.height - elementBox.border.top - elementBox.border.bottom;
  }
}
export function objectSizing(
  element: TreeNode,
  parentBox: FlowBox,
  cssWidth: number | null,
  cssHeight: number | null,
  margin: SideValues,
) {
  var root = null;
  try {
    var content = element.contentDocument;
    if (content !== null && content !== undefined) root = content.documentElement;
  } catch (error) {}
  if (!root || root.namespaceURI !== SVG_NS || root.localName !== 'svg') return null;
  var ratio = null;
  var viewBox = root.getAttribute('viewBox');
  if (viewBox !== null && viewBox !== undefined) {
    var parts = String(viewBox)
      .trim()
      .split(/[\s,]+/);
    if (parts.length === 4) {
      var vw = parseLength(parts[2], 0),
        vh = parseLength(parts[3], 0);
      if (vw !== null && vh !== null && vw > 0 && vh > 0) ratio = vw / vh;
    }
  }
  var attrWidth = parseLength(root.getAttribute('width'), parentBox.contentWidth);
  var attrHeight = parseLength(root.getAttribute('height'), parentBox.contentHeight);
  var explicitWidth = cssWidth !== null ? cssWidth : attrWidth;
  var explicitHeight = cssHeight !== null ? cssHeight : attrHeight;
  var usedWidth, usedHeight;
  if (explicitWidth !== null && explicitHeight !== null) {
    usedWidth = explicitWidth;
    usedHeight = explicitHeight;
  } else if (explicitWidth !== null) {
    usedWidth = explicitWidth;
    usedHeight = ratio !== null ? usedWidth / ratio : 150;
  } else if (explicitHeight !== null) {
    usedHeight = explicitHeight;
    usedWidth = ratio !== null ? usedHeight * ratio : 300;
  } else if (ratio !== null) {
    usedWidth = Math.max(0, parentBox.contentWidth - margin.left - margin.right);
    usedHeight = usedWidth / ratio;
  } else {
    usedWidth = 300;
    usedHeight = 150;
  }
  return { width: Math.max(0, usedWidth), height: Math.max(0, usedHeight) };
}
function isVerticalWritingMode(element: TreeNode): boolean {
  var mode = styleValue(element, 'writing-mode').toLowerCase();
  return (
    mode === 'vertical-rl' ||
    mode === 'vertical-lr' ||
    mode === 'sideways-rl' ||
    mode === 'sideways-lr'
  );
}

export function layoutBlock(
  element: TreeNode,
  parentBox: FlowBox,
  flowY: number,
  positionedAncestor: FlowBox | null,
  boxes: Map<TreeNode, FlowBox>,
  viewport: ViewportSize,
) {
  var basis = parentBox.contentWidth;
  var margin = parseSides(element, 'margin', basis, 0);
  if (
    element.namespaceURI === HTML_NS &&
    element.localName === 'body' &&
    !hasMarginDeclaration(element)
  ) {
    margin = { top: 8, right: 8, bottom: 8, left: 8 };
  }
  var padding = parseSides(element, 'padding', basis, 0);
  var border = borderSides(element, basis);
  var position = styleValue(element, 'position').toLowerCase();
  if (position === '' && element.namespaceURI === HTML_NS && element.localName === 'dialog') {
    position = 'absolute';
  }
  var absolute = position === 'absolute' || position === 'fixed';
  var width = parseLength(styleValue(element, 'width'), basis);
  var heightBasis = parentBox.contentHeight;
  var height = parseLength(styleValue(element, 'height'), heightBasis);
  var contentWidth;
  var borderX;
  var borderY;
  if (absolute) {
    var fixedContains =
      positionedAncestor !== null &&
      positionedAncestor !== undefined &&
      positionedAncestor.kind === 'foreignObject';
    var cb =
      position === 'fixed' && !fixedContains
        ? viewport
        : positionedAncestor
          ? positionedAncestor.paddingBox!
          : viewport;
    heightBasis = cb.height;
    height = parseLength(styleValue(element, 'height'), heightBasis);
    var left = parseLength(styleValue(element, 'left'), cb.width);
    var top = parseLength(styleValue(element, 'top'), cb.height);
    if (left === null || top === null) {
      var inset = styleValue(element, 'inset');
      if (inset !== '') {
        var insetParts = splitSides(inset);
        if (left === null) left = parseLength(insetParts[3], cb.width);
        if (top === null) top = parseLength(insetParts[0], cb.height);
      }
    }
    if (left === null) left = 0;
    if (top === null) top = 0;
    borderX = cb.x + left + margin.left;
    borderY = cb.y + top + margin.top;
    if (width === null) {
      contentWidth = 0;
      var children = flatElementChildren(element);
      for (var index = 0; index < children.length; index++) {
        if (!isRendered(children[index]!)) continue;
        contentWidth = Math.max(contentWidth, outerHintWidth(children[index]!, cb.width));
      }
      if (element.namespaceURI === HTML_NS) {
        contentWidth = Math.max(contentWidth, htmlTextSize(element).width || 0);
      }
    } else {
      contentWidth = Math.max(0, width);
    }
  } else {
    borderX = parentBox.contentX + margin.left;
    borderY = flowY + margin.top;
    var vertical = isVerticalWritingMode(element);
    if (width === null) {
      var hasRenderedChild = false;
      var blockChildren = flatElementChildren(element);
      for (var bc = 0; bc < blockChildren.length; bc++) {
        if (isRendered(blockChildren[bc]!)) {
          hasRenderedChild = true;
          break;
        }
      }
      if (vertical && !hasRenderedChild) {
        var verticalText =
          String(element.textContent || '').trim() !== ''
            ? Math.max(0, htmlTextSize(element).height || 0)
            : 0;
        contentWidth = verticalText;
      } else {
        contentWidth = Math.max(
          0,
          parentBox.contentWidth -
            margin.left -
            margin.right -
            padding.left -
            padding.right -
            border.left -
            border.right,
        );
      }
    } else {
      contentWidth = Math.max(0, width);
    }
  }
  if (element.namespaceURI === HTML_NS) {
    var display = styleValue(element, 'display').toLowerCase();
    var tableCell = display === 'table-cell';
    var verticalWriting = isVerticalWritingMode(element);
    var maxWidthLimit = parseLength(styleValue(element, 'max-width'), basis);
    if (
      maxWidthLimit !== null &&
      maxWidthLimit >= 0 &&
      contentWidth > maxWidthLimit &&
      (!tableCell || !verticalWriting)
    ) {
      contentWidth = maxWidthLimit;
    }
    if (height !== null) {
      var maxHeightLimit = parseLength(styleValue(element, 'max-height'), heightBasis);
      if (
        maxHeightLimit !== null &&
        maxHeightLimit >= 0 &&
        height > maxHeightLimit &&
        (!tableCell || verticalWriting)
      ) {
        height = maxHeightLimit;
      }
    }
  }
  if (element.namespaceURI === HTML_NS && element.localName === 'object') {
    var replacedObject = objectSizing(element, parentBox, width, height, margin);
    if (replacedObject !== null) {
      contentWidth = replacedObject.width;
      height = replacedObject.height;
    }
  }
  if (!absolute && width !== null && styleValue(element, 'direction').toLowerCase() === 'rtl') {
    // An over-constrained block in RTL keeps its right margin edge on the
    // containing block's content edge, so its left margin becomes negative.
    var totalBlockWidth = contentWidth + padding.left + padding.right + border.left + border.right;
    borderX = parentBox.contentX + parentBox.contentWidth - margin.right - totalBlockWidth;
  }
  var box: FlowBox = {
    kind: 'block',
    element: element,
    x: borderX,
    y: borderY,
    width: contentWidth + padding.left + padding.right + border.left + border.right,
    height: 0,
    contentX: borderX + border.left + padding.left,
    contentY: borderY + border.top + padding.top,
    contentWidth: contentWidth,
    contentHeight: 0,
    margin: margin,
    padding: padding,
    border: border,
    heightFixed: height !== null,
  };
  box.paddingBox = {
    x: borderX + border.left,
    y: borderY + border.top,
    width: box.width - border.left - border.right,
    height: 0,
  };
  addHtmlElement(element, box, boxes, viewport, positionedAncestor);
  if (height !== null) {
    box.contentHeight = Math.max(0, height);
    box.height = height + padding.top + padding.bottom + border.top + border.bottom;
    box.paddingBox.height = box.height - border.top - border.bottom;
  }
  if (element.namespaceURI === HTML_NS && element.localName === 'dialog' && absolute) {
    var hasLeft =
      styleValue(element, 'left') !== '' ||
      styleValue(element, 'inset') !== '' ||
      styleValue(element, 'inset-inline-start') !== '';
    var hasTop =
      styleValue(element, 'top') !== '' ||
      styleValue(element, 'inset') !== '' ||
      styleValue(element, 'inset-block-start') !== '';
    var modalDialog = typeof element.matches === 'function' && element.matches(':modal') === true;
    var dialogDx = hasLeft ? 0 : (viewport.width - box.width) / 2 - box.x;
    var dialogDy = 0;
    if (!hasTop && modalDialog) {
      dialogDy = (viewport.height - box.height) / 2 - box.y;
    }
    if (dialogDx !== 0 || dialogDy !== 0) {
      shiftSubtree(element, dialogDx, dialogDy, boxes);
    }
  }
  if (position === 'relative') {
    var relLeft = parseLength(styleValue(element, 'left'), parentBox.contentWidth);
    var relRight = parseLength(styleValue(element, 'right'), parentBox.contentWidth);
    var relTop = parseLength(styleValue(element, 'top'), parentBox.contentHeight);
    var relBottom = parseLength(styleValue(element, 'bottom'), parentBox.contentHeight);
    var relDx = relLeft !== null ? relLeft : relRight !== null ? -relRight : 0;
    var relDy = relTop !== null ? relTop : relBottom !== null ? -relBottom : 0;
    if (relDx !== 0 || relDy !== 0) shiftSubtree(element, relDx, relDy, boxes);
  }
  return flowY + margin.top + box.height + margin.bottom;
}
