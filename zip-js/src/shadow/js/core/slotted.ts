// The slot, assignedSlot and assignedNodes surface of the shadow tree.
import { host as zipHost } from 'zip:host';
import type { ShadowElement } from './state';
import { CLOSED, ASSIGNED, NODE_SLOT, MANUAL, MANUAL_SLOTS, rootRecord } from './state';
import { ensureRecomputed, plainAttribute, recompute, scheduleSlotChange } from './slots';
import type { SlotElement } from './slots';

// The root of a node: the topmost ancestor, which is a shadow root when the
// node is in a shadow tree and a document otherwise.
function treeRootOf(node: ShadowElement): ShadowElement {
  var current = node;
  for (;;) {
    if (rootRecord(current) !== undefined) {
      return current;
    }
    var parent = current.parentNode;
    if (parent === null || parent === undefined) {
      return current;
    }
    current = parent;
  }
}

// The slot a node is assigned to, hidden when the slot sits in a closed
// shadow tree that is not the node's own root.
function visibleAssignedSlot(node: SlotElement): SlotElement | null {
  ensureRecomputed();
  var slot = NODE_SLOT.get(node);
  if (slot === undefined) {
    return null;
  }
  var slotRoot = treeRootOf(slot);
  var slotRecord = rootRecord(slotRoot);
  if (slotRecord !== undefined && slotRecord.mode === CLOSED && treeRootOf(node) !== slotRoot) {
    return null;
  }
  return slot;
}

// The assigned nodes of a slot that a page can observe. A manual slot shows
// only the assigned nodes that are light children of its host; a node of
// another host stays in the raw list for slotchange only.
function observableAssignedNodes(slot: SlotElement): ShadowElement[] {
  var root = treeRootOf(slot);
  var record = rootRecord(root);
  if (record === undefined) {
    return [];
  }
  var list = ASSIGNED.get(slot) || [];
  if (record.slotAssignment === 'manual') {
    var host = record.host;
    var visible: ShadowElement[] = [];
    for (var index = 0; index < list.length; index++) {
      if (list[index]!.parentNode === host) {
        visible.push(list[index]!);
      }
    }
    return visible;
  }
  return list.slice();
}

function slotAssignedNodes(
  slot: SlotElement,
  options: { flatten?: boolean } | null | undefined,
): ShadowElement[] {
  ensureRecomputed();
  var flatten = options !== null && options !== undefined && options.flatten === true;
  // A slot outside every shadow tree has no slottables and no fallback: the
  // fallback content only exists for a slot inside a shadow root.
  if (rootRecord(treeRootOf(slot)) === undefined) {
    return [];
  }
  var list = observableAssignedNodes(slot);
  if (flatten === false) {
    return list;
  }
  // Flattening follows the slottables of the slot: its assigned nodes, or
  // its fallback children when none are assigned. A slottable that is a slot
  // in a shadow tree is replaced by its own flattened slottables; a slot in
  // a document tree stays as itself.
  var source: ArrayLike<ShadowElement> = list.length > 0 ? list : slot.childNodes;
  var result: ShadowElement[] = [];
  for (var index = 0; index < source.length; index++) {
    var child = source[index]!;
    if (
      child.nodeType === 1 &&
      child.localName === 'slot' &&
      rootRecord(treeRootOf(child)) !== undefined
    ) {
      var nested: ShadowElement[] = slotAssignedNodes(child as SlotElement, options);
      for (var nestedIndex = 0; nestedIndex < nested.length; nestedIndex++) {
        result.push(nested[nestedIndex]!);
      }
    } else {
      result.push(child);
    }
  }
  return result;
}

export function installSlotted(): void {
  var elementProto = Element.prototype;
  Object.defineProperty(elementProto, 'slot', {
    get: function (this: SlotElement) {
      var value = plainAttribute(this, 'slot');
      return value === null ? '' : String(value);
    },
    set: function (this: SlotElement, value: unknown) {
      if (typeof zipHost.__zipAttributeSet === 'function') {
        zipHost.__zipAttributeSet(this, 'slot', String(value));
      }
    },
    enumerable: true,
    configurable: true,
  });
  Object.defineProperty(elementProto, 'assignedSlot', {
    get: function (this: SlotElement) {
      return visibleAssignedSlot(this);
    },
    configurable: true,
  });
  // The event path reads the assigned slot through this hook, which sees a
  // slot in a closed shadow tree too.
  (zipHost as unknown as { __zipAssignedSlotInternal: unknown }).__zipAssignedSlotInternal =
    function (node: SlotElement) {
      ensureRecomputed();
      var slot = NODE_SLOT.get(node);
      return slot === undefined ? null : slot;
    };
  var textPrototypes = zipHost.__zipPrototypes as unknown as { text?: object } | undefined;
  if (textPrototypes && textPrototypes.text) {
    Object.defineProperty(textPrototypes.text, 'assignedSlot', {
      get: function (this: SlotElement) {
        return visibleAssignedSlot(this);
      },
      configurable: true,
    });
  }

  (Element.prototype as unknown as { assignedNodes?: unknown }).assignedNodes = function (
    this: SlotElement,
    options: { flatten?: boolean } | null | undefined,
  ): ShadowElement[] {
    if (this === null || typeof this !== 'object' || this.localName !== 'slot') {
      throw new TypeError('Illegal invocation');
    }
    return slotAssignedNodes(this, options);
  };
  (Element.prototype as unknown as { assignedElements?: unknown }).assignedElements = function (
    this: SlotElement,
    options: { flatten?: boolean } | null | undefined,
  ): ShadowElement[] {
    if (this === null || typeof this !== 'object' || this.localName !== 'slot') {
      throw new TypeError('Illegal invocation');
    }
    return slotAssignedNodes(this, options).filter(function (node: ShadowElement) {
      return node.nodeType === 1;
    });
  };
  (Element.prototype as unknown as { assign?: unknown }).assign = function (this: SlotElement) {
    if (this === null || typeof this !== 'object' || this.localName !== 'slot') {
      throw new TypeError('Illegal invocation');
    }
    var slot = this;
    var nodes: ShadowElement[] = [];
    for (var index = 0; index < arguments.length; index++) {
      var node = arguments[index] as ShadowElement | null | undefined;
      if (
        node === null ||
        node === undefined ||
        typeof node !== 'object' ||
        (node.nodeType !== 1 && node.nodeType !== 3)
      ) {
        throw new TypeError('The assigned node must be an Element or a Text');
      }
      if (nodes.indexOf(node) === -1) {
        nodes.push(node);
      }
    }
    // A slottable belongs to one slot at a time: take each node away from the
    // slot it was assigned to before, in any shadow root or detached slot.
    MANUAL_SLOTS.forEach(function (other: SlotElement) {
      if (other === slot) {
        return;
      }
      var list = MANUAL.get(other);
      if (list === undefined) {
        return;
      }
      var kept: ShadowElement[] = [];
      for (var item = 0; item < list.length; item++) {
        if (nodes.indexOf(list[item]!) === -1) {
          kept.push(list[item]!);
        }
      }
      if (kept.length !== list.length) {
        MANUAL.set(other, kept);
      }
    });
    MANUAL.set(slot, nodes);
    MANUAL_SLOTS.add(slot);
    recompute();
    scheduleSlotChange();
  };
}
