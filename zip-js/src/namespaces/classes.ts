import { host as zipHost } from 'zip:host';
(function () {
  'use strict';

  interface NamespaceNode {
    nodeType: number;
    ownerElement?: NamespaceNode | null;
  }

  function element(value: unknown): NamespaceNode {
    if (value === null || typeof value !== 'object' || (value as NamespaceNode).nodeType !== 1) {
      throw new TypeError('The value must be an element.');
    }
    return value as NamespaceNode;
  }
  function ns(value: unknown): string {
    if (value === null || value === undefined) {
      return '';
    }
    return String(value);
  }

  var setAttributeNS = zipHost.__zipSetAttributeNS;
  var getAttributeNS = zipHost.__zipGetAttributeNS;
  var removeAttributeNS = zipHost.__zipRemoveAttributeNS;
  var hasAttributeNS = zipHost.__zipHasAttributeNS;
  var lookupNamespaceURI = zipHost.__zipLookupNamespaceURI;
  var lookupPrefix = zipHost.__zipLookupPrefix;
  var isDefaultNamespace = zipHost.__zipIsDefaultNamespace;

  function define(target: object, name: string, value: unknown): void {
    Object.defineProperty(target, name, {
      value: value,
      writable: true,
      configurable: true,
    });
  }

  define(
    Element.prototype,
    'setAttributeNS',
    function (
      this: Element,
      namespace: string | null | undefined,
      qualifiedName: unknown,
      value: unknown,
    ): void {
      setAttributeNS(element(this), ns(namespace), String(qualifiedName), String(value));
    },
  );
  define(
    Element.prototype,
    'getAttributeNS',
    function (this: Element, namespace: string | null | undefined, localName: unknown): unknown {
      return getAttributeNS(element(this), ns(namespace), String(localName));
    },
  );
  define(
    Element.prototype,
    'removeAttributeNS',
    function (this: Element, namespace: string | null | undefined, localName: unknown): void {
      removeAttributeNS(element(this), ns(namespace), String(localName));
    },
  );
  define(
    Element.prototype,
    'hasAttributeNS',
    function (this: Element, namespace: string | null | undefined, localName: unknown): boolean {
      return hasAttributeNS(element(this), ns(namespace), String(localName)) as boolean;
    },
  );
  define(
    Element.prototype,
    'getAttributeNodeNS',
    function (
      this: Element,
      namespace: string | null | undefined,
      localName: unknown,
    ): NamespaceNode | null {
      var node = element(this);
      var uri = ns(namespace);
      var local = String(localName);
      if (getAttributeNS(node, uri, local) === null) {
        return null;
      }
      var build = zipHost.__zipAttributeNodeNS;
      return build === undefined ? null : (build(node, uri, local) as NamespaceNode | null);
    },
  );

  define(
    Node.prototype,
    'lookupNamespaceURI',
    function (this: Node, prefix: string | null | undefined): unknown {
      var node: NamespaceNode = this;
      // An attribute is not in the tree, so the walk starts at its element. A
      // detached attribute (`ownerElement` null) has no tree and names nothing.
      if (node !== null && typeof node === 'object' && node.nodeType === 2) {
        node = node.ownerElement as NamespaceNode;
        if (node === null || node === undefined) {
          return null;
        }
      }
      return lookupNamespaceURI(
        node,
        prefix === null || prefix === undefined ? null : String(prefix),
      );
    },
  );
  define(
    Node.prototype,
    'lookupPrefix',
    function (this: Node, namespace: string | null | undefined): unknown {
      return lookupPrefix(this, ns(namespace));
    },
  );
  define(
    Node.prototype,
    'isDefaultNamespace',
    function (this: Node, namespace: string | null | undefined): unknown {
      return isDefaultNamespace(this, ns(namespace));
    },
  );
})();
