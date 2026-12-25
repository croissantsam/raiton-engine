import { host as zipHost } from 'zip:host';
import type { NodeRecord } from './types';
import { Node, Element } from './constructors';
import { convertNodes, nextNotIn, collectNodes, insertNodes, xmlOwner } from './helpers';

export function installNodeMutation(): void {
  Object.defineProperty(Node.prototype, 'before', {
    value: function (this: NodeRecord) {
      var parent = this.parentNode;
      if (!parent) {
        return;
      }
      var nodes = convertNodes(this, arguments);
      var reference = nodes.indexOf(this) === -1 ? this : nextNotIn(this, nodes);
      insertNodes(parent, nodes, reference);
    },
    writable: true,
    configurable: true,
  });

  Object.defineProperty(Node.prototype, 'after', {
    value: function (this: NodeRecord) {
      var parent = this.parentNode;
      if (!parent) {
        return;
      }
      var nodes = convertNodes(this, arguments);
      insertNodes(parent, nodes, nextNotIn(this, nodes));
    },
    writable: true,
    configurable: true,
  });

  Object.defineProperty(Node.prototype, 'replaceWith', {
    value: function (this: NodeRecord) {
      var parent = this.parentNode;
      if (!parent) {
        return;
      }
      var nodes = convertNodes(this, arguments);
      var reference = nextNotIn(this, nodes);
      if (nodes.indexOf(this) === -1) {
        parent.removeChild(this);
      }
      insertNodes(parent, nodes, reference);
    },
    writable: true,
    configurable: true,
  });

  Object.defineProperty(Element.prototype, 'innerHTML', {
    get: function (this: NodeRecord) {
      return zipHost.__zipInnerHTML(this, xmlOwner(this));
    },
    set: function (this: NodeRecord, value: unknown) {
      zipHost.__zipSetInnerHTML(this, value === null ? '' : String(value), xmlOwner(this));
    },
    configurable: true,
  });

  Object.defineProperty(Element.prototype, 'outerHTML', {
    get: function (this: NodeRecord) {
      return zipHost.__zipOuterHTML(this, xmlOwner(this));
    },
    set: function (this: NodeRecord, value: unknown) {
      zipHost.__zipSetOuterHTML(this, value === null ? '' : String(value));
    },
    configurable: true,
  });
}
