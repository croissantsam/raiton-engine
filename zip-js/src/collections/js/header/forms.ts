import { host as zipHost } from 'zip:host';
import type { CollectionLookup, CollectionNode } from './types';
import { XHTML_NS } from './state';
import {
  HTMLCollection,
  collectionFrom,
  intrinsic,
  isIndex,
  requireArgument,
  toUnsignedLong,
} from './collection';
import { ELEMENT, descendants, queries } from './queries';

export var documentQueries: Record<string, unknown> = Object.create(queries) as Record<
  string,
  unknown
>;
documentQueries['getElementsByName'] = function (this: CollectionNode, name: unknown) {
  requireArgument('getElementsByName', arguments.length);
  var root: CollectionNode = this;
  var wanted = String(name);
  return (zipHost.__zipLiveNodeList as unknown as (items: () => CollectionNode[]) => unknown)(
    function () {
      return descendants(root, function (element) {
        return (
          intrinsic(element, 'namespaceURI') === XHTML_NS && element.getAttribute('name') === wanted
        );
      });
    },
  );
};
(zipHost as unknown as { __zipCollectionDocumentMethods: unknown }).__zipCollectionDocumentMethods =
  documentQueries;

// `document.forms`: the live collection of the forms of the document. The
// document module installs the getter, because it owns `Document.prototype`.

export interface FormNode extends CollectionNode {
  type?: string;
  checked?: boolean;
  value?: string;
  form?: unknown;
  ownerDocument?: FormNode | null;
  getRootNode?: () => FormNode | null;
  querySelectorAll?: (selector: string) => ArrayLike<FormNode>;
}
(zipHost as unknown as { __zipDocumentForms: unknown }).__zipDocumentForms = function (
  document: CollectionNode,
) {
  return collectionFrom(function () {
    return descendants(document, function (element) {
      return (
        intrinsic(element, 'localName') === 'form' &&
        intrinsic(element, 'namespaceURI') === XHTML_NS
      );
    });
  });
};

export function HTMLFormControlsCollection() {
  throw new TypeError('Illegal constructor');
}
HTMLFormControlsCollection.prototype = Object.create(HTMLCollection.prototype);
Object.defineProperty(HTMLFormControlsCollection.prototype, 'constructor', {
  value: HTMLFormControlsCollection,
  writable: true,
  configurable: true,
});
Object.defineProperty(HTMLFormControlsCollection.prototype, Symbol.toStringTag, {
  value: 'HTMLFormControlsCollection',
  configurable: true,
});
(globalThis as unknown as { HTMLFormControlsCollection: unknown }).HTMLFormControlsCollection =
  HTMLFormControlsCollection;

export function RadioNodeList() {
  throw new TypeError('Illegal constructor');
}
RadioNodeList.prototype = Object.create(NodeList.prototype);
Object.defineProperty(RadioNodeList.prototype, 'constructor', {
  value: RadioNodeList,
  writable: true,
  configurable: true,
});
Object.defineProperty(RadioNodeList.prototype, Symbol.toStringTag, {
  value: 'RadioNodeList',
  configurable: true,
});
(globalThis as unknown as { RadioNodeList: unknown }).RadioNodeList = RadioNodeList;

export function radioNodeListFrom(items: () => FormNode[]) {
  var target: object = Object.create(RadioNodeList.prototype) as object;
  var proxy = new Proxy(target, {
    get: function (object, key, receiver) {
      if (key === 'length') return items().length;
      if (key === 'item') {
        return function item(index: unknown) {
          var list = items();
          var number = toUnsignedLong(index);
          return number < list.length ? list[number] : null;
        };
      }
      if (key === 'value') {
        var list = items();
        for (var index = 0; index < list.length; index++) {
          var element = list[index]!;
          if (
            intrinsic(element, 'localName') === 'input' &&
            element.type === 'radio' &&
            element.checked === true
          ) {
            return element.value;
          }
        }
        return '';
      }
      if (isIndex(key)) {
        var nodes = items();
        var at = Number(key);
        return at < nodes.length ? nodes[at] : undefined;
      }
      if (key === Symbol.iterator) return Array.prototype[Symbol.iterator];
      return Reflect.get(object, key, receiver);
    },
    set: function (object, key, value) {
      if (key === 'value') {
        var list = items();
        var wanted = String(value);
        for (var index = 0; index < list.length; index++) {
          var element = list[index]!;
          if (
            intrinsic(element, 'localName') === 'input' &&
            element.type === 'radio' &&
            element.value === wanted
          ) {
            element.checked = true;
            return true;
          }
        }
        return true;
      }
      (object as Record<PropertyKey, unknown>)[key] = value;
      return true;
    },
    has: function (object, key) {
      if (key === 'length' || key === 'item') return true;
      if (isIndex(key)) return Number(key) < items().length;
      return Reflect.has(object, key);
    },
    getOwnPropertyDescriptor: function (object, key) {
      if (isIndex(key)) {
        var nodes = items();
        var at = Number(key);
        if (at >= nodes.length) return undefined;
        return {
          value: nodes[at],
          writable: false,
          enumerable: true,
          configurable: true,
        };
      }
      return Reflect.getOwnPropertyDescriptor(object, key);
    },
    ownKeys: function () {
      var nodes = items();
      var keys = [];
      for (var index = 0; index < nodes.length; index++) keys.push(String(index));
      return keys;
    },
  });
  return proxy;
}

