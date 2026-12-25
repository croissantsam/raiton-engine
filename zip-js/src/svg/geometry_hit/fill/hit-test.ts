import { host as zipHost } from 'zip:host';
import type { Box, HitElement, Matrix, Point, ShapeGeometry, Subpath } from './types';
import { API, SVG_NS, styleValue } from './state';
import { boxTolerance, flattenSubpath, pointInFillGeometry } from './geometry';
import {
  ancestorDisplayNone,
  clipAllows,
  hitBoundingBox,
  hitShape,
  isDisplayed,
  SKIP_HIT,
  localBBox,
  localPointOf,
  paintedAreas,
  pointInBox,
  pointerEventsOf,
  styleOf,
} from './elements';
import { borderRadiusAllows, hitTextElement } from './text';
import { backdropCatches, documentHitTestWithCache } from './document';

export function svgHitTest(
  root: Element,
  clientX: number,
  clientY: number,
  boxes: Map<Element, Box>,
): Element | null {
  var box = boxes.get(root);
  if (box === undefined) return null;
  if (
    clientX < box.x ||
    clientX > box.x + box.width ||
    clientY < box.y ||
    clientY > box.y + box.height
  )
    return null;
  if (!isDisplayed(root)) return null;
  if (!borderRadiusAllows(root, box, clientX, clientY)) return null;
  if (pointerEventsOf(root) === 'none') return null;
  var state: { hit: Element | null } = { hit: null };
  function walk(node: Element): void {
    if (node === null || node === undefined || node.nodeType !== 1) return;
    if (node.namespaceURI !== SVG_NS) return;
    var name = node.localName;
    if (SKIP_HIT[name] === true) return;
    if (!isDisplayed(node)) return;
    if (name === 'g' || name === 'a' || name === 'svg') {
      if (
        pointerEventsOf(node) === 'bounding-box' &&
        hitBoundingBox(node, clientX, clientY, boxes)
      ) {
        state.hit = node;
      }
      var children = node.children;
      if (children !== null && children !== undefined) {
        for (var i = 0; i < children.length; i++) walk(children[i]!);
      }
      return;
    }
    if (name === 'text') {
      var textHit = hitTextElement(node, clientX, clientY, boxes);
      if (textHit !== null) state.hit = textHit;
      return;
    }
    if (name === 'tspan') return;
    if (name === 'use') {
      if (pointerEventsOf(node) !== 'none' && hitBoundingBox(node, clientX, clientY, boxes))
        state.hit = node;
      return;
    }
    if (
      name === 'path' ||
      name === 'rect' ||
      name === 'circle' ||
      name === 'ellipse' ||
      name === 'line' ||
      name === 'polygon' ||
      name === 'polyline' ||
      name === 'image'
    ) {
      if (hitShape(node, clientX, clientY, boxes)) state.hit = node;
    }
  }
  var rootChildren = root.children;
  if (rootChildren !== null && rootChildren !== undefined) {
    for (var i = 0; i < rootChildren.length; i++) walk(rootChildren[i]!);
  }
  return state.hit === null ? root : state.hit;
}
export function composedParent(node: Element | null | undefined): Element | null | undefined {
  if (node === null || node === undefined) return null;
  if (node.assignedSlot !== null && node.assignedSlot !== undefined) return node.assignedSlot;
  var parent = node.parentNode;
  if (
    parent !== null &&
    parent !== undefined &&
    parent.nodeType === 11 &&
    (parent as ShadowRoot).host !== null &&
    (parent as ShadowRoot).host !== undefined
  )
    return (parent as ShadowRoot).host;
  return parent as Element | null;
}
export function isInertElement(element: Element): boolean {
  var node: Element | null | undefined = element;
  var depth = 0;
  while (node !== null && node !== undefined && node.nodeType === 1 && depth < 256) {
    if (typeof node.hasAttribute === 'function' && node.hasAttribute('inert')) return true;
    node = composedParent(node);
    depth++;
  }
  return false;
}
export function flatChildren(element: Element): Element[] {
  var root: Element | ShadowRoot =
    element.shadowRoot !== null && element.shadowRoot !== undefined && element.shadowRoot.childNodes
      ? element.shadowRoot
      : element;
  var nodes = root.childNodes;
  var out: Element[] = [];
  if (!nodes) return out;
  for (var index = 0; index < nodes.length; index++) {
    var node = nodes[index]!;
    if (node.nodeType !== 1) continue;
    if (
      (node as Element).localName === 'slot' &&
      typeof (node as unknown as HTMLSlotElement).assignedNodes === 'function'
    ) {
      var assigned: Node[] = [];
      try {
        assigned = (node as unknown as HTMLSlotElement).assignedNodes({ flatten: true });
      } catch (error) {
        assigned = [];
      }
      for (var ai = 0; ai < assigned.length; ai++) {
        if (assigned[ai]!.nodeType === 1) out.push(assigned[ai]! as Element);
      }
    } else {
      out.push(node as Element);
    }
  }
  return out;
}
export function flatDescendants(
  root: Element | null | undefined,
  out: Element[],
  depth: number,
): Element[] {
  if (root === null || root === undefined || depth > 64) return out;
  var children = flatChildren(root);
  for (var index = 0; index < children.length; index++) {
    out.push(children[index]!);
    flatDescendants(children[index]!, out, depth + 1);
  }
  return out;
}

