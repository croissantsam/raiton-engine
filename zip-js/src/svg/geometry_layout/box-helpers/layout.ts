// The cached layout tree of a document.

import { host as zipHost } from 'zip:host';
import type { FlowBox, TreeNode } from './types';
import { API, HTML_NS, SKIP_HTML, SKIP_SVG, SVG_NS } from './context';
import { styleValue } from './style';
import { flatElementChildren, frameViewportRect, makeSvgBox, viewportRect } from './viewport';
import { layoutHtmlChildren, layoutSvgChildren } from './flow';
export var LAYOUT_CACHE = new WeakMap();
// Scroll offsets of the scroll containers of the document. The boxes of the
// layout stay in document coordinates; elementClientRect subtracts these
// offsets so a scrolled descendant moves relative to the viewport.
export var SCROLL = new WeakMap<object, { top: number; left: number }>();
export function scrollOf(element: TreeNode): { top: number; left: number } {
  var doc = element.ownerDocument as unknown as {
    documentElement?: TreeNode | null;
    scrollingElement?: TreeNode | null;
  } | null;
  if (doc && (element === doc.scrollingElement || element === doc.documentElement)) {
    return {
      left: Number((globalThis as unknown as { scrollX?: number }).scrollX) || 0,
      top: Number((globalThis as unknown as { scrollY?: number }).scrollY) || 0,
    };
  }
  var state = SCROLL.get(element);
  return state === undefined ? { left: 0, top: 0 } : { left: state.left || 0, top: state.top || 0 };
}
export function scrollsOverflow(element: TreeNode): boolean {
  var doc = element.ownerDocument as unknown as {
    documentElement?: TreeNode | null;
    scrollingElement?: TreeNode | null;
  } | null;
  if (doc && (element === doc.scrollingElement || element === doc.documentElement)) return true;
  var names = ['overflow', 'overflow-x', 'overflow-y'];
  for (var index = 0; index < names.length; index++) {
    var value = styleValue(element, names[index]!);
    if (/(?:^|\s)(?:auto|scroll|hidden)(?:\s|$)/.test(value)) return true;
  }
  return false;
}
export var LAYOUT_ATTRS = [
  'width',
  'height',
  'x',
  'y',
  'rx',
  'ry',
  'cx',
  'cy',
  'r',
  'viewBox',
  'preserveAspectRatio',
  'transform',
  'style',
  'class',
  'hidden',
  'open',
  'popover',
  'display',
  'position',
  'top',
  'left',
  'right',
  'bottom',
  'margin',
  'padding',
  'border',
  'font',
  'font-size',
  'depth',
  'lspace',
  'rspace',
  'displaystyle',
  'scriptlevel',
  'mathsize',
  'mathvariant',
  'movablelimits',
  'accent',
  'accentunder',
  'linethickness',
  'stretchy',
  'symmetric',
  'largeop',
  'maxsize',
  'minsize',
  'voffset',
];
export var LAYOUT_ATTR_EXACT: Record<string, boolean> = {};
export var LAYOUT_ATTR_LOWER: Record<string, string> = {};
for (var layoutAttrIndex = 0; layoutAttrIndex < LAYOUT_ATTRS.length; layoutAttrIndex++) {
  var layoutAttrName = LAYOUT_ATTRS[layoutAttrIndex]!;
  LAYOUT_ATTR_EXACT[layoutAttrName] = true;
  LAYOUT_ATTR_LOWER[layoutAttrName.toLowerCase()] = layoutAttrName;
}
export function layoutSignature(root: TreeNode) {
  var parts: string[] = [];
  function walk(element: TreeNode) {
    if (element === null || element === undefined || element.nodeType !== 1) return;
    var name = element.localName || '';
    if (element.namespaceURI === HTML_NS && SKIP_HTML[name]! && name !== 'style') return;
    if (element.namespaceURI === SVG_NS && SKIP_SVG[name]! && name !== 'style') return;
    var attrParts: string[] = [];
    var inlineStyle: string | null = null;
    var hidden = false;
    var hasPopover = false;
    var attrNames: string[] | null = null;
    if (typeof element.getAttributeNames === 'function') {
      try {
        attrNames = element.getAttributeNames();
      } catch (error) {
        attrNames = null;
      }
    }
    if (attrNames !== null) {
      for (var na = 0; na < attrNames.length; na++) {
        var presentName = attrNames[na]!;
        if (presentName === 'style') inlineStyle = element.getAttribute('style');
        if (presentName === 'hidden') hidden = true;
        if (presentName === 'popover') hasPopover = true;
        var canonicalAttr: string | null = null;
        if (LAYOUT_ATTR_EXACT[presentName] === true) {
          canonicalAttr = presentName;
        } else if (element.namespaceURI === HTML_NS) {
          canonicalAttr = LAYOUT_ATTR_LOWER[presentName.toLowerCase()] || null;
        }
        if (canonicalAttr !== null) {
          var presentValue = element.getAttribute(canonicalAttr);
          if (presentValue !== null && presentValue !== undefined) {
            attrParts.push(canonicalAttr + '=' + presentValue);
          }
        }
      }
    } else if (typeof element.getAttribute === 'function') {
      for (var a = 0; a < LAYOUT_ATTRS.length; a++) {
        var value = element.getAttribute(LAYOUT_ATTRS[a]!);
        if (value !== null && value !== undefined) attrParts.push(LAYOUT_ATTRS[a]! + '=' + value);
      }
      inlineStyle = element.getAttribute('style');
      hidden = typeof element.hasAttribute === 'function' && element.hasAttribute('hidden');
      hasPopover = typeof element.hasAttribute === 'function' && element.hasAttribute('popover');
    }
    if (element !== root) {
      if (inlineStyle && /(?:^|;)\s*display\s*:\s*none\b/i.test(String(inlineStyle))) return;
      if (hidden) return;
    }
    parts.push(name);
    for (var ai = 0; ai < attrParts.length; ai++) parts.push(attrParts[ai]!);
    if (name === 'dialog' && typeof element.matches === 'function') {
      try {
        parts.push('modal=' + (element.matches(':modal') ? '1' : '0'));
      } catch (error) {}
    }
    if (hasPopover && typeof element.matches === 'function') {
      try {
        parts.push('popoveropen=' + (element.matches(':popover-open') ? '1' : '0'));
      } catch (error) {}
    }
    if (name === 'style' && element.textContent)
      parts.push('t=' + element.textContent.length + ':' + element.textContent.slice(0, 4096));
    if (name === 'object') {
      try {
        var content = element.contentDocument;
        var contentRoot = content && content.documentElement;
        if (contentRoot) {
          parts.push(
            'cd=' +
              String(contentRoot.getAttribute('width')) +
              '|' +
              String(contentRoot.getAttribute('height')) +
              '|' +
              String(contentRoot.getAttribute('viewBox')),
          );
        }
      } catch (error) {}
    }
    var children = flatElementChildren(element);
    parts.push('[');
    for (var c = 0; c < children.length; c++) walk(children[c]!);
    parts.push(']');
  }
  walk(root);
  return parts.join('\u0001');
}
export function layoutDocumentBoxes(target: TreeNode) {
  var document_ = target.ownerDocument || globalThis.document;
  var root = document_ && document_.documentElement;
  if (!root) return new Map();
  var viewport = viewportRect();
  var rev = (zipHost as { __zipDocumentRevision?: () => number }).__zipDocumentRevision;
  var signature =
    viewport.width +
    'x' +
    viewport.height +
    '|' +
    (typeof rev === 'function'
      ? 'r' + String(rev())
      : layoutSignature(root as unknown as TreeNode));
  var layoutCached = LAYOUT_CACHE.get(root);
  if (layoutCached !== undefined && layoutCached.signature === signature) {
    return layoutCached.boxes;
  }
  var boxes = new Map();
  if (root.namespaceURI === SVG_NS && root.localName === 'svg') {
    var rootBox;
    if (frameViewportRect() !== null) {
      rootBox = {
        kind: 'svg',
        element: root,
        x: 0,
        y: 0,
        width: viewport.width,
        height: viewport.height,
        contentX: 0,
        contentY: 0,
        contentWidth: viewport.width,
        contentHeight: viewport.height,
        margin: { top: 0, right: 0, bottom: 0, left: 0 },
        padding: { top: 0, right: 0, bottom: 0, left: 0 },
        border: { top: 0, right: 0, bottom: 0, left: 0 },
        paddingBox: { x: 0, y: 0, width: viewport.width, height: viewport.height },
      };
    } else {
      rootBox = makeSvgBox(
        root as unknown as TreeNode,
        0,
        0,
        viewport.width,
        viewport.height,
        viewport,
        true,
      );
    }
    boxes.set(root as unknown as TreeNode, rootBox);
    layoutSvgChildren(root as unknown as TreeNode, rootBox as unknown as FlowBox, boxes, viewport);
    LAYOUT_CACHE.set(root, { signature: signature, boxes: boxes });
    return boxes;
  }
  var htmlBox = {
    kind: 'root',
    element: root,
    x: 0,
    y: 0,
    width: viewport.width,
    height: viewport.height,
    contentX: 0,
    contentY: 0,
    contentWidth: viewport.width,
    contentHeight: viewport.height,
    margin: { top: 0, right: 0, bottom: 0, left: 0 },
    padding: { top: 0, right: 0, bottom: 0, left: 0 },
    border: { top: 0, right: 0, bottom: 0, left: 0 },
    paddingBox: { x: 0, y: 0, width: viewport.width, height: viewport.height },
  };
  boxes.set(root as unknown as TreeNode, htmlBox as unknown as FlowBox);
  layoutHtmlChildren(
    root as unknown as TreeNode,
    htmlBox as unknown as FlowBox,
    null,
    boxes,
    viewport,
  );
  LAYOUT_CACHE.set(root, { signature: signature, boxes: boxes });
  return boxes;
}

export function inSkippedSubtree(element: TreeNode) {
  var node: TreeNode | null = element;
  while (node && node.nodeType === 1) {
    var name = node.localName || '';
    if (node.namespaceURI === SVG_NS && SKIP_SVG[name]!) return true;
    var display = styleValue(node, 'display').toLowerCase();
    if (display === 'none') return true;
    if (typeof API.presentation === 'function') {
      var rawDisplay = API.presentation(node, 'display');
      if (
        rawDisplay !== null &&
        rawDisplay !== undefined &&
        String(rawDisplay).trim().toLowerCase() === 'none'
      )
        return true;
    }
    node = node.parentNode;
  }
  return false;
}