// `form.elements`: the live collection of the listed elements whose form
// owner is the form, in tree order. A parsed form keeps `Element.prototype`,
// so the accessor goes there and checks the tag.
export var LISTED: Record<string, boolean> = {
  button: true,
  fieldset: true,
  input: true,
  object: true,
  output: true,
  select: true,
  textarea: true,
};
export var FORM_COLLECTIONS = new WeakMap<object, object>();
export var RADIO_LISTS = new WeakMap<object, Record<string, unknown>>();
export var PAST_NAMES = new WeakMap<object, Map<string, FormNode>>();
export var PAST_ENTRIES = new WeakMap<FormNode, { form: object; name: string }[]>();

export function rememberPastName(form: FormNode, element: FormNode, name: unknown): void {
  if (typeof name !== 'string' || name === '') return;
  var map = PAST_NAMES.get(form);
  if (map === undefined) {
    map = new Map<string, FormNode>();
    PAST_NAMES.set(form, map);
  }
  if (map.get(name) === element) return;
  map.set(name, element);
  var entries = PAST_ENTRIES.get(element);
  if (entries === undefined) {
    entries = [];
    PAST_ENTRIES.set(element, entries);
  }
  entries.push({ form: form, name: name });
}

export function recordPastNames(form: FormNode, list: FormNode[]): void {
  for (var index = 0; index < list.length; index++) {
    var element = list[index]!;
    rememberPastName(form, element, element.getAttribute('name'));
    rememberPastName(form, element, element.getAttribute('id'));
  }
}

export function forgetPastNamesForElement(element: FormNode): void {
  var entries = PAST_ENTRIES.get(element);
  if (entries === undefined) return;
  for (var index = 0; index < entries.length; index++) {
    var entry = entries[index]!;
    var map = PAST_NAMES.get(entry.form);
    if (map !== undefined && map.get(entry.name) === element) {
      map.delete(entry.name);
    }
  }
  PAST_ENTRIES.delete(element);
}

