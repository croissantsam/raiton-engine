import { host as zipHost } from 'zip:host';
import type { AttributeRows, AttrLike, ElementLike } from './types';
import { ELEMENTS, XHTML_NS, attributeName, requireElement, toUnsignedLong } from './state';
import { accessor, method } from './dom';
import { adopt, adoptNS, attributeFor, findAttribute } from './attributes';
import { infoOf, stateOf, valueOf } from './attr';
import { identityKey, ownedMap } from './realm';

// ----- NamedNodeMap -----

export function NamedNodeMap() {
  throw new TypeError('Illegal constructor');
}
Object.defineProperty(NamedNodeMap.prototype, 'constructor', {
  value: NamedNodeMap,
  writable: true,
  configurable: true,
});
Object.defineProperty(NamedNodeMap.prototype, Symbol.toStringTag, {
  value: 'NamedNodeMap',
  configurable: true,
});

export function mapElement(map: object): Element {
  var element = ELEMENTS.get(map);
  if (!element) {
    throw new TypeError('Illegal invocation');
  }
  return element;
}

export function mapRows(map: object): AttributeRows {
  return requireElement(mapElement(map));
}

method(NamedNodeMap.prototype, 'item', function (this: ElementLike, index: unknown) {
  var rows = mapRows(this);
  var position = toUnsignedLong(index);
  if (position >= rows.length) {
    return null;
  }
  return attributeFor(mapElement(this), rows[position]!);
});

method(NamedNodeMap.prototype, 'getNamedItem', function (this: ElementLike, name: unknown) {
  var element = mapElement(this);
  return findAttribute(
    element,
    requireElement(element),
    attributeName(element, String(name)),
    true,
  );
});

method(
  NamedNodeMap.prototype,
  'getNamedItemNS',
  function (this: ElementLike, namespace: unknown, localName: unknown) {
    var element = mapElement(this);
    if (namespace === null || namespace === '') {
      return findAttribute(element, requireElement(element), String(localName), true);
    }
    return null;
  },
);

method(NamedNodeMap.prototype, 'setNamedItem', function (this: ElementLike, attr: unknown) {
  return adopt(mapElement(this), attr);
});

method(NamedNodeMap.prototype, 'setNamedItemNS', function (this: ElementLike, attr: unknown) {
  return adoptNS(mapElement(this), attr);
});

function removeNamed(map: object, namespace: unknown, localName: unknown, namespaced: boolean) {
  var element = mapElement(map);
  var rows = requireElement(element);
  var attribute = namespaced
    ? (
        NamedNodeMap.prototype as {
          getNamedItemNS: (this: object, namespace: unknown, localName: unknown) => AttrLike | null;
        }
      ).getNamedItemNS.call(map, namespace, localName)
    : findAttribute(element, rows, attributeName(element, String(localName)), true);
  if (attribute === null) {
    throw new DOMException('No attribute with that name is present.', 'NotFoundError');
  }
  var state = stateOf(attribute);
  var value = valueOf(attribute);
  zipHost.__zipAttributeRemove(element, state.name);
  state.element = null;
  state.value = value;
  ownedMap(element).delete(
    identityKey([
      state.name,
      infoOf(attribute).localName,
      infoOf(attribute).prefix,
      '',
      infoOf(attribute).namespaceURI || '',
    ]),
  );
  return attribute;
}

method(NamedNodeMap.prototype, 'removeNamedItem', function (this: ElementLike, name: unknown) {
  return removeNamed(this, null, name, false);
});

method(
  NamedNodeMap.prototype,
  'removeNamedItemNS',
  function (this: ElementLike, namespace: unknown, localName: unknown) {
    return removeNamed(this, namespace, localName, true);
  },
);

method(
  NamedNodeMap.prototype,
  'forEach',
  function (this: ElementLike, callback: unknown, thisArg: unknown) {
    if (typeof callback !== 'function') {
      throw new TypeError('The callback is not a function.');
    }
    var rows = mapRows(this);
    var element = mapElement(this);
    for (var index = 0; index < rows.length; index++) {
      callback.call(thisArg, attributeFor(element, rows[index]!), index, this);
    }
  },
);

method(NamedNodeMap.prototype, Symbol.iterator, function (this: ElementLike) {
  var items: AttrLike[] = [];
  var rows = mapRows(this);
  var element = mapElement(this);
  for (var index = 0; index < rows.length; index++) {
    items.push(attributeFor(element, rows[index]!)!);
  }
  return items[Symbol.iterator]();
});

accessor(NamedNodeMap.prototype, 'length', function (this: ElementLike) {
  return mapRows(this).length;
});
