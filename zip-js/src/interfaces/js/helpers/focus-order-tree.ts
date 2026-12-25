// Tree helpers and focusability checks for sequential focus navigation.
import { inputType, isContentEditable, isInertForFocus } from './focus-inert';
import type { El } from './focus-inert';
import { plainGet, plainHas } from './core-types';

export interface Entry {
  node: El;
  order: number;
  tree: number;
  focus: boolean;
  scope?: Scope;
}

export interface Scope {
  entries: Entry[];
  ordered: Entry[];
}

export interface Order {
  focusables: { node: El; tree: number }[];
  tree: Map<El, number>;
}

export function parseTabIndexValue(raw: unknown): number | null {
  if (raw === null || raw === undefined) return null;
  var text = String(raw).trim();
  if (!/^[+-]?\d+$/.test(text)) return null;
  var value = Number(text);
  return Number.isFinite(value) ? value : null;
}

export function elementChildren(root: El): El[] {
  var out: El[] = [];
  var nodes = root.childNodes;
  if (nodes === null || nodes === undefined) return out;
  for (var index = 0; index < nodes.length; index++) {
    var child = nodes[index];
    if (child !== null && child !== undefined && child.nodeType === 1) {
      out.push(child as unknown as El);
    }
  }
  return out;
}

export function treeRootOf(node: El): El {
  var current = node;
  var guard = 0;
  while (current.parentNode !== null && current.parentNode !== undefined && guard < 512) {
    current = current.parentNode as El;
    guard++;
  }
  return current;
}

export function isInShadowTree(element: El): boolean {
  var root = treeRootOf(element);
  return root.nodeType === 11 && root['host'] !== null && root['host'] !== undefined;
}

export function composedParent(node: El): El | null {
  var parent = node.parentNode as El | null | undefined;
  if (parent === null || parent === undefined) return null;
  if (parent.nodeType === 11) {
    var host = parent['host'] as El | null | undefined;
    return host === null || host === undefined ? null : host;
  }
  return parent;
}

function computedStyleOf(element: El): { display: string; visibility: string } | null {
  try {
    if (typeof globalThis.getComputedStyle !== 'function') return null;
    var style = globalThis.getComputedStyle(element as unknown as Element);
    if (style === null || style === undefined) return null;
    var display = '';
    var visibility = '';
    if (typeof style.getPropertyValue === 'function') {
      display = String(style.getPropertyValue('display') || '').trim();
      visibility = String(style.getPropertyValue('visibility') || '').trim();
    }
    if (display === '' && typeof style.display === 'string') display = style.display.trim();
    if (visibility === '' && typeof style.visibility === 'string') {
      visibility = style.visibility.trim();
    }
    return { display: display, visibility: visibility };
  } catch (error) {
    return null;
  }
}

// SVG elements that never render. An element inside one of them cannot take
// focus, even when it has a tabindex, because no box exists for it.
var SVG_NS = 'http://www.w3.org/2000/svg';
var SVG_NEVER_RENDERED: Record<string, boolean> = {
  defs: true,
  desc: true,
  metadata: true,
  title: true,
  symbol: true,
  pattern: true,
  marker: true,
  mask: true,
  clipPath: true,
  filter: true,
  linearGradient: true,
  radialGradient: true,
  style: true,
  script: true,
  animate: true,
  animateMotion: true,
  animateTransform: true,
  set: true,
};

// Whether the element is rendered and can take focus. A parent with
// display:none or hidden removes its whole subtree.
function isRendered(element: El): boolean {
  if (element.namespaceURI === SVG_NS && SVG_NEVER_RENDERED[element.localName || ''] === true) {
    return false;
  }
  var style = computedStyleOf(element);
  if (style !== null) {
    if (style.display === 'none' || style.display === 'contents') return false;
    if (style.visibility === 'hidden' || style.visibility === 'collapse') return false;
  }
  var current: El | null = composedParent(element);
  var guard = 0;
  while (current !== null && guard < 256) {
    guard++;
    if (current.nodeType !== 1) break;
    if (current.namespaceURI === SVG_NS && SVG_NEVER_RENDERED[current.localName || ''] === true) {
      return false;
    }
    if (plainHas(current, 'hidden') || plainHas(current, 'inert')) return false;
    var parentStyle = computedStyleOf(current);
    if (parentStyle !== null && parentStyle.display === 'none') return false;
    current = composedParent(current);
  }
  return true;
}

function naturallyFocusable(element: El): boolean {
  var name = element.localName;
  if (
    name === 'button' ||
    name === 'input' ||
    name === 'select' ||
    name === 'textarea' ||
    name === 'iframe' ||
    name === 'summary'
  ) {
    return true;
  }
  if (
    (name === 'video' || name === 'audio') &&
    typeof element.hasAttribute === 'function' &&
    element.hasAttribute('controls')
  ) {
    return true;
  }
  if (
    (name === 'a' || name === 'area') &&
    typeof element.hasAttribute === 'function' &&
    element.hasAttribute('href')
  ) {
    return true;
  }
  return isContentEditable(element);
}

export function isSequentiallyFocusable(element: El): boolean {
  if (element.nodeType !== 1) return false;
  if (element['disabled'] === true) return false;
  if (plainHas(element, 'hidden') || plainHas(element, 'inert')) return false;
  if (isInertForFocus(element)) return false;
  if (element.localName === 'input' && inputType(element) === 'hidden') return false;
  var raw = plainGet(element, 'tabindex');
  var tab = parseTabIndexValue(raw);
  if (raw !== null && tab !== null && tab < 0) return false;
  if (raw !== null && tab === null && !naturallyFocusable(element)) return false;
  if (!isRendered(element)) return false;
  if (raw !== null && tab !== null) return true;
  if (naturallyFocusable(element)) return true;
  return false;
}

export function sortScope(scope: Scope): void {
  var positive: Entry[] = [];
  var rest: Entry[] = [];
  for (var index = 0; index < scope.entries.length; index++) {
    var entry = scope.entries[index]!;
    if (entry.order > 0) positive.push(entry);
    else rest.push(entry);
  }
  positive.sort(function (left, right) {
    if (left.order !== right.order) return left.order - right.order;
    return left.tree - right.tree;
  });
  scope.ordered = positive.concat(rest);
  for (var second = 0; second < scope.ordered.length; second++) {
    var child = scope.ordered[second]!.scope;
    if (child !== undefined) sortScope(child);
  }
}

export function flattenScope(scope: Scope, out: { node: El; tree: number }[]): void {
  for (var index = 0; index < scope.ordered.length; index++) {
    var entry = scope.ordered[index]!;
    if (entry.focus) out.push({ node: entry.node, tree: entry.tree });
    if (entry.scope !== undefined) flattenScope(entry.scope, out);
  }
}
