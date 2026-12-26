// Slot assignment recomputation and the slotchange microtask.
import { host as zipHost } from 'zip:host';
import type { ShadowElement } from './state';
import {
  ROOT_LIST,
  rootRecord,
  ASSIGNED,
  NODE_SLOT,
  OBSERVED,
  CHANGED,
  FALLBACK,
  MANUAL,
  KNOWN_SLOTS,
} from './state';

// The slot names of HTML are the null-namespace attributes only.
export interface SlotElement extends ShadowElement {
  querySelectorAll(selector: string): ArrayLike<SlotElement>;
  childNodes: ArrayLike<SlotElement>;
  dispatchEvent(event: unknown): unknown;
}

export function plainAttribute(element: SlotElement, name: string): unknown {
  if (zipHost.__zipGetAttributeNS !== undefined) {
    return zipHost.__zipGetAttributeNS(element, '', name);
  }
  return element.getAttribute(name);
}

// Finds the first slot with `name` in tree order below `root`.
function firstNamedSlot(root: SlotElement, name: string): SlotElement | null {
  var slots = root.querySelectorAll('slot');
  for (var index = 0; index < slots.length; index++) {
    var value = plainAttribute(slots[index]!, 'name');
    if ((value === null ? '' : String(value)) === name) {
      return slots[index]!;
    }
  }
  return null;
}

// Runs the assign slottables algorithm for every shadow root of the realm.
// A slot whose assigned node list changed is noted for one `slotchange`.
function sameList(first: readonly unknown[], second: readonly unknown[]): boolean {
  if (first.length !== second.length) {
    return false;
  }
  for (var index = 0; index < first.length; index++) {
    if (first[index] !== second[index]) {
      return false;
    }
  }
  return true;
}

var SLOT_DIRTY = true;

export function markSlotsDirty(): void {
  SLOT_DIRTY = true;
}

export function ensureRecomputed(): void {
  if (SLOT_DIRTY) recompute();
}

