// Element-level shadow hooks: connection, cloning, lookup and getHTML.
import { host as zipHost } from 'zip:host';
import type { ShadowElement } from './state';
import { hostRecord, rootRecord, recordOf, ShadowRoot } from './state';
import {
  getHTMLOptions,
  serializeShadowTemplate,
  rootIncluded,
  serializeShadowChildren,
} from './template';

// Cloning a host whose shadow root is clonable gives the copy a shadow root
// with a deep copy of the tree, as `clone a node` of the standard says.
function cloneShadows(original: unknown, copy: unknown): void {
  var record = hostRecord(original);
  var copyEl = copy as ShadowElement;
  if (record !== undefined && record.clonable === true && hostRecord(copy) === undefined) {
    var root = copyEl.attachShadow({
      mode: record.mode,
      clonable: true,
      delegatesFocus: record.delegatesFocus === true,
      serializable: record.serializable === true,
      slotAssignment: record.slotAssignment === 'manual' ? 'manual' : 'named',
    });
    var children = record.root!.childNodes;
    for (var index = 0; index < children.length; index++) {
      root.appendChild(children[index]!.cloneNode(true));
    }
  }
  if (
    original === null ||
    typeof original !== 'object' ||
    copy === null ||
    typeof copy !== 'object'
  ) {
    return;
  }
  var originalEl = original as ShadowElement;
  if (
    originalEl.nodeType === 1 &&
    originalEl.localName === 'template' &&
    originalEl.namespaceURI === 'http://www.w3.org/1999/xhtml'
  ) {
    if (originalEl.content && copyEl.content) {
      cloneShadows(originalEl.content, copyEl.content);
    }
    return;
  }
  var originalChildren = originalEl.childNodes;
  var copyChildren = copyEl.childNodes;
  if (originalChildren === undefined || copyChildren === undefined) {
    return;
  }
  var count = Math.min(originalChildren.length, copyChildren.length);
  for (var child = 0; child < count; child++) {
    cloneShadows(originalChildren[child], copyChildren[child]);
  }
}

export function installElementHooks(): void {
  Object.defineProperty(Node.prototype, 'isConnected', {
    get: function (this: ShadowElement) {
      var node: ShadowElement | null | undefined = this;
      for (;;) {
        if (node === null || node === undefined) {
          return false;
        }
        var record = rootRecord(node);
        if (record !== undefined) {
          node = record.host;
          continue;
        }
        var parent: ShadowElement | null | undefined = node.parentNode;
        if (parent === null || parent === undefined) {
          return node.nodeType === 9;
        }
        node = parent;
      }
    },
    configurable: true,
  });

  (zipHost as unknown as { __zipShadowHost: unknown }).__zipShadowHost = function (node: unknown) {
    var record = rootRecord(node);
    return record === undefined ? null : record.host;
  };

  // The shadow root of a host, open or closed, for the post-connection walk.
  (zipHost as unknown as { __zipShadowRootOf: unknown }).__zipShadowRootOf = function (
    node: unknown,
  ) {
    var record = hostRecord(node);
    return record === undefined ? null : record.root;
  };

  (zipHost as unknown as { __zipCloneShadow: unknown }).__zipCloneShadow = function (
    original: unknown,
    copy: unknown,
  ) {
    cloneShadows(original, copy);
  };

  ShadowRoot.prototype.getElementById = function (this: ShadowElement, id: unknown) {
    recordOf(this);
    var wanted = String(id);
    if (wanted === '') {
      return null;
    }
    var all = this.querySelectorAll('*');
    for (var index = 0; index < all.length; index++) {
      var item = all[index]!;
      if (item.getAttribute('id') === wanted) {
        return item;
      }
    }
    return null;
  };

  // HTMLTemplateElement's declarative shadow root attributes. A parsed element
  // keeps `Element.prototype`, so the accessors also sit there and answer only
  // for a template in the HTML namespace.
  if (Object.prototype.hasOwnProperty.call(Element.prototype, 'getHTML') === false) {
    Object.defineProperty(Element.prototype, 'getHTML', {
      value: function getHTML(this: ShadowElement, options: unknown) {
        if (!this || this.nodeType !== 1) {
          throw new TypeError('Illegal invocation');
        }
        var view = getHTMLOptions(options);
        var record = hostRecord(this);
        var prefix = rootIncluded(record, view) ? serializeShadowTemplate(record!.root!, view) : '';
        return prefix + serializeShadowChildren(this, view);
      },
      writable: true,
      enumerable: true,
      configurable: true,
    });
  }
  Object.defineProperty(ShadowRoot.prototype, 'getHTML', {
    value: function getHTML(this: ShadowElement, options: unknown) {
      recordOf(this);
      var view = getHTMLOptions(options);
      return serializeShadowChildren(this, view);
    },
    writable: true,
    enumerable: true,
    configurable: true,
  });
}
