import { host as zipHost } from 'zip:host';
import type { CollectionNode } from './types';
import { XHTML_NS } from './state';
import { collectionFrom, intrinsic, isHtmlElement } from './collection';
import { descendants } from './queries';

// `document.scripts`: the live collection of the script elements of the
// document. The document module installs the getter.

(zipHost as unknown as { __zipDocumentScripts: unknown }).__zipDocumentScripts = function (
  document: CollectionNode,
) {
  return collectionFrom(function () {
    return descendants(document, function (element) {
      return (
        intrinsic(element, 'localName') === 'script' &&
        intrinsic(element, 'namespaceURI') === XHTML_NS
      );
    });
  });
};

// `document.images`: the live collection of the image elements of the
// document.
(zipHost as unknown as { __zipDocumentImages: unknown }).__zipDocumentImages = function (
  document: CollectionNode,
) {
  return collectionFrom(function () {
    return descendants(document, function (element) {
      return (
        intrinsic(element, 'localName') === 'img' && intrinsic(element, 'namespaceURI') === XHTML_NS
      );
    });
  });
};

// `document.links`: the live collection of `a` and `area` elements that hold
// an `href` attribute, in tree order.
export var DOCUMENT_LINKS = new WeakMap<object, object>();
(zipHost as unknown as { __zipDocumentLinks: unknown }).__zipDocumentLinks = function (
  document: CollectionNode,
) {
  var existing = DOCUMENT_LINKS.get(document);
  if (existing !== undefined) {
    return existing;
  }
  var collection = collectionFrom(function () {
    return descendants(document, function (element) {
      return (
        intrinsic(element, 'namespaceURI') === XHTML_NS &&
        (intrinsic(element, 'localName') === 'a' || intrinsic(element, 'localName') === 'area') &&
        element.hasAttribute('href')
      );
    });
  });
  DOCUMENT_LINKS.set(document, collection);
  return collection;
};

// `document.anchors`: the live collection of `a` elements that hold a `name`
// attribute, in tree order.
export var DOCUMENT_ANCHORS = new WeakMap<object, object>();
(zipHost as unknown as { __zipDocumentAnchors: unknown }).__zipDocumentAnchors = function (
  document: CollectionNode,
) {
  var existing = DOCUMENT_ANCHORS.get(document);
  if (existing !== undefined) {
    return existing;
  }
  var collection = collectionFrom(function () {
    return descendants(document, function (element) {
      return (
        intrinsic(element, 'localName') === 'a' &&
        intrinsic(element, 'namespaceURI') === XHTML_NS &&
        element.hasAttribute('name')
      );
    });
  });
  DOCUMENT_ANCHORS.set(document, collection);
  return collection;
};

// `document.applets`: applet support is retired, so the collection is always
// empty, as it is in browsers today.
export var DOCUMENT_APPLETS = new WeakMap<object, object>();
(zipHost as unknown as { __zipDocumentApplets: unknown }).__zipDocumentApplets = function (
  document: CollectionNode,
) {
  var existing = DOCUMENT_APPLETS.get(document);
  if (existing !== undefined) {
    return existing;
  }
  var collection = collectionFrom(function () {
    return [];
  });
  DOCUMENT_APPLETS.set(document, collection);
  return collection;
};

// `document.embeds` and `document.plugins`: the same live collection of the
// embed elements of the document.
export var DOCUMENT_EMBEDS = new WeakMap<object, object>();
(zipHost as unknown as { __zipDocumentEmbeds: unknown }).__zipDocumentEmbeds = function (
  document: CollectionNode,
) {
  var existing = DOCUMENT_EMBEDS.get(document);
  if (existing !== undefined) {
    return existing;
  }
  var collection = collectionFrom(function () {
    return descendants(document, function (element) {
      return (
        intrinsic(element, 'localName') === 'embed' &&
        intrinsic(element, 'namespaceURI') === XHTML_NS
      );
    });
  });
  DOCUMENT_EMBEDS.set(document, collection);
  return collection;
};

// Named properties of a Document: the named elements of the HTML standard.
export var DOCUMENT_NAMED_COLLECTIONS = new WeakMap<object, Map<string, object>>();
export function isNamedElementType(element: CollectionNode): boolean {
  if (!isHtmlElement(element)) {
    return false;
  }
  var local = intrinsic(element, 'localName');
  return (
    local === 'embed' ||
    local === 'form' ||
    local === 'iframe' ||
    local === 'img' ||
    local === 'object'
  );
}
export function isNamedElementWith(element: CollectionNode, name: unknown): boolean {
  if (typeof name !== 'string' || name === '' || !isNamedElementType(element)) {
    return false;
  }
  if (element.getAttribute('name') === name) {
    return true;
  }
  var local = intrinsic(element, 'localName');
  if (local === 'object' && element.getAttribute('id') === name) {
    return true;
  }
  if (local === 'img') {
    var attr = element.getAttribute('name');
    if (attr !== null && attr !== undefined && attr !== '' && element.getAttribute('id') === name) {
      return true;
    }
  }
  return false;
}
interface NamedIndex {
  revision: number;
  byName: Map<string, CollectionNode[]>;
  names: string[];
}

