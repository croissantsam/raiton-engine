// Sequential focus navigation moves (Tab and Shift+Tab) over scopes.
import { focusElementCore, shadowRootOf } from './focus-inert';
import type { El } from './focus-inert';
import { activeOf, radioGroup } from './focus-helpers';
import type { Doc } from './core-types';
import { plainGet } from './core-types';
import { hasNativeDirectionalInput } from './focusgroup-model';
import { windowState } from '../../../shared/window-state';
import {
  elementChildren,
  composedParent,
  isSequentiallyFocusable,
  parseTabIndexValue,
} from './focus-order-tree';
import type { Order } from './focus-order-tree';
import {
  GROUP_MEMORY,
  buildOrder,
  buildOrderForRoots,
  isRadioInput,
  nearestGroupOwner,
} from './focus-order-groups';
import type { GroupEntry } from './focus-order-groups';

// The focus orders of scopes removed by a negative tabindex (a host's shadow
// tree or a slot's assigned nodes), from the nearest to the outermost, used
// when the focus starts inside one of them.
function excludedScopeOrders(active: El): Order[] {
  var orders: Order[] = [];
  var current: El | null = active;
  var guard = 0;
  while (current !== null && guard < 256) {
    guard++;
    var parent = composedParent(current);
    if (parent !== null && parent.nodeType === 1) {
      var shadow = shadowRootOf(parent);
      if (shadow !== null) {
        var tab = parseTabIndexValue(plainGet(parent, 'tabindex'));
        if (tab !== null && tab < 0) {
          orders.push(buildOrderForRoots(elementChildren(shadow)));
        }
      }
    }
    var slot: El | null = null;
    try {
      var assigned = current['assignedSlot'];
      if (assigned !== null && assigned !== undefined) slot = assigned as unknown as El;
    } catch (error) {
      slot = null;
    }
    if (slot !== null) {
      var slotTab = parseTabIndexValue(plainGet(slot, 'tabindex'));
      if (slotTab !== null && slotTab < 0) {
        var assignedNodes: El[] = [];
        try {
          var nodes = (slot['assignedNodes'] as (options?: { flatten?: boolean }) => El[])({
            flatten: false,
          });
          for (var ai = 0; ai < nodes.length; ai++) {
            var node = nodes[ai];
            if (node !== null && node !== undefined && node.nodeType === 1) {
              assignedNodes.push(node as unknown as El);
            }
          }
        } catch (error) {
          assignedNodes = [];
        }
        if (assignedNodes.length > 0) orders.push(buildOrderForRoots(assignedNodes));
      }
    }
    if (parent === null) break;
    current = parent;
  }
  return orders;
}

// The next stop for `active` inside one removed scope: the next item of that
// scope's order, or when `active` is itself removed, the closest item in tree
// order after it.
function nextInExcludedScope(order: Order, active: El, backward: boolean): El | null {
  var list = order.focusables;
  for (var index = 0; index < list.length; index++) {
    if (list[index]!.node !== active) continue;
    if (backward) return index > 0 ? list[index - 1]!.node : null;
    return index + 1 < list.length ? list[index + 1]!.node : null;
  }
  var activeTree = order.tree.get(active);
  if (activeTree === undefined) {
    var ancestor = composedParent(active);
    var guard = 0;
    while (ancestor !== null && guard < 256) {
      activeTree = order.tree.get(ancestor);
      if (activeTree !== undefined) break;
      ancestor = composedParent(ancestor);
      guard++;
    }
  }
  if (activeTree === undefined) return null;
  var found: El | null = null;
  if (backward) {
    for (var bi = 0; bi < list.length; bi++) {
      if (list[bi]!.tree < activeTree) found = list[bi]!.node;
    }
  } else {
    var bestTree = Infinity;
    for (var fi = 0; fi < list.length; fi++) {
      if (list[fi]!.tree > activeTree && list[fi]!.tree < bestTree) {
        bestTree = list[fi]!.tree;
        found = list[fi]!.node;
      }
    }
  }
  return found;
}

// The next or previous sequentially focusable element in tree order, inside
// the document. A native directional input handler uses this to escape its
// focusgroup to the adjacent item instead of jumping to the segment entry.
function adjacentFocusable(
  document_: El,
  active: El,
  backward: boolean,
  skip: Set<El> | null,
): El | null {
  var all: El[] = [];
  function walk(element: El): void {
    if (isSequentiallyFocusable(element)) all.push(element);
    var children = elementChildren(element);
    for (var i = 0; i < children.length; i++) walk(children[i]!);
  }
  var roots = elementChildren(document_);
  for (var r = 0; r < roots.length; r++) walk(roots[r]!);
  var index = all.indexOf(active);
  if (index === -1) return null;
  var step = backward ? -1 : 1;
  for (var at = index + step; at >= 0 && at < all.length; at += step) {
    var candidate = all[at]!;
    if (skip !== null && skip.has(candidate)) continue;
    return candidate;
  }
  return null;
}

