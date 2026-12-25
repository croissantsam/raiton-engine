import { host as zipHost } from 'zip:host';
import type { DocumentHostLike, DocumentHostNode } from './types';
import { documentBaseURL } from './document-url';

export function installDocumentHost(): void {
  function documentOf(node: DocumentHostNode): DocumentHostNode | null {
    if (node.nodeType === 9) {
      return null;
    }
    // Ownership follows the root of the tree, or the template-contents
    // fragment that holds the node. The creator or `adoptNode` notes that
    // owner on the root, so a child follows the root and not its own creator.
    var current = node;
    while (current !== null && current !== undefined) {
      if (current.__zipIsTemplateContents === true) {
        break;
      }
      var parent = current.parentNode;
      if (parent === null || parent === undefined) {
        break;
      }
      current = parent;
    }
    if (current !== null && current !== undefined && current.nodeType === 9) {
      return zipHost.__zipDocumentObject(current) as DocumentHostNode;
    }
    var owner = (current === null || current === undefined ? undefined : current.__zipOwner) as
      | DocumentHostNode
      | undefined;
    if (owner === undefined) {
      owner = node.__zipOwner as DocumentHostNode | undefined;
    }
    return owner === undefined ? (globalThis.document as unknown as DocumentHostNode) : owner;
  }

  Object.defineProperty(Node.prototype, 'ownerDocument', {
    get: function (this: DocumentHostNode) {
      return documentOf(this);
    },
    configurable: true,
  });

  Object.defineProperty(Node.prototype, 'baseURI', {
    get: function (this: DocumentHostNode & DocumentHostLike) {
      var document = (this.nodeType === 9 ? this : this.ownerDocument) as
        | DocumentHostLike
        | null
        | undefined;
      return !document ? null : documentBaseURL(document);
    },
    configurable: true,
  });
}
