// Named access on the page global: `window.frames`, `window.<id>`,
// `window.<name>`.
//
// A browser resolves an unknown property of a window through the named
// properties of its document: `frames` is the collection of the child windows,
// then comes the `id` of an element, then its `name`, both in tree order. The
// page runs on the V8 global object, so this module installs one named property
// handler on the global template. V8 consults that handler only when a real
// global misses, so `document`, a function and a page global keep their own
// meaning, and the handler can never shadow them.
//
// The handler itself is small: it asks the JavaScript helper for the value of
// the name, because the frames, the wrappers and the document all live in
// script. A name the helper does not know stays absent, so `window.nothing` is
// `undefined` and `typeof nothing` is `"undefined"`.
import { host as zipHost } from 'zip:host';

(function () {
  'use strict';

  interface NamedElement {
    localName: string;
    contentWindow?: unknown;
    getAttribute(name: string): string | null;
  }

  interface NamedDocument {
    querySelectorAll(selector: string): ArrayLike<NamedElement>;
    getElementById(id: string): NamedElement | null;
  }

  interface FrameList {
    [key: string]: unknown;
    length: number;
    item(index: number): unknown;
    namedItem(name: string): unknown;
  }

  interface NamedHost {
    __zipDocumentRevision?: () => number;
    __zipNamedLookup?: (name: string) => unknown;
    __zipDocumentFrameCount?: () => number;
  }

  interface NameCache {
    revision: number;
    nodes: NamedElement[];
  }

  var host = zipHost as unknown as NamedHost;

  if (host.__zipNamedLookup !== undefined) {
    return;
  }

  function currentDocument(): NamedDocument {
    return (globalThis as unknown as { document: NamedDocument }).document;
  }

  // The elements whose named property is the window of a nested document.
  var FRAMES = 'iframe, frame, object, embed';

  function isFrame(element: NamedElement): boolean {
    var tag = element.localName;
    return tag === 'iframe' || tag === 'frame' || tag === 'object' || tag === 'embed';
  }

  // A frame element answers its window when the name matches its `name`
  // attribute; a match on `id` answers the element itself, as the standard
  // says.
  function valueOf(element: NamedElement, byName: boolean): unknown {
    if (byName && isFrame(element)) {
      var view = element.contentWindow;
      if (view) {
        return view;
      }
    }
    return element;
  }

  var FRAME_ORDER = new WeakMap<object, number>();
  var NEXT_FRAME = 1;
  function orderOf(element: NamedElement): number {
    var elementObject = element as unknown as object;
    var order = FRAME_ORDER.get(elementObject);
    if (order === undefined) {
      order = NEXT_FRAME;
      NEXT_FRAME += 1;
      FRAME_ORDER.set(elementObject, order);
    }
    return order;
  }
  function frameList(doc: NamedDocument | null | undefined): FrameList {
    var windows: unknown[] = [];
    if (doc) {
      var elements = Array.prototype.slice.call(doc.querySelectorAll(FRAMES)) as NamedElement[];
      for (var orderIndex = 0; orderIndex < elements.length; orderIndex++) {
        orderOf(elements[orderIndex]!);
      }
      elements.sort(function (first, second) {
        return orderOf(first) - orderOf(second);
      });
      for (var index = 0; index < elements.length; index++) {
        var view = elements[index]!.contentWindow;
        if (view) {
          windows.push(view);
        }
      }
    }
    var list = {} as FrameList;
    for (var slot = 0; slot < windows.length; slot++) {
      list[slot] = windows[slot];
    }
    // A frame with a name is a named property of the frames collection, as
    // the named properties of the document are; the first frame wins.
    var namedElements = doc
      ? (Array.prototype.slice.call(doc.querySelectorAll(FRAMES)) as NamedElement[])
      : [];
    for (var namedIndex = 0; namedIndex < namedElements.length; namedIndex++) {
      var element = namedElements[namedIndex]!;
      var frameName = element.getAttribute('name');
      var namedView = element.contentWindow;
      if (frameName && namedView && list[frameName] === undefined) {
        list[frameName] = namedView;
      }
    }
    list.length = windows.length;
    list.item = function (index: number) {
      return index < windows.length && index >= 0 ? windows[index] : null;
    };
    list.namedItem = function (name: string) {
      return name === 'frames' ? undefined : lookup(currentDocument(), name);
    };
    return list;
  }

  // The elements that carry a `name` attribute, cached until the tree
  // changes. A lookup of a name that names nothing happens for each absent
  // global, so the scan of the document must not repeat.
  var NAME_NODES = new WeakMap<object, NameCache>();
  function namedNodes(doc: NamedDocument): ArrayLike<NamedElement> {
    var revisionHook = host.__zipDocumentRevision;
    if (typeof revisionHook === 'function') {
      var revision = revisionHook();
      var cached = NAME_NODES.get(doc as unknown as object);
      if (cached !== undefined && cached.revision === revision) {
        return cached.nodes;
      }
      var found = Array.prototype.slice.call(doc.querySelectorAll('[name]')) as NamedElement[];
      NAME_NODES.set(doc as unknown as object, { revision: revision, nodes: found });
      return found;
    }
    return doc.querySelectorAll('[name]');
  }

  // The first element of the document with this id, then with this name, both
  // in tree order. A name that no element carries names nothing.
  function lookup(doc: NamedDocument | null | undefined, name: string): unknown {
    if (!doc || name === '') {
      return undefined;
    }
    var byId = doc.getElementById(name);
    if (byId) {
      return valueOf(byId, false);
    }
    var named = namedNodes(doc);
    for (var index = 0; index < named.length; index++) {
      var candidate = named[index]!;
      if (candidate.getAttribute('name') === name) {
        return valueOf(candidate, true);
      }
    }
    return undefined;
  }

  // The window of a child browsing context: `window[0]` is the window of the
  // first `iframe` of the document, as `window.frames[0]` is.
  var INDEX = /^(0|[1-9][0-9]*)$/;

  // The number of child browsing contexts of this document: the frames and
  // iframes that finished their insertion steps.
  host.__zipDocumentFrameCount = function () {
    return frameList(currentDocument()).length;
  };

  // A named property never throws: a name the document cannot answer is
  // absent, whatever the document does while it looks.
  host.__zipNamedLookup = function (name: string) {
    try {
      if (name === 'frames') {
        return frameList(currentDocument());
      }
      if (INDEX.test(name)) {
        var indexed = frameList(currentDocument()).item(Number(name));
        return indexed === null ? undefined : indexed;
      }
      return lookup(currentDocument(), name);
    } catch (error) {
      return undefined;
    }
  };
})();