(zipHost as unknown as { __zipPastNamesForget: unknown }).__zipPastNamesForget = function (
  node: FormNode | null,
) {
  if (node === null || typeof node !== 'object') return;
  if (intrinsic(node, 'nodeType') === 1) forgetPastNamesForElement(node);
  if (typeof node.querySelectorAll === 'function') {
    var found = node.querySelectorAll('*');
    for (var index = 0; index < found.length; index++) {
      forgetPastNamesForElement(found[index]!);
    }
  }
};
export function namedRadioList(form: FormNode, name: string, items: () => FormNode[]): unknown {
  var table = RADIO_LISTS.get(form);
  if (table === undefined) {
    table = Object.create(null) as Record<string, unknown>;
    RADIO_LISTS.set(form, table);
  }
  var list = table[name];
  if (list === undefined) {
    list = radioNodeListFrom(items);
    table[name] = list;
  }
  return list;
}
export function formItems(form: FormNode): FormNode[] {
  // A control belongs to the form through its `form` attribute too, so the
  // walk covers the whole tree of the form, not only its descendants. That
  // attribute names the id of the form, so a form without an id only owns
  // controls inside its own subtree; walking the whole document in that case
  // made every missing named property of a form scan every node of the page.
  var root: FormNode | null | undefined = form.ownerDocument;
  if (root === null || root === undefined) {
    root = form.getRootNode === undefined ? form : (form.getRootNode() as FormNode);
  }
  if (root === null || root === undefined) {
    return [];
  }
  var found: FormNode[] = [];
  function visit(node: FormNode | null | undefined) {
    if (node === null || node === undefined) return;
    if (intrinsic(node, 'nodeType') === 1) {
      var isListed =
        intrinsic(node, 'namespaceURI') === XHTML_NS &&
        LISTED[intrinsic(node, 'localName') as string] === true;
      var isCustomFormAssociated =
        typeof zipHost.__zipCustomElementFormAssociated === 'function' &&
        zipHost.__zipCustomElementFormAssociated(node) === true;
      if (
        (isListed || isCustomFormAssociated) &&
        !(intrinsic(node, 'localName') === 'input' && node.type === 'image')
      ) {
        var owner =
          typeof zipHost.__zipFormOwnerFor === 'function'
            ? zipHost.__zipFormOwnerFor(node)
            : node.form;
        if (owner === form) found.push(node);
      }
      var shadow = (node as unknown as { __zipHostShadowRecord?: { root?: FormNode } })
        .__zipHostShadowRecord;
      if (shadow !== undefined && shadow.root !== undefined) {
        var shadowChildren = intrinsic(shadow.root, 'childNodes') as ArrayLike<FormNode> | undefined;
        if (shadowChildren !== undefined && shadowChildren !== null) {
          for (var s = 0; s < shadowChildren.length; s += 1) visit(shadowChildren[s]);
        }
      }
    }
    var children = intrinsic(node, 'childNodes') as ArrayLike<FormNode> | undefined;
    if (children !== undefined && children !== null) {
      for (var index = 0; index < children.length; index += 1) visit(children[index]);
    }
  }
  visit(root);
  return found;
}
(zipHost as unknown as { __zipFormLength: unknown }).__zipFormLength = function (form: FormNode) {
  return formItems(form).length;
};
export function formMatches(form: FormNode, name: string): FormNode[] {
  var all = formItems(form);
  var found: FormNode[] = [];
  for (var at = 0; at < all.length; at += 1) {
    if (all[at]!.getAttribute('id') === name || all[at]!.getAttribute('name') === name)
      found.push(all[at]!);
  }
  return found;
}
export function formNamed(form: FormNode) {
  return function (list: FormNode[], name: unknown) {
    if (typeof name !== 'string' || name === '') return null;
    var matches = formMatches(form, name);
    if (matches.length === 0) return null;
    if (matches.length === 1) return matches[0];
    return namedRadioList(form, name, function () {
      return formMatches(form, name);
    });
  };
}
(zipHost as unknown as { __zipFormElements: unknown }).__zipFormElements = function (
  form: FormNode,
) {
  var cached = FORM_COLLECTIONS.get(form);
  if (cached !== undefined) return cached;
  var collection = collectionFrom(
    function () {
      return formItems(form);
    },
    HTMLFormControlsCollection.prototype,
    formNamed(form) as unknown as CollectionLookup,
  );
  FORM_COLLECTIONS.set(form, collection);
  return collection;
};
export var FIELDSET_COLLECTIONS = new WeakMap<object, object>();
(zipHost as unknown as { __zipFieldsetElements: unknown }).__zipFieldsetElements = function (
  fieldset: FormNode,
) {
  var cached = FIELDSET_COLLECTIONS.get(fieldset);
  if (cached !== undefined) return cached;
  var collection = collectionFrom(function () {
    var found: ArrayLike<FormNode> =
      typeof fieldset.querySelectorAll === 'function'
        ? fieldset.querySelectorAll('button, fieldset, input, object, output, select, textarea')
        : [];
    var list: FormNode[] = [];
    for (var index = 0; index < found.length; index++) {
      var element = found[index]!;
      if (intrinsic(element, 'namespaceURI') !== XHTML_NS) continue;
      if (LISTED[intrinsic(element, 'localName') as string] !== true) continue;
      list.push(element);
    }
    return list;
  }, HTMLCollection.prototype);
  FIELDSET_COLLECTIONS.set(fieldset, collection);
  return collection;
};
export var DATALIST_COLLECTIONS = new WeakMap<object, object>();
(zipHost as unknown as { __zipDatalistOptions: unknown }).__zipDatalistOptions = function (
  datalist: CollectionNode,
) {
  var cached = DATALIST_COLLECTIONS.get(datalist);
  if (cached !== undefined) return cached;
  var collection = collectionFrom(function () {
    var found = descendants(datalist as CollectionNode, function (element) {
      return (
        intrinsic(element, 'localName') === 'option' &&
        intrinsic(element, 'namespaceURI') === XHTML_NS
      );
    });
    return found;
  }, HTMLCollection.prototype);
  DATALIST_COLLECTIONS.set(datalist, collection);
  return collection;
};
Object.defineProperty(ELEMENT, 'elements', {
  get: function () {
    var name = intrinsic(this, 'localName');
    if (name === 'form') return zipHost.__zipFormElements(this);
    if (name === 'fieldset') return zipHost.__zipFieldsetElements(this);
    return undefined;
  },
  configurable: true,
});
Object.defineProperty(ELEMENT, 'length', {
  get: function () {
    if (intrinsic(this, 'localName') === 'form') {
      return (zipHost.__zipFormElements(this) as ArrayLike<object>).length;
    }
    return undefined;
  },
  configurable: true,
});