// Leaves a frame document for its parent when the sequential order of the
// frame runs out in that direction. The parent's active element is the frame
// element, so the parent's own order continues from the frame's position.
function leaveFrame(document_: El, active: El | null, backward: boolean): boolean {
  var view = (
    document_ as unknown as {
      defaultView?: {
        frameElement?: El | null;
        parent?: unknown;
      } | null;
    }
  ).defaultView;
  if (view === null || view === undefined) return false;
  var frame = view.frameElement;
  if (frame === null || frame === undefined) return false;
  var parentView = view.parent;
  if (parentView === null || parentView === undefined || parentView === view) return false;
  var parentDocument = frame.ownerDocument;
  if (parentDocument === null || parentDocument === undefined) return false;
  var navigate = windowState(parentView)['sequentialFocusNavigation'];
  if (typeof navigate !== 'function') return false;
  if (active !== null && active !== undefined) {
    var setFocus = windowState(globalThis)['setFocus'];
    if (typeof setFocus === 'function') {
      (setFocus as (...args: unknown[]) => unknown)(active, false);
    }
  }
  (navigate as (...args: unknown[]) => unknown)(parentDocument, backward);
  return true;
}

export function moveSequentialFocus(document_: El, backward: boolean): void {
  var active = activeOf(document_ as unknown as Doc) as unknown as El | null | undefined;
  var activeOwner: GroupEntry | null = null;
  if (active !== null && active !== undefined && active.nodeType === 1) {
    activeOwner = nearestGroupOwner(active);
    if (activeOwner !== null && activeOwner.tokens.memory) {
      GROUP_MEMORY.set(activeOwner.node, active);
    }
  }
  var order = buildOrder(document_);
  var list = order.focusables;
  if (activeOwner !== null && active !== null && active !== undefined && active.nodeType === 1) {
    if (hasNativeDirectionalInput(active)) {
      var skip: Set<El> | null = null;
      if (isRadioInput(active)) {
        skip = new Set<El>();
        var radios = radioGroup(active);
        for (var ri = 0; ri < radios.length; ri++) skip.add(radios[ri]!);
      }
      var adjacent = adjacentFocusable(document_, active, backward, skip);
      if (adjacent !== null) {
        focusElementCore(adjacent);
        return;
      }
    }
    // A negative-tabindex element inside a group is not a tab stop: Tab leaves
    // the whole focusgroup in that direction instead of choosing its entry.
    if (!isSequentiallyFocusable(active)) {
      var ownerRoot = activeOwner.node;
      var rootTree = order.tree.get(ownerRoot);
      if (rootTree === undefined) rootTree = 0;
      var activeTree = order.tree.get(active);
      if (activeTree === undefined) activeTree = rootTree;
      var escape: El | null = null;
      if (backward) {
        for (var bi = 0; bi < list.length; bi++) {
          if (list[bi]!.tree < rootTree) escape = list[bi]!.node;
        }
      } else {
        for (var fi = 0; fi < list.length; fi++) {
          var candidateNode = list[fi]!.node;
          if (list[fi]!.tree <= activeTree) continue;
          var candidateOwner = nearestGroupOwner(candidateNode);
          if (candidateOwner !== null && candidateOwner.node === ownerRoot) continue;
          escape = candidateNode;
          break;
        }
      }
      if (escape !== null) {
        focusElementCore(escape);
        return;
      }
    }
  }
  if (list.length === 0) return;

  var index = -1;
  for (var ci = 0; ci < list.length; ci++) {
    if (list[ci]!.node === active) {
      index = ci;
      break;
    }
  }
  if (
    active !== null &&
    active !== undefined &&
    active.nodeType === 1 &&
    ((backward && index === 0) || (!backward && index === list.length - 1)) &&
    leaveFrame(document_, active, backward)
  ) {
    return;
  }
  if (index < 0 && active !== null && active !== undefined && active.nodeType === 1) {
    var scopes = excludedScopeOrders(active);
    for (var sc = 0; sc < scopes.length; sc++) {
      var innerNext = nextInExcludedScope(scopes[sc]!, active, backward);
      if (innerNext !== null && innerNext !== active) {
        focusElementCore(innerNext);
        return;
      }
    }
  }
  var next: El | null = null;
  if (index >= 0) {
    if (backward) {
      next = list[index > 0 ? index - 1 : list.length - 1]!.node;
    } else {
      next = list[index + 1 < list.length ? index + 1 : 0]!.node;
    }
  } else {
    var docAny = document_ as unknown as { body?: El; documentElement?: El };
    if (
      active === null ||
      active === undefined ||
      active === docAny.body ||
      active === docAny.documentElement
    ) {
      focusElementCore(backward ? list[list.length - 1]!.node : list[0]!.node);
      return;
    }
    var activeTree = order.tree.get(active);
    if (activeTree === undefined) {
      var ancestor = active === null || active === undefined ? null : composedParent(active);
      var guard = 0;
      while (
        ancestor !== null &&
        (activeTree = order.tree.get(ancestor)) === undefined &&
        guard < 256
      ) {
        ancestor = composedParent(ancestor);
        guard++;
      }
      if (activeTree === undefined) activeTree = -1;
    }
    if (backward) {
      for (var bi = 0; bi < list.length; bi++) {
        if (list[bi]!.tree < activeTree) next = list[bi]!.node;
      }
      if (next === null) next = list[list.length - 1]!.node;
    } else {
      var bestTree = Infinity;
      for (var fi = 0; fi < list.length; fi++) {
        if (list[fi]!.tree > activeTree && list[fi]!.tree < bestTree) {
          bestTree = list[fi]!.tree;
          next = list[fi]!.node;
        }
      }
      if (next === null) next = list[0]!.node;
    }
  }
  if (next !== null && next !== active) focusElementCore(next, backward);
}