export function htmlHitTest(
  doc: Document,
  x: number,
  y: number,
  boxes: Map<Element, Box>,
): Element | Document | null {
  var root = doc.documentElement;
  if (root === null || root === undefined) return null;
  var topLayer = zipHost.__zipDialogTopLayer;
  if (Array.isArray(topLayer)) {
    for (var ti = topLayer.length - 1; ti >= 0; ti--) {
      var dialog = topLayer[ti] as Element | null | undefined;
      if (dialog === null || dialog === undefined || dialog.nodeType !== 1) continue;
      if (isInertElement(dialog)) continue;
      var dialogBox = boxes.get(dialog);
      if (dialogBox === undefined) continue;
      var inDialog =
        dialogBox !== undefined &&
        x >= dialogBox.x &&
        y >= dialogBox.y &&
        x < dialogBox.x + dialogBox.width &&
        y < dialogBox.y + dialogBox.height;
      var best: Element | null = inDialog ? dialog : null;
      var descendants = flatDescendants(dialog, [], 0);
      for (var di = 0; di < descendants.length; di++) {
        var child = descendants[di];
        if (child === null || child === undefined || child.nodeType !== 1) continue;
        if (child.namespaceURI !== 'http://www.w3.org/1999/xhtml') continue;
        if (isInertElement(child)) continue;
        var childBox = boxes.get(child);
        if (childBox === undefined) continue;
        if (
          x < childBox.x ||
          y < childBox.y ||
          x >= childBox.x + childBox.width ||
          y >= childBox.y + childBox.height
        )
          continue;
        best = child;
      }
      if (best !== null) return best;
      if (typeof dialog.matches === 'function' && dialog.matches(':modal') === true) return doc;
      continue;
    }
  }
  if (Array.isArray(topLayer)) {
    for (var mi = topLayer.length - 1; mi >= 0; mi--) {
      var modal = topLayer[mi] as Element | null | undefined;
      if (modal === null || modal === undefined || modal.nodeType !== 1) continue;
      if (typeof modal.matches === 'function' && modal.matches(':modal') !== true) continue;
      if (isInertElement(modal)) continue;
      var modalBox = boxes.get(modal);
      if (
        modalBox !== undefined &&
        x >= modalBox.x &&
        y >= modalBox.y &&
        x < modalBox.x + modalBox.width &&
        y < modalBox.y + modalBox.height
      ) {
        break;
      }
      return doc;
    }
  }
  var all = flatDescendants(root, [], 0);
  var hit: Element | null = null;
  for (var index = 0; index < all.length; index++) {
    var element = all[index];
    if (element === null || element === undefined || element.nodeType !== 1) continue;
    if (
      element.namespaceURI !== 'http://www.w3.org/1999/xhtml' &&
      element.namespaceURI !== 'http://www.w3.org/1998/Math/MathML'
    )
      continue;
    if (isInertElement(element)) continue;
    var box = boxes.get(element);
    if (box === undefined) continue;
    if ((styleValue(element, 'display') as string).toLowerCase() === 'none') continue;
    if ((styleValue(element, 'visibility') as string).toLowerCase() === 'hidden') continue;
    if ((styleValue(element, 'pointer-events') as string).toLowerCase() === 'none') continue;
    if (x < box.x || y < box.y || x >= box.x + box.width || y >= box.y + box.height) continue;
    hit = element;
  }
  return hit;
}
export function documentHitTest(doc: Document, x: number, y: number): Element | Document | null {
  var previousHitStyles = (
    zipHost as unknown as { __zipSvgHitStyles?: Map<unknown, unknown> | undefined }
  ).__zipSvgHitStyles;
  (
    zipHost as unknown as { __zipSvgHitStyles?: Map<unknown, unknown> | undefined }
  ).__zipSvgHitStyles = new Map();
  try {
    return documentHitTestWithCache(doc, x, y);
  } finally {
    (
      zipHost as unknown as { __zipSvgHitStyles?: Map<unknown, unknown> | undefined }
    ).__zipSvgHitStyles = previousHitStyles;
  }
}
