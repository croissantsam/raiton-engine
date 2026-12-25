import { host as zipHost } from 'zip:host';
import type { AttributeRow, AttributeRows, AttrLike, ElementLike, RealmBridge } from './types';
import { ATTR_BRAND, OWNED, STATE, rowsOf } from './state';
import { Attr, infoOf, stateOf, valueOf } from './attr';
import { ATTR_REALM_KEY, identityKey, ownedMap } from './realm';
import { windowState } from '../../../shared/window-state';

export function attributeFor(
  element: Element,
  row: AttributeRow,
  delegated?: boolean,
): AttrLike | null {
  // An attribute takes the realm of the node document of its element when
  // it is added, also after an adoption moved the element.
  if (delegated !== true) {
    var mapRealms = (element as unknown as Record<symbol, Map<unknown, unknown> | undefined>)[
      ATTR_REALM_KEY
    ];
    if (mapRealms !== undefined && mapRealms !== null) {
      var addedRealm = mapRealms.get(identityKey(row)) as unknown as RealmBridge | null | undefined;
      var addedAttributeFor = windowState(addedRealm)['attributeFor'] as
        | ((element: unknown, row: unknown, delegated?: boolean) => AttrLike | null)
        | undefined;
      if (
        addedRealm !== null &&
        addedRealm !== undefined &&
        typeof addedAttributeFor === 'function'
      ) {
        return addedAttributeFor(element, row, true);
      }
    }
    var ownerDocument = element.ownerDocument;
    if (
      ownerDocument !== null &&
      ownerDocument !== undefined &&
      typeof zipHost.__zipRealmGlobalOfDocument === 'function'
    ) {
      var ownerRealm = zipHost.__zipRealmGlobalOfDocument(ownerDocument) as unknown as
        | RealmBridge
        | null
        | undefined;
      var ownerAttributeFor = windowState(ownerRealm)['attributeFor'] as
        | ((element: unknown, row: unknown, delegated?: boolean) => AttrLike | null)
        | undefined;
      if (
        ownerRealm !== null &&
        ownerRealm !== undefined &&
        typeof ownerAttributeFor === 'function'
      ) {
        return ownerAttributeFor(element, row, true);
      }
    }
  }
  var map = ownedMap(element);
  var key = identityKey(row);
  var existing = map.get(key);
  if (existing) {
    return existing;
  }
  var attr = Object.create(Attr.prototype) as AttrLike;
  // The namespace and the local name stay with the wrapper, so two
  // attributes of one qualified name keep their own parts.
  STATE.set(attr, {
    element: element,
    name: row[0],
    value: '',
    localName: row[1],
    prefix: row[2],
    namespaceURI: row[4],
  });
  ATTR_BRAND.add(attr);
  attr.__zipOwner = element.ownerDocument;
  map.set(key, attr);
  return attr;
}

// The attribute that a removal takes away leaves the cache before the store
// write, so it can read its value one last time. The node itself survives: an
// `Attr` the page still holds keeps its value and loses its owner, so
// `ownerElement` reads null afterwards.
export function surrender(element: Element, qualified: string): void {
  var map = OWNED.get(element);
  if (!map) {
    return;
  }
  var wanted = qualified.toLowerCase();
  var found: { attr: AttrLike; key: unknown } | null = null;
  map.forEach(function (attr: AttrLike, key: unknown) {
    if (found !== null) {
      return;
    }
    var state = STATE.get(attr);
    if (state !== undefined && String(state.name).toLowerCase() === wanted) {
      found = { attr: attr, key: key };
    }
  });
  var hit = found as { attr: AttrLike; key: unknown } | null;
  if (hit === null) {
    return;
  }
  var state = STATE.get(hit.attr);
  if (state === undefined) {
    return;
  }
  state.value = valueOf(hit.attr);
  state.element = null;
  map.delete(hit.key);
}

export function findAttribute(
  element: Element,
  rows: AttributeRows,
  qualified: string,
  exact: boolean,
): AttrLike | null {
  var wanted = exact ? qualified : qualified.toLowerCase();
  for (var index = 0; index < rows.length; index++) {
    var row = rows[index]!;
    var name = exact ? row[0] : row[0].toLowerCase();
    if (name === wanted) {
      return attributeFor(element, row);
    }
  }
  return null;
}