var DOCUMENT_NAMED_INDEX = new WeakMap<object, NamedIndex>();

function namedRevision(): number {
  var hook = (zipHost as unknown as { __zipDocumentRevision?: () => number }).__zipDocumentRevision;
  return typeof hook === 'function' ? hook() : -1;
}

// One walk of the document gives every named element for the current
// revision. The interceptor calls this on each unknown property of the
// document, so a fresh walk per lookup is quadratic on large documents.
function namedIndexFor(doc: CollectionNode): NamedIndex {
  var revision = namedRevision();
  if (revision !== -1) {
    var existing = DOCUMENT_NAMED_INDEX.get(doc as object);
    if (existing !== undefined && existing.revision === revision) {
      return existing;
    }
  }
  var byName = new Map<string, CollectionNode[]>();
  var names: string[] = [];
  function add(candidate: string | null | undefined, element: CollectionNode): void {
    if (typeof candidate !== 'string' || candidate === '') return;
    if (!isNamedElementWith(element, candidate)) return;
    var list = byName.get(candidate);
    if (list === undefined) {
      list = [];
      byName.set(candidate, list);
      names.push(candidate);
    }
    if (list[list.length - 1] !== element) list.push(element);
  }
  var elements = descendants(doc, isNamedElementType);
  for (var index = 0; index < elements.length; index++) {
    var element = elements[index]!;
    add(element.getAttribute('id'), element);
    add(element.getAttribute('name'), element);
  }
  var built: NamedIndex = { revision: revision, byName: byName, names: names };
  if (revision !== -1) {
    DOCUMENT_NAMED_INDEX.set(doc as object, built);
  }
  return built;
}

// Set while a member check runs. `hasOwnProperty` on a document calls the
// named property interceptor again, so the nested lookup must answer absent
// instead of reporting the named elements it finds.
var MEMBER_CHECKING = false;

// A member of the document or of its prototype chain wins over a named
// element, and the interceptor fires on each read of those members.
export function existingMember(object: object, name: unknown): boolean {
  if (typeof name !== 'string') return false;
  if (MEMBER_CHECKING) return false;
  MEMBER_CHECKING = true;
  try {
    var proto = Object.getPrototypeOf(object) as object | null;
    if (proto !== null && name in proto) return true;
    return Object.prototype.hasOwnProperty.call(object, name);
  } finally {
    MEMBER_CHECKING = false;
  }
}

export function documentNamedElements(doc: CollectionNode, name: unknown): CollectionNode[] {
  if (typeof name !== 'string' || name === '') return [];
  if (existingMember(doc as object, name)) return [];
  var list = namedIndexFor(doc).byName.get(name);
  return list === undefined ? [] : list;
}
export function documentNamedNames(doc: CollectionNode): string[] {
  return namedIndexFor(doc).names.slice();
}
export function documentNamedCollection(doc: CollectionNode, name: string): object {
  var perDocument = DOCUMENT_NAMED_COLLECTIONS.get(doc);
  if (!perDocument) {
    perDocument = new Map<string, object>();
    DOCUMENT_NAMED_COLLECTIONS.set(doc, perDocument);
  }
  var existing = perDocument.get(name);
  if (existing) {
    return existing;
  }
  var collection = collectionFrom(function () {
    return documentNamedElements(doc, name);
  });
  perDocument.set(name, collection);
  return collection;
}
(zipHost as unknown as { __zipDocumentNamedGet: unknown }).__zipDocumentNamedGet = function (
  doc: CollectionNode,
  name: unknown,
) {
  if (MEMBER_CHECKING) {
    return undefined;
  }
  var elements = documentNamedElements(doc, name);
  if (elements.length === 0) {
    return undefined;
  }
  if (elements.length === 1) {
    var element = elements[0]!;
    if (intrinsic(element, 'localName') === 'iframe') {
      var view = element.contentWindow;
      if (view !== null && view !== undefined) {
        return view;
      }
    }
    return element;
  }
  return documentNamedCollection(doc, String(name));
};
(zipHost as unknown as { __zipDocumentNamedHas: unknown }).__zipDocumentNamedHas = function (
  doc: CollectionNode,
  name: unknown,
) {
  if (MEMBER_CHECKING) {
    return false;
  }
  return documentNamedElements(doc, name).length > 0;
};
(zipHost as unknown as { __zipDocumentNamedKeys: unknown }).__zipDocumentNamedKeys = function (
  doc: CollectionNode,
) {
  return documentNamedNames(doc);
};
