import { host as zipHost } from 'zip:host';
import { windowState } from '../../../shared/window-state';
import type { AttributeRow, AttrLike } from './types';
import { ATTR_BRAND, STATE, XHTML_NS, checkNewAttributeName, requireElement } from './state';
import { Attr } from './attr';
import { NamedNodeMap } from './named-node-map';
import { attributeFor } from './attributes';

export function installBridges(): void {
  (globalThis as unknown as { Attr: unknown }).Attr = Attr;
  (globalThis as unknown as { NamedNodeMap: unknown }).NamedNodeMap = NamedNodeMap;
  // Returns the `Attr` of the stored attribute with `namespace` and `local`,
  // or null. The local name compares exactly, because a namespaced attribute
  // keeps its case.

  (zipHost as unknown as { __zipAttributeNodeNS: unknown }).__zipAttributeNodeNS = function (
    element: Element,
    namespace: unknown,
    local: unknown,
  ) {
    var rows = requireElement(element);
    var wanted =
      namespace === null || namespace === undefined || namespace === '' ? null : String(namespace);
    for (var index = 0; index < rows.length; index++) {
      var row = rows[index]!;
      var stored = row[4] === '' ? null : row[4];
      if (row[1] === String(local) && stored === wanted) {
        return attributeFor(element, row);
      }
    }
    return null;
  };

  // An HTML document without its own element is still an HTML document: the
  // content type says so, and `inHtmlDocument` reads the tree, which is empty.
  function isHtmlDocument(doc: unknown): boolean {
    if (doc === null || doc === undefined) {
      return false;
    }
    var value = doc as { nodeType?: unknown; contentType?: unknown };
    return value.nodeType === 9 && value.contentType === 'text/html';
  }

  function documentOfCall(receiver: unknown): Document {
    if (
      receiver !== null &&
      receiver !== undefined &&
      (receiver as { nodeType?: unknown }).nodeType === 9
    ) {
      return receiver as Document;
    }
    return globalThis.document;
  }

  function detached(info: {
    localName: string | null | undefined;
    prefix: string | null | undefined;
    namespaceURI: string | null | undefined;
  }): AttrLike {
    var attr = Object.create(Attr.prototype) as AttrLike;
    STATE.set(attr, {
      element: null,
      name:
        info.prefix === null ? String(info.localName) : info.prefix + ':' + String(info.localName),
      value: '',
      localName: info.localName,
      prefix: info.prefix,
      namespaceURI: info.namespaceURI,
    });
    ATTR_BRAND.add(attr);
    return attr;
  }

  // `createAttribute` takes the name as it stands: it splits nothing and
  // applies no namespace rule, so `:` stays a local name.
  (zipHost as unknown as { __zipCreateAttribute: unknown }).__zipCreateAttribute = function (
    this: unknown,
    name: unknown,
  ) {
    var qualified = checkNewAttributeName(name);
    if (isHtmlDocument(documentOfCall(this))) {
      qualified = qualified.toLowerCase();
    }
    return detached({ localName: qualified, prefix: null, namespaceURI: null });
  };

  // A qualified name is checked against its namespace before the parts are
  // stored, so a bad name or a prefix without a namespace throws here.
  (zipHost as unknown as { __zipCreateAttributeNS: unknown }).__zipCreateAttributeNS = function (
    this: unknown,
    namespace: unknown,
    qualifiedName: unknown,
  ) {
    var uri = namespace === null || namespace === undefined ? '' : String(namespace);
    var document_ = documentOfCall(this);
    var parts = zipHost.__zipQualifiedNameParts(uri, String(qualifiedName)) as unknown as [
      string,
      string | null,
      string | null,
    ];
    var local = parts[0];
    var prefix = parts[1];
    var nameNamespace = parts[2];
    if (prefix === null && nameNamespace === XHTML_NS && isHtmlDocument(document_)) {
      local = local.toLowerCase();
    }
    return detached({ localName: local, prefix: prefix, namespaceURI: nameNamespace });
  };

  // `document.importNode` refuses an attribute, because an attribute has no
  // identifier in the store. Its copy is a clone of the attribute.
  (zipHost as unknown as { __zipWrapImportNode: unknown }).__zipWrapImportNode =
    function (document_: {
      importNode: (this: unknown, node: unknown, options?: unknown) => unknown;
    }) {
      var host = document_.importNode;
      document_.importNode = function importNode(this: unknown, node: unknown, options?: unknown) {
        if (node !== null && typeof node === 'object' && ATTR_BRAND.has(node)) {
          return (node as { cloneNode(): unknown }).cloneNode();
        }
        return host.call(this, node, options);
      };
    };

  // An attribute is a node outside the tree, so a tree write refuses it with
  // `HierarchyRequestError` instead of calling it no node at all.
  (zipHost as unknown as { __zipIsAttribute: unknown }).__zipIsAttribute = function (
    value: unknown,
  ) {
    return value !== null && typeof value === 'object' && ATTR_BRAND.has(value);
  };
  windowState(globalThis)['attributeFor'] = function (
    element: Element,
    row: AttributeRow,
    delegated?: boolean,
  ) {
    return attributeFor(element, row, delegated);
  };
}
