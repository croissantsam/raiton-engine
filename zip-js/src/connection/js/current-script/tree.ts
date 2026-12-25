import { host as zipHost } from 'zip:host';
import type { ConnNode } from './types';

export var shadowRootOf: null | ((node: ConnNode) => ConnNode | null | undefined) = null;
export function walk(node: ConnNode | null | undefined, visit: (node: ConnNode) => void): void {
  if (node === null || typeof node !== 'object') {
    return;
  }
  visit(node);
  var type = node.nodeType;
  if (type !== 1 && type !== 9 && type !== 11) {
    return;
  }
  if (type === 1) {
    if (node.localName === 'template' && node.content !== null && node.content !== undefined) {
      return;
    }
    if (shadowRootOf === null && typeof zipHost.__zipShadowRootOf === 'function') {
      shadowRootOf = zipHost.__zipShadowRootOf as unknown as (
        node: ConnNode,
      ) => ConnNode | null | undefined;
    }
    var shadow = shadowRootOf === null ? null : shadowRootOf(node);
    if (shadow !== null && shadow !== undefined) {
      for (
        var shadowChild = shadow.firstChild as ConnNode | null;
        shadowChild !== null;
        shadowChild = shadowChild.nextSibling as ConnNode | null
      ) {
        walk(shadowChild, visit);
      }
    }
  }
  for (
    var child = node.firstChild as ConnNode | null;
    child !== null;
    child = child.nextSibling as ConnNode | null
  ) {
    walk(child, visit);
  }
}
