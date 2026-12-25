// ARIA IDL reflection: the element-reference list attributes of ARIAMixin
// (`ariaControlsElements` and the rest, plus `ariaActionsElements`) and
// `ariaNotify`. The string attributes reflect through the interface table;
// the reference lists keep their IDL-set elements in a slot and fall back to
// the IDREF content attribute.

import type { El, ElList } from './types';

interface Slot {
  elements: El[];
  frozen: El[] | null;
}

var SLOTS = new WeakMap<object, Slot>();
var CONTENT_ATTRS: Record<string, string> = {
  ariaActionsElements: 'aria-actions',
  ariaControlsElements: 'aria-controls',
  ariaDescribedByElements: 'aria-describedby',
  ariaDetailsElements: 'aria-details',
  ariaErrorMessageElements: 'aria-errormessage',
  ariaFlowToElements: 'aria-flowto',
  ariaLabelledByElements: 'aria-labelledby',
  ariaOwnsElements: 'aria-owns',
};

function reflectorHost(reflector: object): El | null {
  var host = (reflector as { __zipInternalsHost?: unknown }).__zipInternalsHost;
  if (host !== null && host !== undefined && typeof host === 'object') return host as El;
  if ((reflector as El).nodeType === 1) return reflector as El;
  return null;
}

function treeRoot(node: El): El | null {
  var current: El | null | undefined = node;
  var steps = 0;
  while (current && current.parentNode && steps < 4096) {
    current = current.parentNode as El;
    steps += 1;
  }
  return current || null;
}

function isConnected(node: El): boolean {
  var root = treeRoot(node);
  if (root === null) return false;
  if (root.nodeType === 9) return true;
  if (root.nodeType === 11 && root.host) return isConnected(root.host);
  return false;
}

function keepsTarget(host: El, target: El): boolean {
  if (target === null || target === undefined || target.nodeType !== 1) return false;
  if (!isConnected(target)) return false;
  return treeRoot(target) === treeRoot(host);
}

function resolveIds(host: El, attr: string): El[] {
  var raw = host.getAttribute ? host.getAttribute(attr) : null;
  if (raw === null || raw === undefined || String(raw).trim() === '') return [];
  var doc =
    host.getRootNode && typeof host.getRootNode === 'function'
      ? (host.getRootNode() as { getElementById?: (id: string) => El | null })
      : null;
  var owner = host.ownerDocument;
  var ids = String(raw).split(/[\t\n\f\r ]+/);
  var found: El[] = [];
  for (var i = 0; i < ids.length; i += 1) {
    if (!ids[i]) continue;
    var target: El | null = null;
    if (doc && typeof doc.getElementById === 'function')
      target = doc.getElementById(ids[i] as string);
    if (
      (target === null || target === undefined) &&
      owner &&
      typeof owner.getElementById === 'function'
    ) {
      target = owner.getElementById(ids[i] as string);
    }
    if (target === null || target === undefined) continue;
    if (found.indexOf(target) === -1) found.push(target);
  }
  return found;
}

function makeFrozen(list: El[]): El[] {
  var copy = list.slice();
  try {
    Object.freeze(copy);
  } catch (error) {}
  return copy;
}

// The elements set through an IDL reference-list attribute, or null when the
// attribute was never set through script.
export function ariaSlotElements(reflector: object): El[] | null {
  var slot = SLOTS.get(reflector);
  return slot === undefined ? null : slot.elements;
}

function listGetter(reflector: object, idlName: string): El[] | null {
  var host = reflectorHost(reflector);
  if (host === null) return null;
  var attr = CONTENT_ATTRS[idlName]!;
  var slot = SLOTS.get(reflector);
  var source: El[] | null;
  if (slot !== undefined) {
    var filtered: El[] = [];
    for (var i = 0; i < slot.elements.length; i += 1) {
      var item = slot.elements[i] as El;
      if (keepsTarget(host, item) && filtered.indexOf(item) === -1) filtered.push(item);
    }
    source = filtered;
  } else {
    var raw = host.getAttribute ? host.getAttribute(attr) : null;
    if (raw === null || raw === undefined) return null;
    var resolved: El[] = [];
    var candidates = resolveIds(host, attr);
    for (var j = 0; j < candidates.length; j += 1) {
      var target = candidates[j] as El;
      if (keepsTarget(host, target) && resolved.indexOf(target) === -1) resolved.push(target);
    }
    source = resolved;
  }
  if (
    slot !== undefined &&
    slot.frozen !== null &&
    slot.frozen.length === source.length &&
    slot.frozen.every(function (item, index) {
      return item === source![index];
    })
  ) {
    return slot.frozen;
  }
  var frozen = makeFrozen(source);
  if (slot !== undefined) {
    slot.frozen = frozen;
  } else {
    SLOTS.set(reflector, { elements: source, frozen: frozen });
  }
  return frozen;
}

