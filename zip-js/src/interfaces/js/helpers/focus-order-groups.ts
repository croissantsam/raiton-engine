// Focusgroup and radio groups in the sequential focus navigation order.
import { delegatesFocusOf, shadowRootOf } from './focus-inert';
import type { El } from './focus-inert';
import { inputType } from './focus-inert';
import { plainGet, plainHas } from './core-types';
import { focusgroupTokens } from './focusgroup-model';
import {
  elementChildren,
  composedParent,
  flattenScope,
  isInShadowTree,
  isSequentiallyFocusable,
  parseTabIndexValue,
  sortScope,
  treeRootOf,
} from './focus-order-tree';
import type { Order, Scope } from './focus-order-tree';

// Builds the sequential focus navigation order: each Document, shadow root and
// slot is a scope. Within a scope, positive tabindex values come first, then
// the rest in tree order, and a nested scope expands at the position of its
// host or slot. A host or slot with a negative tabindex removes its scope.
interface GroupNode {
  node: El;
  tokens: NonNullable<ReturnType<typeof focusgroupTokens>>;
  tree: number;
}

export interface GroupEntry {
  node: El;
  tokens: NonNullable<ReturnType<typeof focusgroupTokens>>;
}

interface GroupSpan {
  node: El;
  tokens: NonNullable<ReturnType<typeof focusgroupTokens>>;
  tree: number;
}

// The last item focused inside a focusgroup that remembers it.
export var GROUP_MEMORY = new WeakMap<El, El>();

export function rememberFocusgroupItem(owner: El, _from: El, to: El): void {
  if (focusgroupTokens(owner) !== null) GROUP_MEMORY.set(owner, to);
}

// The nearest focusgroup ancestor whose items contain `node`. An opt-out
// subtree (`none`) owns nothing, so its focusable elements stay normal stops.
export function nearestGroupOwner(node: El): GroupEntry | null {
  // An element with `focusgroup="none"` opts itself out: it stays an ordinary
  // tab stop and is not an item of an enclosing group.
  var own = focusgroupTokens(node);
  if (own !== null && own.none) return null;
  var current = composedParent(node);
  var guard = 0;
  while (current !== null && guard < 512) {
    var tokens = focusgroupTokens(current);
    if (tokens !== null) {
      if (tokens.none) return null;
      return { node: current, tokens: tokens };
    }
    current = composedParent(current);
    guard++;
  }
  return null;
}

function isDescendantOf(node: El, ancestor: El): boolean {
  var current = composedParent(node);
  var guard = 0;
  while (current !== null && guard < 512) {
    if (current === ancestor) return true;
    current = composedParent(current);
    guard++;
  }
  return false;
}

// Collapses every focusgroup segment to a single tab stop: its
// `focusgroupstart` item, else the remembered item, else its first item. A
// nested focusgroup or an opt-out subtree starts a new segment.
function collapseFocusgroups(focusables: { node: El; tree: number }[], groups: GroupSpan[]): void {
  if (groups.length === 0) return;
  var removed = new Set<El>();
  for (var gi = 0; gi < groups.length; gi++) {
    var group = groups[gi]!;
    var boundaries: GroupSpan[] = [];
    for (var bi = 0; bi < groups.length; bi++) {
      var other = groups[bi]!;
      if (other.node !== group.node && isDescendantOf(other.node, group.node)) {
        boundaries.push(other);
      }
    }
    var segments = new Map<number, El[]>();
    for (var fi = 0; fi < focusables.length; fi++) {
      var candidate = focusables[fi]!;
      if (candidate.node === group.node) continue;
      var owner = nearestGroupOwner(candidate.node);
      if (owner === null || owner.node !== group.node) continue;
      var segment = 0;
      for (var bj = 0; bj < boundaries.length; bj++) {
        var boundary = boundaries[bj]!;
        if (boundary.tree < candidate.tree && !isDescendantOf(candidate.node, boundary.node)) {
          segment++;
        }
      }
      var list = segments.get(segment);
      if (list === undefined) {
        list = [];
        segments.set(segment, list);
      }
      list.push(candidate.node);
    }
    segments.forEach(function (items: El[]) {
      if (items.length === 0) return;
      var entry: El | null = null;
      var remembered = GROUP_MEMORY.get(group.node);
      if (remembered !== undefined && items.indexOf(remembered) !== -1) entry = remembered;
      if (entry === null) {
        for (var ii = 0; ii < items.length; ii++) {
          if (plainHas(items[ii]!, 'focusgroupstart')) {
            entry = items[ii]!;
            break;
          }
        }
      }
      if (entry === null) entry = items[0]!;
      for (var ri = 0; ri < items.length; ri++) {
        if (items[ri] !== entry) removed.add(items[ri]!);
      }
    });
  }
  if (removed.size > 0) {
    var kept: { node: El; tree: number }[] = [];
    for (var ki = 0; ki < focusables.length; ki++) {
      if (!removed.has(focusables[ki]!.node)) kept.push(focusables[ki]!);
    }
    focusables.length = 0;
    for (var kj = 0; kj < kept.length; kj++) focusables.push(kept[kj]!);
  }
}

