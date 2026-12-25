import { host as zipHost } from 'zip:host';
import type { CollectionNode } from './types';
import { ELEMENT_CHILDREN, XHTML_NS } from './state';
import { collectionFrom, intrinsic, requireArgument } from './collection';

export function elementChildren(node: CollectionNode): CollectionNode[] {
  var children: CollectionNode[] = [];
  var child = intrinsic(node, 'firstChild') as CollectionNode | null;
  while (child !== null) {
    if (intrinsic(child, 'nodeType') === 1) {
      children.push(child);
    }
    child = intrinsic(child, 'nextSibling') as CollectionNode | null;
  }
  return children;
}

interface CachedItems {
  document: object | null;
  revision: number;
  items: CollectionNode[];
}

var ITEM_CACHE = new WeakMap<object, Map<string, CachedItems>>();

// The same root, query and arguments give the same collection object.
var COLLECTION_CACHE = new WeakMap<object, Map<string, object>>();

function cachedCollection(
  root: CollectionNode,
  key: string,
  items: () => CollectionNode[],
): unknown {
  var map = COLLECTION_CACHE.get(root as object);
  if (map !== undefined) {
    var existing = map.get(key);
    if (existing !== undefined) {
      return existing;
    }
  } else {
    map = new Map<string, object>();
    COLLECTION_CACHE.set(root as object, map);
  }
  var collection = collectionFrom(items);
  map.set(key, collection as object);
  return collection;
}

function currentRevision(): number {
  var hook = (zipHost as unknown as { __zipDocumentRevision?: () => number }).__zipDocumentRevision;
  return typeof hook === 'function' ? hook() : -1;
}

function documentOf(root: CollectionNode): object | null {
  var document = (intrinsic(root, 'nodeType') === 9 ? root : intrinsic(root, 'ownerDocument')) as
    | CollectionNode
    | null
    | undefined;
  return document === null || document === undefined ? null : (document as object);
}

// A live collection may keep the list of the current document revision. Any
// tree or attribute write changes the revision, so the next read walks the
// tree again. Without the revision hook the list is always computed fresh.
function cachedDescendants(
  root: CollectionNode,
  key: string,
  build: () => CollectionNode[],
): CollectionNode[] {
  var revision = currentRevision();
  if (revision === -1) {
    return build();
  }
  var document = documentOf(root);
  var map = ITEM_CACHE.get(root);
  if (map !== undefined) {
    var cached = map.get(key);
    if (cached !== undefined && cached.revision === revision && cached.document === document) {
      return cached.items;
    }
  }
  var items = build();
  if (map === undefined) {
    map = new Map<string, CachedItems>();
    ITEM_CACHE.set(root, map);
  } else if (map.size >= 128 && !map.has(key)) {
    var oldest = map.keys().next().value;
    if (oldest !== undefined) {
      map.delete(oldest);
    }
  }
  map.set(key, { document: document, revision: revision, items: items });
  return items;
}

export function descendants(
  root: CollectionNode,
  test: (node: CollectionNode) => boolean,
): CollectionNode[] {
  var found: CollectionNode[] = [];
  function walk(node: CollectionNode): void {
    var child = intrinsic(node, 'firstChild') as CollectionNode | null;
    while (child !== null) {
      if (intrinsic(child, 'nodeType') === 1 && test(child)) {
        found.push(child);
      }
      walk(child);
      child = intrinsic(child, 'nextSibling') as CollectionNode | null;
    }
  }
  walk(root);
  return found;
}

// `nodeName` uppercases an HTML name, so the qualified name comes from the
// local name and the prefix.
export function qualifiedName(element: CollectionNode): string {
  var prefix = intrinsic(element, 'prefix') as string | null | undefined;
  if (prefix === null || prefix === undefined || prefix === '') {
    return intrinsic(element, 'localName') as string;
  }
  return prefix + ':' + (intrinsic(element, 'localName') as string);
}

// Only ASCII letters fold: a name such as `aÇ` keeps its `Ç`.
export function asciiLowercase(value: string): string {
  return value.replace(/[A-Z]/g, function (letter: string) {
    return letter.toLowerCase();
  });
}

// In an HTML document the argument is lowercased and an element in the HTML
// namespace matches that name. An element in another namespace must match the
// argument exactly, so a query keeps the case an SVG or MathML tree uses.
export function matchesTag(element: CollectionNode, wanted: string, htmlness: boolean): boolean {
  var name = qualifiedName(element);
  if (typeof name !== 'string') {
    return false;
  }
  // The argument is lowercased for an element in the HTML namespace, and only
  // while the collection was made in an HTML document. A collection keeps the
  // document it was made in, so adopting its root into an XML document does
  // not change what it already holds, and a new collection in that document
  // compares the names exactly.
  if (htmlness === true && intrinsic(element, 'namespaceURI') === XHTML_NS) {
    return name === asciiLowercase(wanted);
  }
  return name === wanted;
}

// An empty namespace string means the null namespace, and an element with no
// namespace reports null.
export function matchesNamespace(element: CollectionNode, namespace: unknown): boolean {
  if (namespace === '*') {
    return true;
  }
  var actual = intrinsic(element, 'namespaceURI');
  if (actual === undefined) {
    actual = null;
  }
  if (actual === '') {
    actual = null;
  }
  if (namespace === null || namespace === undefined || namespace === '') {
    return actual === null;
  }
  return actual === String(namespace);
}

