import { host as zipHost } from 'zip:host';
import {
  Node,
  CharacterData,
  Element,
  Comment,
  Text,
  DocumentFragment,
  CDATASection,
} from './constructors';
import type { NodeRecord } from './types';

export function installPrototypes(): void {
  CharacterData.prototype = Object.create(Node.prototype);
  Object.defineProperty(CharacterData.prototype, 'constructor', {
    value: CharacterData,
    writable: true,
    configurable: true,
  });
  DocumentFragment.prototype = Object.create(Node.prototype);
  Object.defineProperty(DocumentFragment.prototype, 'constructor', {
    value: DocumentFragment,
    writable: true,
    configurable: true,
  });
  // Every interface prototype carries its own name, so `Object.prototype`
  // `toString` and `assert_class_string` read the interface of a node.
  Object.defineProperty(Node.prototype, Symbol.toStringTag, {
    value: 'Node',
    configurable: true,
  });
  Object.defineProperty(CharacterData.prototype, Symbol.toStringTag, {
    value: 'CharacterData',
    configurable: true,
  });
  Object.defineProperty(DocumentFragment.prototype, Symbol.toStringTag, {
    value: 'DocumentFragment',
    configurable: true,
  });

  // `NonElementParentNode.getElementById`: a fragment looks for the `id`
  // attribute in tree order, and an empty name finds nothing. A shadow root
  // inherits the method, because it is a fragment.
  function elementByIdIn(root: NodeRecord, id: string): NodeRecord | null {
    if (id === '') {
      return null;
    }
    var node = root.firstChild;
    while (node !== null) {
      if (node.nodeType === 1) {
        var found =
          typeof node.getAttributeNS === 'function'
            ? node.getAttributeNS!(null, 'id')
            : node.getAttribute!('id');
        if (found === id) {
          return node;
        }
      }
      if (node.firstChild !== null) {
        node = node.firstChild;
        continue;
      }
      while (node !== null && node !== root && node.nextSibling === null) {
        node = node.parentNode;
      }
      node = node === null || node === root ? null : node.nextSibling;
    }
    return null;
  }

  Object.defineProperty(DocumentFragment.prototype, 'getElementById', {
    value: function getElementById(id: unknown) {
      if (arguments.length < 1) {
        throw new TypeError("Failed to execute 'getElementById': 1 argument required.");
      }
      return elementByIdIn(this, String(id));
    },
    writable: true,
    enumerable: true,
    configurable: true,
  });
  Element.prototype = Object.create(Node.prototype);
  Object.defineProperty(Element.prototype, 'constructor', {
    value: Element,
    writable: true,
    configurable: true,
  });
  // A parsed element keeps `Element.prototype`, so its class string asks the
  // interface of its local name. An element the creators adopted has the
  // interface prototype, whose own tag wins over this getter.
  Object.defineProperty(Element.prototype, Symbol.toStringTag, {
    get: function () {
      if (this === null || typeof this !== 'object') return 'Element';
      if (
        this.namespaceURI !== 'http://www.w3.org/1999/xhtml' &&
        this.namespaceURI !== 'http://www.w3.org/2000/svg'
      )
        return 'Element';
      var lookup = zipHost.__zipElementInterfaceConstructor;
      if (typeof lookup !== 'function') return 'Element';
      var found = (lookup as (value: unknown) => { name?: unknown } | null)(this);
      return found === null ? 'Element' : String(found.name);
    },
    configurable: true,
  });
  // The six child methods are unscopable, so a name in scope never hides them
  // inside a `with` block, as the DOM standard says. A case checks the table
  // and then calls the methods from an `onclick` attribute.
  var UNSCOPABLE = ['before', 'after', 'replaceWith', 'remove', 'prepend', 'append'];
  var unscopables = Object.create(null);
  for (var slot = 0; slot < UNSCOPABLE.length; slot++) {
    unscopables[UNSCOPABLE[slot]!] = true;
  }
  Object.defineProperty(Element.prototype, Symbol.unscopables, {
    value: Object.freeze(unscopables),
    configurable: true,
  });
  Comment.prototype = Object.create(CharacterData.prototype);
  Object.defineProperty(Comment.prototype, 'constructor', {
    value: Comment,
    writable: true,
    configurable: true,
  });
  Object.defineProperty(Comment.prototype, Symbol.toStringTag, {
    value: 'Comment',
    configurable: true,
  });
  Text.prototype = Object.create(CharacterData.prototype);
  Object.defineProperty(Text.prototype, 'constructor', {
    value: Text,
    writable: true,
    configurable: true,
  });
  Object.defineProperty(Text.prototype, Symbol.toStringTag, {
    value: 'Text',
    configurable: true,
  });
  // A CDATA section is character data with its own node type, and the standard
  // puts it below `Text`, so a section keeps `splitText` and the rest.
  CDATASection.prototype = Object.create(Text.prototype);
  Object.defineProperty(CDATASection.prototype, 'constructor', {
    value: CDATASection,
    writable: true,
    configurable: true,
  });
  Object.defineProperty(CDATASection.prototype, Symbol.toStringTag, {
    value: 'CDATASection',
    configurable: true,
  });
}