export function buildOrderForRoots(roots: El[]): Order {
  var root: Scope = { entries: [], ordered: [] };
  var tree = new Map<El, number>();
  var groups: GroupSpan[] = [];
  var counter = 0;

  function visitElement(element: El, scope: Scope | null): void {
    var treeIndex = counter;
    counter++;
    tree.set(element, treeIndex);
    if (scope !== null) {
      var groupT = focusgroupTokens(element);
      if (groupT !== null) groups.push({ node: element, tokens: groupT, tree: treeIndex });
    }

    var shadow = shadowRootOf(element);
    if (shadow !== null) {
      var hostRaw = plainGet(element, 'tabindex');
      var hostTab = parseTabIndexValue(hostRaw);
      var hostOrder = hostTab !== null && hostTab > 0 ? hostTab : 0;
      var excluded = hostTab !== null && hostTab < 0;
      if (scope !== null && !excluded) {
        if (!delegatesFocusOf(element) && isSequentiallyFocusable(element)) {
          scope.entries.push({
            node: element,
            order: hostOrder,
            tree: treeIndex,
            focus: true,
          });
        }
        var hostScope: Scope = { entries: [], ordered: [] };
        scope.entries.push({
          node: element,
          order: hostOrder,
          tree: treeIndex,
          focus: false,
          scope: hostScope,
        });
        var shadowChildren = elementChildren(shadow);
        for (var si = 0; si < shadowChildren.length; si++) {
          visitElement(shadowChildren[si]!, hostScope);
        }
      } else {
        var skippedChildren = elementChildren(shadow);
        for (var xi = 0; xi < skippedChildren.length; xi++) {
          visitElement(skippedChildren[xi]!, null);
        }
      }
      return;
    }

    if (element.localName === 'slot') {
      var assigned: El[] = [];
      try {
        if (!isInShadowTree(element) || typeof element['assignedNodes'] !== 'function') {
          throw new Error('not a slot in a shadow tree');
        }
        var nodes = (element['assignedNodes'] as (options?: { flatten?: boolean }) => El[])({
          flatten: false,
        });
        if (nodes !== null && nodes !== undefined) {
          for (var ai = 0; ai < nodes.length; ai++) {
            var assignedNode = nodes[ai];
            if (
              assignedNode !== null &&
              assignedNode !== undefined &&
              assignedNode.nodeType === 1
            ) {
              assigned.push(assignedNode as unknown as El);
            }
          }
        }
      } catch (error) {
        assigned = [];
      }
      // Every slot of a shadow tree opens a scope, with its assigned nodes or
      // its fallback children as the content of that scope.
      var slotRaw = plainGet(element, 'tabindex');
      var slotTab = parseTabIndexValue(slotRaw);
      var slotOrder = slotTab !== null && slotTab > 0 ? slotTab : 0;
      var skipSlot = slotTab !== null && slotTab < 0;
      if (scope !== null && !skipSlot) {
        var slotScope: Scope = { entries: [], ordered: [] };
        scope.entries.push({
          node: element,
          order: slotOrder,
          tree: treeIndex,
          focus: false,
          scope: slotScope,
        });
        if (assigned.length > 0) {
          for (var aj = 0; aj < assigned.length; aj++) visitElement(assigned[aj]!, slotScope);
        } else {
          var fallback1 = elementChildren(element);
          for (var af = 0; af < fallback1.length; af++) visitElement(fallback1[af]!, slotScope);
        }
      } else if (assigned.length > 0) {
        for (var ak = 0; ak < assigned.length; ak++) visitElement(assigned[ak]!, null);
      } else {
        var fallback2 = elementChildren(element);
        for (var ag = 0; ag < fallback2.length; ag++) visitElement(fallback2[ag]!, null);
      }
      return;
    }

    if (scope !== null && isSequentiallyFocusable(element)) {
      var raw = plainGet(element, 'tabindex');
      var tab = parseTabIndexValue(raw);
      scope.entries.push({
        node: element,
        order: tab !== null && tab > 0 ? tab : 0,
        tree: treeIndex,
        focus: true,
      });
    }
    var children = elementChildren(element);
    for (var ci = 0; ci < children.length; ci++) visitElement(children[ci]!, scope);
  }

  for (var ri = 0; ri < roots.length; ri++) visitElement(roots[ri]!, root);
  sortScope(root);
  var focusables: { node: El; tree: number }[] = [];
  flattenScope(root, focusables);
  collapseFocusgroups(focusables, groups);
  return { focusables: keepOneRadioPerGroup(focusables), tree: tree };
}

