import { host as zipHost } from 'zip:host';
import type { CustomDoc, CustomNode, CustomView } from './types';
import { ELEMENT_REGISTRY, GLOBAL, ROOT_REGISTRY } from './state';

export var shadowRootOf: ((node: CustomNode) => CustomNode | null) | null = null;
export function walk(node: CustomNode | null | undefined, visit: (node: CustomNode) => void): void {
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
        node: CustomNode,
      ) => CustomNode | null;
    }
    var shadow = shadowRootOf === null ? null : shadowRootOf(node);
    if (shadow !== null && shadow !== undefined) {
      for (
        var shadowChild = shadow.firstChild;
        shadowChild !== null;
        shadowChild = shadowChild.nextSibling
      ) {
        walk(shadowChild, visit);
      }
    }
  }
  for (var child = node.firstChild; child !== null; child = child.nextSibling) {
    walk(child, visit);
  }
}

// The window of the node document of an element, or null when the document
// has no browsing context.
export function documentRealmOf(element: CustomNode): CustomView | null {
  try {
    var document = element.ownerDocument as CustomDoc | null | undefined;
    if (document === null || document === undefined) {
      return null;
    }
    var view = document.defaultView;
    return view === null || view === undefined ? null : view;
  } catch (error) {
    return null;
  }
}

export function viewRegistry(view: CustomView | null | undefined): object {
  if (view === null || view === undefined) {
    return GLOBAL;
  }
  var registry = view.customElements as object | null | undefined;
  return registry === undefined || registry === null ? GLOBAL : registry;
}

// The global registry of the node document of an element.
export function documentRegistry(element: CustomNode): object {
  return viewRegistry(documentRealmOf(element));
}

// The global registry of the document that created an element.
export function creationRegistry(document: CustomDoc): object {
  try {
    return viewRegistry(document.defaultView);
  } catch (error) {
    return GLOBAL;
  }
}

// Returns the registry of an element: its own, the one of the shadow root
// that holds it, or the global registry of its node document.
export function registryFor(element: CustomNode): object {
  var own = ELEMENT_REGISTRY.get(element);
  if (own !== undefined) {
    return own as object;
  }
  // An HTML element a creator made before any definition kept the global
  // registry of its document at creation. The note records that document,
  // so a move under a scoped registry or adoption does not change it.
  var origin = element.__zipDefaultRegistry;
  if (origin !== undefined && origin !== null) {
    return creationRegistry(origin as CustomDoc);
  }
  var ancestor = element.parentNode;
  while (ancestor !== null && ancestor !== undefined) {
    var inherited = ELEMENT_REGISTRY.get(ancestor);
    if (inherited !== undefined) {
      return inherited as object;
    }
    ancestor = ancestor.parentNode;
  }
  var root = element;
  for (;;) {
    var parent = root.parentNode;
    if (parent === null || parent === undefined) {
      break;
    }
    root = parent;
  }
  if (typeof zipHost.__zipShadowHost === 'function') {
    var host = zipHost.__zipShadowHost(root);
    if (host !== null && host !== undefined) {
      var chosen = ROOT_REGISTRY.get(root);
      if (chosen !== undefined) {
        return chosen as object;
      }
      return documentRegistry(element);
    }
  }
  return documentRegistry(element);
}