// `setAttributeNode` replaces the attribute with the same qualified name, and
// the new attribute keeps its own namespace, prefix and value. A plain
// attribute whose name holds a colon therefore replaces a namespaced one, and
// does not join its namespace.
export function adopt(element: Element, attr: unknown): AttrLike | null {
  if (!ATTR_BRAND.has(attr as object)) {
    throw new TypeError('Illegal invocation');
  }
  var state = stateOf(attr as object);
  if (state.element !== null && state.element !== element) {
    throw new DOMException(
      'The attribute is already in use by another element.',
      'InUseAttributeError',
    );
  }
  var info = infoOf(attr as object);
  var namespace =
    info.namespaceURI === null || info.namespaceURI === undefined ? '' : info.namespaceURI;
  // The attribute it replaces is the one of the same namespace and local
  // name, compared exactly: `FOOBAR` and `foobar` are two attributes.
  var previous = zipHost.__zipAttributeNodeNS(
    element,
    namespace,
    info.localName,
  ) as unknown as AttrLike | null;
  if (previous === attr) {
    return attr as AttrLike;
  }
  var previousValue = previous === null ? null : valueOf(previous);
  zipHost.__zipAttributeSetNode(
    element,
    info.localName,
    info.prefix,
    namespace,
    valueOf(attr as object),
  );
  state.element = element;
  state.value = '';
  // The attribute belongs to the document of its new element.
  (attr as AttrLike).__zipOwner = element.ownerDocument;
  ownedMap(element).set(
    identityKey([info.name, info.localName, info.prefix, '', namespace]),
    attr as AttrLike,
  );
  if (previous !== null) {
    var previousState = stateOf(previous);
    previousState.element = null;
    previousState.value = previousValue as string;
  }
  return previous;
}

// `setAttributeNodeNS` finds the old attribute by namespace and local name,
// and leaves the new one in its place, so the order of the list does not
// change and a later lookup by qualified name finds what it found before.
export function adoptNS(element: Element, attr: unknown): AttrLike | null {
  if (!ATTR_BRAND.has(attr as object)) {
    throw new TypeError('Illegal invocation');
  }
  var state = stateOf(attr as object);
  if (state.element !== null && state.element !== element) {
    throw new DOMException(
      'The attribute is already in use by another element.',
      'InUseAttributeError',
    );
  }
  var info = infoOf(attr as object);
  var namespace =
    info.namespaceURI === null || info.namespaceURI === undefined ? '' : info.namespaceURI;
  var previous = zipHost.__zipAttributeNodeNS(
    element,
    namespace,
    info.localName,
  ) as unknown as AttrLike | null;
  if (previous === attr) {
    return attr as AttrLike;
  }
  var value = valueOf(attr as object);
  var previousValue = previous === null ? null : valueOf(previous);
  zipHost.__zipAttributeSetNS(element, namespace, info.prefix, info.localName, value);
  state.element = element;
  state.value = '';
  // The attribute belongs to the document of its new element.
  (attr as AttrLike).__zipOwner = element.ownerDocument;
  ownedMap(element).set(
    identityKey([info.name, info.localName, info.prefix, '', namespace]),
    attr as AttrLike,
  );
  if (previous !== null) {
    // The replaced attribute keeps its value and loses its element, so it can
    // join another element later.
    var previousState = stateOf(previous);
    previousState.element = null;
    previousState.value = previousValue as string;
  }
  return previous;
}

export function detach(element: Element, attr: unknown): AttrLike {
  if (!ATTR_BRAND.has(attr as object)) {
    throw new TypeError('Illegal invocation');
  }
  var state = stateOf(attr as object);
  if (state.element !== element) {
    throw new DOMException('The attribute is not an attribute of this element.', 'NotFoundError');
  }
  var value = valueOf(attr as object);
  zipHost.__zipAttributeRemove(element, state.name);
  ownedMap(element).delete(
    identityKey([
      state.name,
      infoOf(attr as object).localName,
      infoOf(attr as object).prefix,
      '',
      infoOf(attr as object).namespaceURI || '',
    ]),
  );
  state.element = null;
  state.value = value;
  return attr as AttrLike;
}
