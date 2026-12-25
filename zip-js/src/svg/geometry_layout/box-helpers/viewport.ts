// Viewport rectangles, SVG sizes and box constructors.

import { host as zipHost } from 'zip:host';
import type { SvgLayoutBox, TreeNode, ViewportSize } from './types';
import { borderSides, parseLength, parseSides, styleValue } from './style';
export function frameViewportRect() {
  var frame = null;
  try {
    frame = globalThis.frameElement;
  } catch (error) {
    frame = null;
  }
  if (frame === null || frame === undefined) return null;
  try {
    if (typeof frame.getBoundingClientRect === 'function') {
      var rect = frame.getBoundingClientRect();
      if (rect.width > 0 || rect.height > 0) {
        return { x: 0, y: 0, width: rect.width, height: rect.height };
      }
    }
  } catch (error) {}
  return null;
}
export function viewportRect() {
  var frameRect = frameViewportRect();
  if (frameRect !== null) return frameRect;
  return {
    x: 0,
    y: 0,
    width: globalThis.innerWidth || 1024,
    height: globalThis.innerHeight || 768,
  };
}
export function svgSize(
  element: TreeNode,
  basisWidth: number,
  basisHeight: number,
  viewport: ViewportSize,
  fullDefault: boolean,
) {
  var ratio = null;
  var viewBox = element.getAttribute('viewBox');
  if (viewBox !== null && viewBox !== undefined) {
    var parts = String(viewBox)
      .trim()
      .split(/[\s,]+/);
    if (parts.length === 4) {
      var vw = parseLength(parts[2]!, 0),
        vh = parseLength(parts[3]!, 0);
      if (vw !== null && vh !== null && vw > 0 && vh > 0) ratio = vw / vh;
    }
  }
  var width = parseLength(styleValue(element, 'width'), basisWidth);
  var height = parseLength(styleValue(element, 'height'), basisHeight);
  if (width === null) width = parseLength(element.getAttribute('width'), basisWidth);
  if (height === null) height = parseLength(element.getAttribute('height'), basisHeight);
  if (width === null && height === null) {
    if (ratio !== null) {
      width = fullDefault ? viewport.width : Math.max(0, basisWidth);
      height = width / ratio;
    } else {
      width = fullDefault ? viewport.width : 300;
      height = fullDefault ? viewport.height : 150;
    }
  } else if (width === null) {
    width = ratio !== null ? height! * ratio : fullDefault ? viewport.width : 300;
  } else if (height === null) {
    height = ratio !== null ? width / ratio : fullDefault ? viewport.height : 150;
  }
  return { width: Math.max(0, width!), height: Math.max(0, height!) };
}
export function makeSvgBox(
  element: TreeNode,
  marginX: number,
  marginY: number,
  basisWidth: number,
  basisHeight: number,
  viewport: ViewportSize,
  fullDefault: boolean,
) {
  var margin = parseSides(element, 'margin', basisWidth, 0);
  var padding = parseSides(element, 'padding', basisWidth, 0);
  var border = borderSides(element, basisWidth);
  var size = svgSize(element, basisWidth, basisHeight, viewport, fullDefault);
  var x = marginX + margin.left;
  var y = marginY + margin.top;
  var width = size.width + padding.left + padding.right + border.left + border.right;
  var height = size.height + padding.top + padding.bottom + border.top + border.bottom;
  var box: SvgLayoutBox = {
    kind: 'svg',
    element: element,
    x: x,
    y: y,
    width: width,
    height: height,
    contentX: x + border.left + padding.left,
    contentY: y + border.top + padding.top,
    contentWidth: size.width,
    contentHeight: size.height,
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
  return box;
}
export function flatElementChildren(element: TreeNode) {
  var root =
    element.shadowRoot !== null && element.shadowRoot !== undefined && element.shadowRoot.childNodes
      ? element.shadowRoot
      : element;
  var nodes = root.childNodes;
  var out: TreeNode[] = [];
  if (!nodes) return out;
  for (var index = 0; index < nodes.length; index++) {
    var node = nodes[index]!;
    if (node.nodeType !== 1) continue;
    if (node.localName === 'slot' && typeof node.assignedNodes === 'function') {
      var assigned: TreeNode[] = [];
      try {
        assigned = node.assignedNodes({ flatten: true });
      } catch (error) {
        assigned = [];
      }
      for (var ai = 0; ai < assigned.length; ai++) {
        if (assigned[ai]!.nodeType === 1) out.push(assigned[ai]!);
      }
    } else {
      out.push(node);
    }
  }
  return out;
}
export function htmlTextSize(element: TreeNode) {
  if (typeof zipHost.__zipSvgHtmlTextLayout !== 'function') return { width: 0, height: 0 };
  try {
    var layout = zipHost.__zipSvgHtmlTextLayout(element) as
      | { width?: number; height?: number }
      | null
      | undefined;
    return layout || { width: 0, height: 0 };
  } catch (error) {
    return { width: 0, height: 0 };
  }
}
