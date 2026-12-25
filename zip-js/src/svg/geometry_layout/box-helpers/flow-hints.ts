// Inline hints for HTML content inside a foreign box.

import { host as zipHost } from 'zip:host';
import type { TreeNode } from './types';
import { HTML_NS, MATHML_NS, SVG_NS } from './context';
import { borderSides, isRendered, parseLength, parseSides, styleValue } from './style';
import { flatElementChildren, htmlTextSize } from './viewport';
import { isMathmlElement } from './math-font';
import { buildMathNode } from './math-node';
import { resetMathLayoutCaches } from './math-row';
import { isInlineHtmlElement } from './flow-inline';

export function fallbackControlSize(element: TreeNode): { width: number; height: number } | null {
  if (element.namespaceURI !== HTML_NS) return null;
  var tag = (element.localName || '').toLowerCase();
  if (tag === 'input') {
    var type = '';
    try {
      var raw = element.getAttribute('type');
      if (raw !== null && raw !== undefined) type = String(raw).trim().toLowerCase();
    } catch (error) {}
    if (type === 'checkbox' || type === 'radio') return { width: 13, height: 13 };
    if (type === 'color') return { width: 44, height: 23 };
    if (type === '' || type === 'text' || type === 'search' || type === 'range')
      return { width: 130, height: 20 };
    if (type === 'button' || type === 'submit' || type === 'reset')
      return { width: 50, height: 20 };
    return null;
  }
  if (tag === 'meter') return { width: 80, height: 16 };
  if (tag === 'progress') return { width: 160, height: 16 };
  if (tag === 'button') {
    if (
      flatElementChildren(element).length === 0 &&
      String(element.textContent || '').trim() === ''
    )
      return { width: 50, height: 20 };
  }
  return null;
}

export function outerHintWidth(element: TreeNode, basis: number | undefined) {
  if (element.namespaceURI === MATHML_NS) {
    resetMathLayoutCaches();
    var mathNode = buildMathNode(element);
    var mathMargin = parseSides(element, 'margin', basis, 0);
    return mathMargin.left + mathMargin.right + mathNode.width;
  }
  if (element.namespaceURI === SVG_NS && element.localName === 'svg') {
    var margin = parseSides(element, 'margin', basis, 0);
    var padding = parseSides(element, 'padding', basis, 0);
    var border = borderSides(element, basis);
    var content = parseLength(styleValue(element, 'width'), basis);
    if (content === null) content = parseLength(element.getAttribute('width'), basis);
    if (content === null) content = 300;
    return (
      margin.left +
      margin.right +
      padding.left +
      padding.right +
      border.left +
      border.right +
      Math.max(0, content)
    );
  }
  if (element.namespaceURI === HTML_NS) {
    var ownMargin = parseSides(element, 'margin', basis, 0);
    var ownPadding = parseSides(element, 'padding', basis, 0);
    var ownBorder = borderSides(element, basis);
    var ownWidth = parseLength(styleValue(element, 'width'), basis);
    if (ownWidth === null) {
      ownWidth = 0;
      var control = fallbackControlSize(element);
      if (control !== null) {
        ownWidth = control.width;
      } else if (
        isInlineHtmlElement(element) &&
        typeof zipHost.__zipSvgHtmlInlineWidth === 'function'
      ) {
        ownWidth = zipHost.__zipSvgHtmlInlineWidth(element) as number;
      } else {
        var children = flatElementChildren(element);
        for (var index = 0; index < children.length; index++) {
          if (!isRendered(children[index]!)) continue;
          ownWidth = Math.max(ownWidth, outerHintWidth(children[index]!, basis));
        }
        ownWidth = Math.max(ownWidth, htmlTextSize(element).width || 0);
      }
    }
    return (
      ownMargin.left +
      ownMargin.right +
      ownPadding.left +
      ownPadding.right +
      ownBorder.left +
      ownBorder.right +
      Math.max(0, ownWidth)
    );
  }
  return 0;
}
