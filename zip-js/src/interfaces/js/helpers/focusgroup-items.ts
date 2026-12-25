// Focusgroup owners, items and reading order.
import { host as zipHost } from 'zip:host';
import type { El } from './focus-inert';
import { isProgrammaticallyFocusable, shadowRootOf } from './focus-inert';
import { plainGet } from './core-types';
import { isSequentiallyFocusable } from './focus-order';
import { composedParent, elementChildren, focusgroupTokens } from './focusgroup-model';
import type { FocusgroupTokens } from './focusgroup-model';

export interface GroupSpec {
  root: El;
  tokens: FocusgroupTokens;
}

// An item of a focusgroup can take focus with `focus()`, including an element
// with a negative tabindex. Only sequentially focusable items are targets of
// a directional move.
export function isFocusgroupItem(element: El): boolean {
  if (isSequentiallyFocusable(element)) return true;
  if (plainGet(element, 'tabindex') === null) return false;
  return isProgrammaticallyFocusable(element);
}

// Flex containers with `reading-flow: flex-visual` order their items by the
// visual order: CSS `order`, then the flex direction (and `direction` for a
// row). The order is cached until the document tree or the stylesheets change;
// focus changes alone keep it valid.
interface ReadingOrderEntry {
  epoch: string;
  signature: string;
  ordered: El[];
}

var READING_ORDER = new WeakMap<El, ReadingOrderEntry>();

function currentStyleEpoch(): string {
  var host = zipHost as unknown as { __zipStyleEpoch?: () => number };
  return typeof host.__zipStyleEpoch === 'function' ? String(host.__zipStyleEpoch()) : '';
}

function childSignature(parent: El, children: El[]): string {
  var parts: string[] = [];
  if (parent.getAttribute !== undefined) {
    parts.push(String(parent.getAttribute('class') || ''));
    parts.push(String(parent.getAttribute('style') || ''));
  }
  for (var index = 0; index < children.length; index++) {
    var child = children[index]!;
    var id = child.getAttribute !== undefined ? String(child.getAttribute('id') || '') : '';
    var part = id + ':' + child.localName;
    if (child.getAttribute !== undefined) {
      part += ':' + String(child.getAttribute('class') || '');
      part += ':' + String(child.getAttribute('style') || '');
    }
    parts.push(part);
  }
  return parts.join('\u0001');
}

function styleText(element: El, name: string): string {
  try {
    if (typeof globalThis.getComputedStyle !== 'function') return '';
    var style = globalThis.getComputedStyle(element as unknown as Element);
    if (style === null || style === undefined || typeof style.getPropertyValue !== 'function') {
      return '';
    }
    return String(style.getPropertyValue(name) || '')
      .trim()
      .toLowerCase();
  } catch (error) {
    return '';
  }
}

function orderedChildren(parent: El): El[] {
  var children = elementChildren(parent);
  if (children.length < 2 || parent.nodeType !== 1) return children;
  var epoch = currentStyleEpoch();
  var signature = childSignature(parent, children);
  var cached = READING_ORDER.get(parent);
  if (cached !== undefined && cached.epoch === epoch && cached.signature === signature) {
    return cached.ordered;
  }
  var flow = styleText(parent, 'reading-flow');
  var display = styleText(parent, 'display');
  var ordered = children;
  if (
    flow.split(/[\t\n\f\r ]+/).indexOf('flex-visual') !== -1 &&
    (display === 'flex' || display === 'inline-flex')
  ) {
    var row: { child: El; index: number; order: number }[] = [];
    for (var index = 0; index < children.length; index++) {
      var child = children[index]!;
      var order = parseInt(styleText(child, 'order') || '0', 10);
      if (isNaN(order)) order = 0;
      row.push({ child: child, index: index, order: order });
    }
    row.sort(function (left, right) {
      if (left.order !== right.order) return left.order - right.order;
      return left.index - right.index;
    });
    var direction = styleText(parent, 'flex-direction') || 'row';
    var writingDirection = styleText(parent, 'direction') || 'ltr';
    var reverse =
      direction.indexOf('-reverse') !== -1 ||
      (direction.indexOf('row') === 0 && writingDirection === 'rtl');
    if (reverse) row.reverse();
    ordered = [];
    for (var ri = 0; ri < row.length; ri++) ordered.push(row[ri]!.child);
  }
  READING_ORDER.set(parent, { epoch: epoch, signature: signature, ordered: ordered });
  return ordered;
}

// The items of a focusgroup owner, in tree order. A nested focusgroup is one
// item (the element itself when it is focusable) and hides its contents; an
// opt-out (`none`) subtree is skipped whole.
// An open popover or dialog with its own focusgroup sits in the top layer:
// its scope is separate and it is not an item of an ancestor group.
function isInTopLayer(element: El): boolean {
  if (typeof element.matches !== 'function') return false;
  try {
    return element.matches(':popover-open') === true || element.matches(':modal') === true;
  } catch (error) {
    return false;
  }
}

function collectDescendants(parent: El, items: El[]): void {
  var children = orderedChildren(parent);
  for (var index = 0; index < children.length; index++) {
    var child = children[index]!;
    var tokens = focusgroupTokens(child);
    if (tokens !== null) {
      if (tokens.none) continue;
      if (isInTopLayer(child)) continue;
      if (isFocusgroupItem(child)) items.push(child);
      continue;
    }
    if (isFocusgroupItem(child)) items.push(child);
    // A shadow root of a descendant is a separate focusgroup scope: its
    // focusgroups and items are not part of the light group.
    collectDescendants(child, items);
  }
}

export function collectItems(owner: El, items: El[]): void {
  var shadow = shadowRootOf(owner);
  if (shadow !== null) {
    // A focusgroup on a shadow host owns the items of its shadow tree.
    var children = elementChildren(shadow);
    for (var index = 0; index < children.length; index++) {
      var child = children[index]!;
      var tokens = focusgroupTokens(child);
      if (tokens !== null) {
        if (tokens.none) continue;
        if (isInTopLayer(child)) continue;
        if (isFocusgroupItem(child)) items.push(child);
        continue;
      }
      if (isFocusgroupItem(child)) items.push(child);
      collectDescendants(child, items);
    }
    return;
  }
  collectDescendants(owner, items);
}

export function owningGroup(active: El): GroupSpec | null {
  var own = focusgroupTokens(active);
  if (own !== null && own.none) return null;
  var current = composedParent(active);
  var guard = 0;
  while (current !== null && guard < 512) {
    var tokens = focusgroupTokens(current);
    if (tokens !== null) {
      if (tokens.none) return null;
      return { root: current, tokens: tokens };
    }
    current = composedParent(current);
    guard++;
  }
  return null;
}
