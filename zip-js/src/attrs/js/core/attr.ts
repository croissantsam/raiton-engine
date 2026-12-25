import { host as zipHost } from 'zip:host';
import type {
  AttributeRow,
  AttributeRows,
  AttrInfo,
  AttrLike,
  AttrState,
  ElementLike,
  NameParts,
} from './types';
import { ATTR_BRAND, STATE, XMLNS_NS, rowsOf } from './state';
import { accessor, method } from './dom';

// ----- Attr -----

export function Attr() {
  throw new TypeError('Illegal constructor');
}
// An attribute is a node: the suite checks `instanceof Node`, `cloneNode` and
// `parentNode`. It has no place in the tree, so every accessor that reads one
// says so here instead of reaching the store.
Attr.prototype = Object.create(Node.prototype);
Object.defineProperty(Attr.prototype, 'constructor', {
  value: Attr,
  writable: true,
  configurable: true,
});
Object.defineProperty(Attr.prototype, Symbol.toStringTag, {
  value: 'Attr',
  configurable: true,
});

export function stateOf(attr: object): AttrState {
  var state = STATE.get(attr);
  if (!state) {
    throw new TypeError('Illegal invocation');
  }
  return state;
}

// The stored row of an attribute, found by its namespace and local name. A
// lookup by qualified name alone answers the first of two attributes that
// share a name in different namespaces, which is not the one the page holds.
export function rowOf(state: AttrState, rows: AttributeRows): AttributeRow | null {
  var local = state.localName;
  if (local === undefined) {
    return null;
  }
  var namespace =
    state.namespaceURI === null || state.namespaceURI === undefined
      ? ''
      : String(state.namespaceURI);
  for (var index = 0; index < rows.length; index++) {
    var row = rows[index]!;
    var rowNamespace = row[4] === null || row[4] === undefined ? '' : String(row[4]);
    if (row[1] === local && rowNamespace === namespace) {
      return row;
    }
  }
  return null;
}

export function valueOf(attr: object): string {
  var state = stateOf(attr);
  if (state.element === null) {
    return state.value;
  }
  var row = rowOf(state, rowsOf(state.element) || []);
  if (row !== null) {
    return row[3];
  }
  var stored = zipHost.__zipAttributeGet(state.element, infoOf(attr).name, true);
  return stored === null ? '' : String(stored);
}

export function setValue(attr: object, value: unknown): void {
  var state = stateOf(attr);
  var text = String(value);
  if (state.element === null) {
    state.value = text;
    return;
  }
  var row = rowOf(state, rowsOf(state.element) || []);
  if (row !== null) {
    var namespace = row[4] === null || row[4] === undefined ? '' : String(row[4]);
    zipHost.__zipAttributeSetNS(state.element, namespace, row[2], row[1], text);
    return;
  }
  zipHost.__zipAttributeSet(state.element, infoOf(attr).name, text);
}

// An attribute created by a namespace lookup holds only its local name, so
// the stored row is found by the local name when the qualified name misses.
// Splits a qualified name into its parts. `xmlns` and `xmlns:*` belong to the
// XMLNS namespace even when the parser stored them without one, because the
// XML namespaces rule says so and the suite checks it.
export function splitName(name: string): NameParts {
  if (name === 'xmlns') {
    return { localName: 'xmlns', prefix: null, namespaceURI: XMLNS_NS };
  }
  if (name.slice(0, 6) === 'xmlns:') {
    return { localName: name.slice(6), prefix: 'xmlns', namespaceURI: XMLNS_NS };
  }
  var colon = name.indexOf(':');
  if (colon === -1) {
    return { localName: name, prefix: null, namespaceURI: null };
  }
  return {
    localName: name.slice(colon + 1),
    prefix: name.slice(0, colon),
    namespaceURI: null,
  };
}

export function infoOf(attr: object): AttrInfo {
  var state = stateOf(attr);
  if (state.element !== null) {
    var rows = rowsOf(state.element) || [];
    var exact = rowOf(state, rows);
    if (exact !== null) {
      return storedRow(exact);
    }
    var index;
    for (index = 0; index < rows.length; index++) {
      var row = rows[index]!;
      if (row[0] === state.name) {
        return storedRow(row);
      }
    }
    for (index = 0; index < rows.length; index++) {
      var row = rows[index]!;
      if (row[1] === state.name) {
        return storedRow(row);
      }
    }
  }
  // A detached attribute keeps the parts its copy recorded, so a clone of a
  // namespaced attribute stays namespaced.
  var parts = splitName(state.name);
  return {
    name: state.name,
    localName: state.localName === undefined ? parts.localName : state.localName,
    prefix: state.prefix === undefined ? parts.prefix : state.prefix,
    namespaceURI: state.namespaceURI === undefined ? parts.namespaceURI : state.namespaceURI,
  };
}

export function storedRow(row: AttributeRow): AttrInfo {
  return {
    name: row[0],
    localName: row[1],
    prefix: row[2],
    namespaceURI: row[4],
  };
}