function listSetter(reflector: object, idlName: string, value: unknown): void {
  var host = reflectorHost(reflector);
  if (host === null) return;
  var attr = CONTENT_ATTRS[idlName]!;
  if (value === null || value === undefined) {
    SLOTS.delete(reflector);
    if (host.removeAttribute) host.removeAttribute(attr);
    return;
  }
  var items: El[] = [];
  var list = value as ElList;
  try {
    var length = Number(list.length) || 0;
    for (var i = 0; i < length; i += 1) {
      var item = list[i] as El;
      if (item !== null && item !== undefined && item.nodeType === 1) items.push(item);
    }
  } catch (error) {}
  SLOTS.set(reflector, { elements: items, frozen: null });
  // The content attribute is a presence flag: an invalid or empty IDREF list
  // keeps the explicitly set elements reachable through the IDL attribute.
  if (host.setAttribute) host.setAttribute(attr, '');
}

function nameAccessor(descriptor: PropertyDescriptor, idlName: string): void {
  try {
    if (typeof descriptor.get === 'function') {
      Object.defineProperty(descriptor.get, 'name', {
        value: 'get ' + idlName,
        configurable: true,
      });
    }
    if (typeof descriptor.set === 'function') {
      Object.defineProperty(descriptor.set, 'name', {
        value: 'set ' + idlName,
        configurable: true,
      });
    }
  } catch (error) {}
}

function defineElementList(prototype: object, idlName: string): void {
  var descriptor: PropertyDescriptor = {
    configurable: true,
    enumerable: true,
    get: function (this: object) {
      if (this === null || typeof this !== 'object') throw new TypeError('Illegal invocation');
      return listGetter(this, idlName);
    },
    set: function (this: object, value: unknown) {
      if (this === null || typeof this !== 'object') throw new TypeError('Illegal invocation');
      listSetter(this, idlName, value);
    },
  };
  nameAccessor(descriptor, idlName);
  Object.defineProperty(prototype, idlName, descriptor);
}

function activeDescendantGetter(reflector: object): El | null {
  var host = reflectorHost(reflector);
  if (host === null) return null;
  var raw = host.getAttribute ? host.getAttribute('aria-activedescendant') : null;
  if (raw === null || raw === undefined || String(raw).trim() === '') return null;
  var resolved = resolveIds(host, 'aria-activedescendant');
  return resolved.length > 0 ? (resolved[0] as El) : null;
}

function activeDescendantSetter(reflector: object, value: unknown): void {
  var host = reflectorHost(reflector);
  if (host === null) return;
  if (value === null || value === undefined) {
    if (host.removeAttribute) host.removeAttribute('aria-activedescendant');
    return;
  }
  var id = (value as El).getAttribute ? (value as El).getAttribute('id') : null;
  if (id !== null && id !== undefined && id !== '' && host.setAttribute) {
    host.setAttribute('aria-activedescendant', String(id));
  }
}

function defineActiveDescendant(prototype: object): void {
  var descriptor: PropertyDescriptor = {
    configurable: true,
    enumerable: true,
    get: function (this: object) {
      if (this === null || typeof this !== 'object') throw new TypeError('Illegal invocation');
      return activeDescendantGetter(this);
    },
    set: function (this: object, value: unknown) {
      if (this === null || typeof this !== 'object') throw new TypeError('Illegal invocation');
      activeDescendantSetter(this, value);
    },
  };
  nameAccessor(descriptor, 'ariaActiveDescendantElement');
  Object.defineProperty(prototype, 'ariaActiveDescendantElement', descriptor);
}

function ariaNotify(announcement: unknown): void {
  if (arguments.length < 1) {
    throw new TypeError("Failed to execute 'ariaNotify': 1 argument required, but only 0 present.");
  }
  void announcement;
}

function defineAriaNotify(prototype: object): void {
  if (Object.prototype.hasOwnProperty.call(prototype, 'ariaNotify')) return;
  Object.defineProperty(prototype, 'ariaNotify', {
    configurable: true,
    enumerable: true,
    writable: true,
    value: ariaNotify,
  });
}

export function installAriaIdl(): void {
  var scope = globalThis as unknown as {
    Element?: { prototype: object };
    Document?: { prototype: object };
    ElementInternals?: { prototype: object };
  };
  var elementProto = scope.Element ? scope.Element.prototype : null;
  if (elementProto !== null && elementProto !== undefined) {
    for (var listName in CONTENT_ATTRS) defineElementList(elementProto, listName);
    defineActiveDescendant(elementProto);
    defineAriaNotify(elementProto);
  }
  var documentProto = scope.Document ? scope.Document.prototype : null;
  if (documentProto !== null && documentProto !== undefined) defineAriaNotify(documentProto);
  var internalsProto = scope.ElementInternals ? scope.ElementInternals.prototype : null;
  if (internalsProto !== null && internalsProto !== undefined) {
    defineElementList(internalsProto, 'ariaActionsElements');
  }
}
