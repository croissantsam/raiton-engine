import { host as zipHost } from 'zip:host';
import type { AttrLike, ElementLike, RealmBridge } from './types';
import { OWNED } from './state';

export function ownedMap(element: Element): Map<unknown, AttrLike> {
  var map = OWNED.get(element);
  if (!map) {
    map = new Map<unknown, AttrLike>();
    OWNED.set(element, map);
  }
  return map;
}

// The identity of an `Attr` is its stored attribute: one namespace and one
// local name. The qualified name is not enough, because an element can hold
// "attr" in two namespaces at once, and each one is a node of its own.
export function identityKey(row: readonly unknown[]): string {
  var namespace = row[4] === null || row[4] === undefined || row[4] === '' ? '' : String(row[4]);
  return namespace + '\u0000' + String(row[1]);
}

// The global object of another realm, found through the `Document` class of
// that realm. A `null` answer keeps the current realm.
export function realmGlobalOf(object: object): object | null {
  try {
    var target = object as {
      constructor?: { constructor?: (source: string) => () => unknown } | null | undefined;
    };
    var constructors = target.constructor;
    if (constructors === null || constructors === undefined) {
      return null;
    }
    var ctor = constructors.constructor;
    if (typeof ctor !== 'function') {
      return null;
    }
    var realm = ctor('return this')();
    return realm === null || realm === undefined ? null : (realm as object);
  } catch (error) {
    return null;
  }
}

// The realm of each attribute, noted when the attribute is written. It
// sits on the element object under a shared symbol, so every realm reads
// the same map.
export var ATTR_REALM_KEY = Symbol.for('zip.attributeRealms');

export function realmMapOf(element: Element): Map<unknown, unknown> | null {
  var holder = element as unknown as Record<symbol, Map<unknown, unknown> | undefined>;
  var map = holder[ATTR_REALM_KEY];
  if (map === undefined || map === null) {
    map = new Map<unknown, unknown>();
    try {
      Object.defineProperty(element, ATTR_REALM_KEY, {
        value: map,
        writable: true,
        configurable: true,
      });
    } catch (error) {
      return null;
    }
  }
  return map;
}

export function installRealmNote(): void {
  (zipHost as unknown as { __zipNoteAttributeRealm: unknown }).__zipNoteAttributeRealm = function (
    element: Element,
    namespace: unknown,
    local: unknown,
    realm: unknown,
  ) {
    if (realm === null || realm === undefined) {
      return;
    }
    var map = realmMapOf(element);
    if (map === null) {
      return;
    }
    var uri = namespace === null || namespace === undefined ? '' : String(namespace);
    map.set(uri + '\u0000' + String(local), realm);
  };
}