accessor(Attr.prototype, 'nodeType', function () {
  stateOf(this);
  return 2;
});
accessor(Attr.prototype, 'nodeName', function () {
  return infoOf(this).name;
});
accessor(Attr.prototype, 'name', function () {
  return infoOf(this).name;
});
accessor(Attr.prototype, 'localName', function () {
  return infoOf(this).localName;
});
accessor(Attr.prototype, 'prefix', function () {
  return infoOf(this).prefix;
});
accessor(Attr.prototype, 'namespaceURI', function () {
  return infoOf(this).namespaceURI;
});
accessor(Attr.prototype, 'specified', function () {
  stateOf(this);
  return true;
});
accessor(Attr.prototype, 'ownerElement', function () {
  return stateOf(this).element;
});
// An attribute is not in the node tree, so it has no root to walk to. The
// document that made it is noted on the wrapper, and the page document is the
// fallback, as in `documentOf` of `bindings::document`.
function ownerOf(attr: AttrLike): Document | AttrLike['__zipOwner'] {
  var state = stateOf(attr);
  // An attribute belongs to the node document of its element, also after an
  // adoption moved the element into another document.
  if (state.element !== null && state.element !== undefined) {
    var doc = state.element.ownerDocument;
    if (doc !== null && doc !== undefined) {
      return doc;
    }
  }
  return attr.__zipOwner === undefined ? globalThis.document : attr.__zipOwner;
}
accessor(Attr.prototype, 'ownerDocument', function (this: AttrLike) {
  return ownerOf(this);
});
accessor(Attr.prototype, 'baseURI', function () {
  var doc = ownerOf(this) as Document | null | undefined;
  return doc === null || doc === undefined ? null : doc.URL;
});
accessor(
  Attr.prototype,
  'value',
  function () {
    return valueOf(this);
  },
  function (value) {
    setValue(this, value);
  },
);
accessor(
  Attr.prototype,
  'nodeValue',
  function () {
    return valueOf(this);
  },
  function (value) {
    setValue(this, value);
  },
);
accessor(
  Attr.prototype,
  'textContent',
  function () {
    return valueOf(this);
  },
  function (value) {
    setValue(this, value);
  },
);

// An attribute has no parent and no child: it is not in the tree.
accessor(Attr.prototype, 'parentNode', function () {
  stateOf(this);
  return null;
});
accessor(Attr.prototype, 'parentElement', function () {
  stateOf(this);
  return null;
});
accessor(Attr.prototype, 'firstChild', function () {
  stateOf(this);
  return null;
});
accessor(Attr.prototype, 'lastChild', function () {
  stateOf(this);
  return null;
});
accessor(Attr.prototype, 'previousSibling', function () {
  stateOf(this);
  return null;
});
accessor(Attr.prototype, 'nextSibling', function () {
  stateOf(this);
  return null;
});
accessor(Attr.prototype, 'childNodes', function () {
  stateOf(this);
  return [];
});

method(Attr.prototype, 'hasChildNodes', function () {
  stateOf(this);
  return false;
});
method(Attr.prototype, 'isSameNode', function (other) {
  return this === other;
});
method(Attr.prototype, 'normalize', function () {
  stateOf(this);
});

// Copies the attribute without its element: name, value and namespace stay.
method(Attr.prototype, 'cloneNode', function () {
  var info = infoOf(this);
  var copy = Object.create(Attr.prototype);
  STATE.set(copy, {
    element: null,
    name: info.name,
    value: valueOf(this),
    localName: info.localName,
    prefix: info.prefix,
    namespaceURI: info.namespaceURI,
  });
  ATTR_BRAND.add(copy);
  if (this.__zipOwner !== undefined) {
    copy.__zipOwner = this.__zipOwner;
  }
  return copy;
});

method(Attr.prototype, 'isEqualNode', function (other) {
  if (other === null || other === undefined) {
    return false;
  }
  if (!ATTR_BRAND.has(this) || !ATTR_BRAND.has(other)) {
    return false;
  }
  var mine = infoOf(this);
  var theirs = infoOf(other);
  return (
    mine.name === theirs.name &&
    mine.prefix === theirs.prefix &&
    mine.namespaceURI === theirs.namespaceURI &&
    valueOf(this) === valueOf(other)
  );
});

// A node write on an attribute is refused, as the DOM standard says.
method(Attr.prototype, 'appendChild', function () {
  stateOf(this);
  throw new DOMException('An attribute has no children.', 'HierarchyRequestError');
});
method(Attr.prototype, 'insertBefore', function () {
  stateOf(this);
  throw new DOMException('An attribute has no children.', 'HierarchyRequestError');
});
method(Attr.prototype, 'removeChild', function () {
  stateOf(this);
  throw new DOMException('An attribute has no children.', 'NotFoundError');
});
method(Attr.prototype, 'replaceChild', function () {
  stateOf(this);
  throw new DOMException('An attribute has no children.', 'HierarchyRequestError');
});