export function formNamedImages(form: FormNode): FormNode[] {
  // An image outside the form joins it only through a `form` attribute that
  // names the id of the form. A form without an id therefore has no associated
  // image outside its own subtree, and searching the whole document for one is
  // wasted work on every missing named property of the form.
  var formId = typeof form.getAttribute === 'function' ? form.getAttribute('id') : null;
  var root: FormNode = form;
  if (typeof formId === 'string' && formId !== '') {
    while (true) {
      var parent = intrinsic(root, 'parentNode') as FormNode | null | undefined;
      if (parent === null || parent === undefined) break;
      root = parent;
    }
  }
  if (root === null || root === undefined || typeof root.querySelectorAll !== 'function') {
    return [];
  }
  var all = root.querySelectorAll('img');
  var found: FormNode[] = [];
  if (typeof zipHost.__zipFormOwnerFor !== 'function') return found;
  for (var index = 0; index < all.length; index++) {
    if ((zipHost.__zipFormOwnerFor as unknown as (el: FormNode) => unknown)(all[index]!) === form)
      found.push(all[index]!);
  }
  return found;
}

// A member of the form or of its prototype chain wins over a named control,
// and the interceptor fires on each read of those members.
function existingFormMember(form: FormNode, name: unknown): boolean {
  if (typeof name !== 'string') return false;
  var proto = Object.getPrototypeOf(form) as object | null;
  if (proto !== null && name in proto) return true;
  return Object.prototype.hasOwnProperty.call(form, name);
}

export function formNamedValue(form: FormNode, name: unknown): unknown {
  if (typeof name !== 'string' || name === '') return undefined;
  if (existingFormMember(form, name)) return undefined;
  var list = formItems(form);
  recordPastNames(form, list);
  for (var index = 0; index < list.length; index++) {
    if (list[index]!.getAttribute('id') === name) return list[index]!;
  }
  var matches: FormNode[] = [];
  for (var at = 0; at < list.length; at++) {
    if (list[at]!.getAttribute('name') === name) matches.push(list[at]!);
  }
  var images = formNamedImages(form);
  for (var image = 0; image < images.length; image++) {
    if (
      images[image]!.getAttribute('id') === name ||
      images[image]!.getAttribute('name') === name
    ) {
      matches.push(images[image]!);
    }
  }
  if (matches.length === 0) {
    var past = PAST_NAMES.get(form);
    if (past !== undefined) {
      var element = past.get(name);
      if (element !== undefined) return element;
    }
    return undefined;
  }
  if (matches.length === 1) return matches[0];
  return namedRadioList(form, name, function () {
    var current = formItems(form);
    var named: FormNode[] = [];
    for (var position = 0; position < current.length; position++) {
      if (current[position]!.getAttribute('name') === name) named.push(current[position]!);
    }
    var more = formNamedImages(form);
    for (var moreIndex = 0; moreIndex < more.length; moreIndex++) {
      var image = more[moreIndex]!;
      if (
        (image.getAttribute('id') === name || image.getAttribute('name') === name) &&
        named.indexOf(image) === -1
      ) {
        named.push(image);
      }
    }
    return named;
  });
}
(zipHost as unknown as { __zipFormNamedGet: unknown }).__zipFormNamedGet = function (
  form: FormNode,
  name: unknown,
) {
  try {
    return formNamedValue(form, name);
  } catch (error) {
    return undefined;
  }
};
(zipHost as unknown as { __zipFormHasNamed: unknown }).__zipFormHasNamed = function (
  form: FormNode,
  name: unknown,
) {
  try {
    return formNamedValue(form, name) !== undefined;
  } catch (error) {
    return false;
  }
};
(zipHost as unknown as { __zipFormIndexedGet: unknown }).__zipFormIndexedGet = function (
  form: FormNode,
  index: unknown,
) {
  var list = formItems(form);
  var number = Number(index);
  if (number < 0 || number >= list.length || number !== Math.floor(number)) {
    return undefined;
  }
  return list[number];
};
(zipHost as unknown as { __zipFormHasIndexed: unknown }).__zipFormHasIndexed = function (
  form: FormNode,
  index: unknown,
) {
  var list = formItems(form);
  var number = Number(index);
  return number >= 0 && number < list.length && number === Math.floor(number);
};