export function recompute(): void {
  SLOT_DIRTY = false;
  var present = new Set<SlotElement>();
  ROOT_LIST.forEach(function (root: SlotElement) {
    var record = rootRecord(root);
    if (record === undefined) {
      ROOT_LIST.delete(root);
      return;
    }
    var slots = root.querySelectorAll('slot');
    var assigned = new Map<SlotElement, SlotElement[]>();
    var byName = new Map<string, SlotElement>();
    for (var index = 0; index < slots.length; index++) {
      var slot = slots[index]!;
      present.add(slot);
      KNOWN_SLOTS.add(slot);
      var manualNodes = record.slotAssignment === 'manual' ? MANUAL.get(slot) || [] : [];
      assigned.set(slot, manualNodes.slice());
      var nameValue = plainAttribute(slot, 'name');
      var slotName = nameValue === null ? '' : String(nameValue);
      if (byName.has(slotName) === false) {
        byName.set(slotName, slot);
      }
    }
    var children: ArrayLike<ShadowElement> =
      record.slotAssignment === 'manual' ? [] : record.host!.childNodes;
    for (var childIndex = 0; childIndex < children.length; childIndex++) {
      var child = children[childIndex]!;
      var wanted = null;
      if (child.nodeType === 1) {
        var value = plainAttribute(child, 'slot');
        wanted = value === null ? '' : String(value);
      } else if (child.nodeType === 3) {
        wanted = '';
      }
      if (wanted === null) {
        continue;
      }
      var target = byName.get(wanted);
      if (target !== undefined) {
        assigned.get(target)!.push(child);
      }
    }
    for (var slotIndex = 0; slotIndex < slots.length; slotIndex++) {
      var current = slots[slotIndex]!;
      var next = assigned.get(current) || [];
      var old = ASSIGNED.get(current);
      if (old === undefined) {
        old = [];
      }
      // A fallback change is not a slotchange: only the assigned nodes
      // count. A manual slot keeps its raw list for the change check, so a
      // node that belongs to another host still signals the change. A node
      // that moves into or out of the host changes the observed list.
      var visibleNext: ShadowElement[] = [];
      for (var nextIndex = 0; nextIndex < next.length; nextIndex++) {
        var assignedNode = next[nextIndex]!;
        var validSlottable =
          record.slotAssignment === 'manual' ? assignedNode.parentNode === record.host : true;
        if (validSlottable) {
          visibleNext.push(assignedNode);
        }
      }
      var previousVisible = OBSERVED.get(current);
      if (previousVisible === undefined) {
        previousVisible = [];
      }
      // A fallback child change signals the slot when it has no assigned
      // nodes. The first pass only records the fallback, so creating a slot
      // with fallback markup does not fire an event.
      var fallbackNow: ShadowElement[] = [];
      var currentChildren = current.childNodes;
      for (var childIndex = 0; childIndex < currentChildren.length; childIndex++) {
        fallbackNow.push(currentChildren[childIndex]!);
      }
      var previousFallback = FALLBACK.get(current);
      var fallbackChanged =
        previousFallback !== undefined &&
        sameList(previousFallback, fallbackNow) === false &&
        visibleNext.length === 0;
      FALLBACK.set(current, fallbackNow);
      var changed =
        sameList(old, next) === false ||
        sameList(previousVisible, visibleNext) === false ||
        fallbackChanged;
      OBSERVED.set(current, visibleNext);
      for (var oldIndex = 0; oldIndex < old.length; oldIndex++) {
        if (NODE_SLOT.get(old[oldIndex]!) === current) {
          NODE_SLOT.delete(old[oldIndex]!);
        }
      }
      ASSIGNED.set(current, next);
      for (var visibleIndex = 0; visibleIndex < visibleNext.length; visibleIndex++) {
        NODE_SLOT.set(visibleNext[visibleIndex]!, current);
      }
      if (changed) {
        CHANGED.add(current);
      }
    }
  });
  Array.from(KNOWN_SLOTS as Set<SlotElement>).forEach(function (slot: SlotElement) {
    if (present.has(slot)) {
      return;
    }
    KNOWN_SLOTS.delete(slot);
    var old = ASSIGNED.get(slot);
    if (old === undefined) {
      return;
    }
    for (var index = 0; index < old.length; index++) {
      if (NODE_SLOT.get(old[index]!) === slot) {
        NODE_SLOT.delete(old[index]!);
      }
    }
    if (old.length > 0) {
      CHANGED.add(slot);
    }
    ASSIGNED.set(slot, []);
  });
}

var SCHEDULED = false;

// Takes the slots that need a `slotchange` in this microtask, in tree order.
// The mutation observer microtask calls this before it runs the observers,
// so a change made by an observer waits for the next microtask.
function takeSlotChanges(): SlotElement[] {
  SCHEDULED = false;
  recompute();
  var changed = Array.from(CHANGED) as SlotElement[];
  CHANGED.clear();
  return changed;
}

function deliverSlotChanges(changed: ArrayLike<SlotElement> | null | undefined): void {
  if (changed === null || changed === undefined) {
    return;
  }
  for (var index = 0; index < changed.length; index++) {
    var slot = changed[index]!;
    slot.dispatchEvent(new Event('slotchange', { bubbles: true }));
  }
}

// Schedules one assignment pass and its `slotchange` events in the shared
// mutation observer microtask, so the observers run before the events.
export function scheduleSlotChange(): void {
  if (SCHEDULED || ROOT_LIST.size === 0) {
    return;
  }
  SCHEDULED = true;
  if (typeof zipHost.__zipQueueMutationMicrotask === 'function') {
    zipHost.__zipQueueMutationMicrotask();
    return;
  }
  void Promise.resolve().then(function () {
    deliverSlotChanges(takeSlotChanges());
  });
}

export function installSlots(): void {
  (zipHost as unknown as { __zipTakeSlotChanges: unknown }).__zipTakeSlotChanges = takeSlotChanges;
  (zipHost as unknown as { __zipFireSlotChanges: unknown }).__zipFireSlotChanges =
    deliverSlotChanges;
  // A tree write calls this hook: a slot assignment may change. The pass runs
  // at once so that a later write sees the assigned nodes of the earlier one,
  // and the events themselves wait for the mutation observer microtask.
  (zipHost as unknown as { __zipSlotMutation: unknown }).__zipSlotMutation = function () {
    recompute();
    scheduleSlotChange();
  };
}

export { firstNamedSlot };