export function buildOrder(document_: El): Order {
  return buildOrderForRoots(elementChildren(document_));
}

export function isRadioInput(element: El): boolean {
  return element.localName === 'input' && inputType(element) === 'radio';
}

function radioChecked(element: El): boolean {
  var value = element['checked'];
  if (value === true) return true;
  if (value === undefined) return plainHas(element, 'checked');
  return false;
}

interface RadioGroup {
  root: El;
  name: string;
  form: unknown;
  best: El;
  bestTree: number;
  checked: boolean;
}

// Only one radio button of a group takes part in the sequential order: the
// checked one, or the first in tree order when none is checked. A shadow root
// is its own radio button group scope.
function keepOneRadioPerGroup(list: { node: El; tree: number }[]): { node: El; tree: number }[] {
  var groups: RadioGroup[] = [];
  var hasRadio = false;
  for (var index = 0; index < list.length; index++) {
    var item = list[index]!;
    if (!isRadioInput(item.node)) continue;
    hasRadio = true;
    var name = plainGet(item.node, 'name') || '';
    var root = treeRootOf(item.node);
    var form = item.node['form'];
    if (form === undefined) form = null;
    var checked = radioChecked(item.node);
    var group: RadioGroup | null = null;
    for (var gi = 0; gi < groups.length; gi++) {
      var candidate = groups[gi]!;
      if (candidate.root === root && candidate.name === name && candidate.form === form) {
        group = candidate;
        break;
      }
    }
    if (group === null) {
      groups.push({
        root: root,
        name: name,
        form: form,
        best: item.node,
        bestTree: item.tree,
        checked: checked,
      });
    } else if (checked && (!group.checked || item.tree < group.bestTree)) {
      group.best = item.node;
      group.bestTree = item.tree;
      group.checked = true;
    } else if (!group.checked && item.tree < group.bestTree) {
      group.best = item.node;
      group.bestTree = item.tree;
    }
  }
  if (!hasRadio) return list;
  var out: { node: El; tree: number }[] = [];
  for (var second = 0; second < list.length; second++) {
    var entry = list[second]!;
    if (!isRadioInput(entry.node)) {
      out.push(entry);
      continue;
    }
    for (var g = 0; g < groups.length; g++) {
      if (groups[g]!.best === entry.node) {
        out.push(entry);
        break;
      }
    }
  }
  return out;
}

// GroupNode is kept for the order-building helpers that read a group's tokens.
export type { GroupNode };
