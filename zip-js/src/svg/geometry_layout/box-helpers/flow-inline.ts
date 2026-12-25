// Inline elements, their edges and the shifts of their boxes.

import type { FlowBox, TreeNode } from './types';
import { HTML_NS } from './context';
import { borderSides, parseSides, styleValue } from './style';
import { flatElementChildren } from './viewport';

export function shiftBoxBy(box: FlowBox, dx: number, dy: number) {
  box.x += dx;
  box.y += dy;
  if (box.contentX !== undefined) box.contentX += dx;
  if (box.contentY !== undefined) box.contentY += dy;
  if (box.paddingBox) {
    box.paddingBox.x += dx;
    box.paddingBox.y += dy;
  }
}
export function shiftSubtree(
  element: TreeNode,
  dx: number,
  dy: number,
  boxes: Map<TreeNode, FlowBox>,
) {
  var box = boxes.get(element);
  if (box !== undefined) shiftBoxBy(box, dx, dy);
  var children = element.children;
  if (!children) return;
  for (var index = 0; index < children.length; index++) {
    var child = children[index]!;
    if (styleValue(child, 'position').toLowerCase() === 'fixed') continue;
    shiftSubtree(child, dx, dy, boxes);
  }
}

export var BLOCK_HTML: Record<string, boolean> = {
  div: true,
  p: true,
  ul: true,
  ol: true,
  li: true,
  h1: true,
  h2: true,
  h3: true,
  h4: true,
  h5: true,
  h6: true,
  section: true,
  article: true,
  header: true,
  footer: true,
  nav: true,
  main: true,
  aside: true,
  form: true,
  table: true,
  pre: true,
  blockquote: true,
  figure: true,
  figcaption: true,
  hr: true,
  fieldset: true,
  dl: true,
  dt: true,
  dd: true,
  address: true,
  details: true,
  summary: true,
  body: true,
  html: true,
  head: true,
  style: true,
  script: true,
};
export function isInlineHtmlElement(element: TreeNode) {
  if (element.namespaceURI !== HTML_NS) return false;
  var display = styleValue(element, 'display').toLowerCase();
  if (
    display === 'inline' ||
    display === 'inline-block' ||
    display === 'inline-flex' ||
    display === 'inline-grid'
  )
    return true;
  if (display !== '') return false;
  return BLOCK_HTML[element.localName] !== true;
}
export var INLINE_EDGE_CACHE = new WeakMap();
export function inlineEdges(child: TreeNode, basis: number | undefined) {
  var signature =
    (child.getAttribute('class') || '') +
    '\u0001' +
    (child.getAttribute('style') || '') +
    '\u0001' +
    (child.getAttribute('dir') || '') +
    '\u0001' +
    basis;
  var cached = INLINE_EDGE_CACHE.get(child);
  if (cached !== undefined && cached.signature === signature) return cached.edges;
  var edges = {
    margin: parseSides(child, 'margin', basis, 0),
    padding: parseSides(child, 'padding', basis, 0),
    border: borderSides(child, basis),
  };
  INLINE_EDGE_CACHE.set(child, { signature: signature, edges: edges });
  return edges;
}
export function shiftBoxY(element: TreeNode, delta: number, boxes: Map<TreeNode, FlowBox>) {
  if (delta === 0) return;
  var box = boxes.get(element);
  if (box !== undefined) {
    box.y += delta;
    box.contentY += delta;
    if (box.paddingBox !== undefined) box.paddingBox.y += delta;
  }
  var kids = flatElementChildren(element);
  for (var index = 0; index < kids.length; index++) {
    shiftBoxY(kids[index]!, delta, boxes);
  }
}
