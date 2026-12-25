import { find } from './properties';
import { computedFor } from './computed-style';
import { pxValue } from './text-lengths';
import { computedFallbackValue, itemsOf } from './computed-items-fallback';

export function parentComputedValue(element: Element, name: string): string | null {
  var parentNode = element.parentNode;
  if (parentNode === null || parentNode === undefined || parentNode.nodeType !== 1) return null;
  var parentItems = itemsOf(computedFor(parentNode as Element, ''));
  var position = find(parentItems, name);
  if (position !== -1) return parentItems[position]!.value;
  var fallback = computedFallbackValue(parentNode as Element, name);
  return fallback === '' ? null : fallback;
}

export function rootLineHeightOf(element: Element, rootFontSize: number): number {
  var document_ = element.ownerDocument;
  var root = document_ !== null && document_ !== undefined ? document_.documentElement : null;
  if (root === null || root === undefined || root === element) return rootFontSize * 1.2;
  var rootItems = itemsOf(computedFor(root, ''));
  var position = find(rootItems, 'line-height');
  var px = position === -1 ? null : pxValue(rootItems[position]!.value);
  return px === null ? rootFontSize * 1.2 : px;
}
