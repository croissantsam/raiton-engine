// The `textContent` setter and `wholeText` getter of the node surface.
//
// The accessors stay in JavaScript because a V8 accessor callback sees only the
// object that holds the accessor, and `textContent` lives on `Node.prototype`,
// above the receiver it must read. The getter of `textContent` is the one the
// bindings classes installed, which already reads the receiver; this adds the
// setter next to it.
import { host as zipHost } from 'zip:host';

(function () {
  'use strict';

  interface TextHost {
    __zipSetTextContent: (target: unknown, text: string | null) => void;
    __zipWholeText: (target: unknown) => string;
    __zipPrototypes?: { text?: object };
  }

  var host = zipHost as unknown as TextHost;

  var descriptor = Object.getOwnPropertyDescriptor(Node.prototype, 'textContent');
  // The setter takes `null` and `undefined` for the empty string, as the
  // nullable DOMString of the standard says, so neither writes the text
  // "null" or "undefined" into a node.
  var textContentDescriptor: PropertyDescriptor = {
    set: function (this: unknown, value: unknown): void {
      var empty = value === null || value === undefined;
      host.__zipSetTextContent(this, empty ? null : String(value));
    },
    configurable: true,
  };
  if (descriptor !== undefined && descriptor.get !== undefined) {
    textContentDescriptor.get = descriptor.get;
  }
  Object.defineProperty(Node.prototype, 'textContent', textContentDescriptor);

  // A suite case reads `insertBefore.length` to decide how many arguments to
  // pass, so the tree methods must report their WebIDL arity. `frame` wraps the
  // tree methods of an element and of a fragment, so the wrapper needs the
  // number too.
  var holders: object[] = [Node.prototype, Element.prototype, DocumentFragment.prototype];
  (
    [
      ['appendChild', 1],
      ['removeChild', 1],
      ['insertBefore', 2],
      ['replaceChild', 2],
    ] as const
  ).forEach(function (pair) {
    holders.forEach(function (holder) {
      var method = (holder as Record<string, unknown>)[pair[0]];
      if (typeof method === 'function') {
        Object.defineProperty(method, 'length', {
          value: pair[1],
          configurable: true,
        });
      }
    });
  });

  var prototypes = host.__zipPrototypes;
  var text = prototypes === undefined ? undefined : prototypes.text;
  if (text !== undefined) {
    Object.defineProperty(text, 'wholeText', {
      get: function (this: unknown): string {
        return host.__zipWholeText(this);
      },
      configurable: true,
    });
  }
})();