export function matchesClasses(
  element: CollectionNode,
  tokens: string[],
  fold: boolean = false,
): boolean {
  var attribute = element.getAttribute('class');
  if (attribute === null) {
    return false;
  }
  var parts = String(attribute).split(/[\t\n\f\r ]+/);
  if (fold === true) {
    for (var part = 0; part < parts.length; part++) {
      parts[part] = asciiLowercase(parts[part]!);
    }
  }
  for (var index = 0; index < tokens.length; index++) {
    if (parts.indexOf(tokens[index]!) === -1) {
      return false;
    }
  }
  return true;
}

export var queries = {
  getElementsByTagName: function (this: CollectionNode, name: unknown) {
    requireArgument('getElementsByTagName', arguments.length);
    var root = this;
    var wanted = String(name);
    var document = (
      intrinsic(root, 'nodeType') === 9 ? root : intrinsic(root, 'ownerDocument')
    ) as CollectionNode | null;
    var htmlness =
      document !== null && document !== undefined && document.contentType === 'text/html';
    var wantedLower = asciiLowercase(wanted);
    return cachedCollection(root, 'tag:' + (htmlness ? 'html:' : 'xml:') + wanted, function () {
      return cachedDescendants(root, 'tag:' + (htmlness ? 'html:' : 'xml:') + wanted, function () {
        if (wanted === '*') {
          return descendants(root, function () {
            return true;
          });
        }
        return descendants(root, function (element) {
          var name = qualifiedName(element);
          if (typeof name !== 'string') {
            return false;
          }
          if (htmlness === true && intrinsic(element, 'namespaceURI') === XHTML_NS) {
            return name === wantedLower;
          }
          return name === wanted;
        });
      });
    });
  },
  getElementsByTagNameNS: function (this: CollectionNode, namespace: unknown, localName: unknown) {
    requireArgument('getElementsByTagNameNS', arguments.length);
    var root = this;
    var space = namespace === undefined ? null : namespace;
    var local = String(localName);
    return cachedCollection(root, 'ns:' + String(space) + ':' + local, function () {
      return cachedDescendants(root, 'ns:' + String(space) + ':' + local, function () {
        return descendants(root, function (element) {
          var named = local === '*' || intrinsic(element, 'localName') === local;
          return named && matchesNamespace(element, space);
        });
      });
    });
  },
  getElementsByClassName: function (this: CollectionNode, names: unknown) {
    requireArgument('getElementsByClassName', arguments.length);
    var root = this;
    var tokens = String(names)
      .split(/[\t\n\f\r ]+/)
      .filter(function (token: string) {
        return token !== '';
      });
    // In quirks mode a class match folds ASCII case; only ASCII folds.
    var document = (
      intrinsic(root, 'nodeType') === 9 ? root : intrinsic(root, 'ownerDocument')
    ) as CollectionNode | null;
    var fold =
      document !== null &&
      document !== undefined &&
      intrinsic(document, 'compatMode') === 'BackCompat';
    var wanted = fold ? tokens.map(asciiLowercase) : tokens;
    var key = 'class:' + (fold ? 'quirks:' : '') + wanted.join(' ');
    return cachedCollection(root, key, function () {
      if (wanted.length === 0) {
        return [];
      }
      return cachedDescendants(root, key, function () {
        return descendants(root, function (element) {
          return matchesClasses(element, wanted, fold);
        });
      });
    });
  },
};

(zipHost as unknown as { __zipLiveCollection: unknown }).__zipLiveCollection = function (
  items: () => CollectionNode[],
) {
  return collectionFrom(items);
};

export var NODE = (zipHost.__zipPrototypes as unknown as { node: object }).node;
export var ELEMENT = (zipHost.__zipPrototypes as unknown as { element: object }).element;

Object.keys(queries).forEach(function (name: string) {
  Object.defineProperty(ELEMENT, name, {
    value: (queries as Record<string, unknown>)[name],
    writable: true,
    configurable: true,
  });
});

Object.defineProperty(NODE, 'children', {
  get: function (this: CollectionNode) {
    var node: CollectionNode = this;
    var existing = ELEMENT_CHILDREN.get(node);
    if (existing) {
      return existing;
    }
    var collection = collectionFrom(function () {
      return elementChildren(node);
    });
    ELEMENT_CHILDREN.set(node, collection);
    return collection;
  },
  configurable: true,
});
Object.defineProperty(NODE, 'childElementCount', {
  get: function (this: CollectionNode) {
    return elementChildren(this).length;
  },
  configurable: true,
});
Object.defineProperty(NODE, 'firstElementChild', {
  get: function (this: CollectionNode) {
    var list = elementChildren(this);
    return list.length ? list[0] : null;
  },
  configurable: true,
});
Object.defineProperty(NODE, 'lastElementChild', {
  get: function (this: CollectionNode) {
    var list = elementChildren(this);
    return list.length ? list[list.length - 1] : null;
  },
  configurable: true,
});
Object.defineProperty(NODE, 'nextElementSibling', {
  get: function (this: CollectionNode) {
    var sibling = intrinsic(this, 'nextSibling') as CollectionNode | null;
    while (sibling !== null && intrinsic(sibling, 'nodeType') !== 1) {
      sibling = intrinsic(sibling, 'nextSibling') as CollectionNode | null;
    }
    return sibling;
  },
  configurable: true,
});
Object.defineProperty(NODE, 'previousElementSibling', {
  get: function (this: CollectionNode) {
    var sibling = intrinsic(this, 'previousSibling') as CollectionNode | null;
    while (sibling !== null && intrinsic(sibling, 'nodeType') !== 1) {
      sibling = intrinsic(sibling, 'previousSibling') as CollectionNode | null;
    }
    return sibling;
  },
  configurable: true,
});
