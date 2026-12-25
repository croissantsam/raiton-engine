import { host as zipHost } from 'zip:host';
import type { NodeRecord } from './types';
import { Element } from './constructors';
import { DOMException } from './dom-exception';
import { requireArguments, documentOf } from './helpers';

export function installElement(): void {
  // The position of an `insertAdjacent` call, checked before anything else.
  function adjacentPosition(position: unknown): string {
    var where = String(position).toLowerCase();
    if (
      where !== 'beforebegin' &&
      where !== 'afterbegin' &&
      where !== 'beforeend' &&
      where !== 'afterend'
    ) {
      throw new (DOMException as unknown as new (message: string, name: string) => Error)(
        "The value provided ('" +
          position +
          "') is not one of 'beforeBegin', " +
          "'afterBegin', 'beforeEnd', or 'afterEnd'.",
        'SyntaxError',
      );
    }
    return where;
  }

  // Inserts `node` at one of the four positions around `context`. An element
  // with no parent has nowhere to insert, so the call inserts nothing.
  function insertAdjacentNode(
    context: NodeRecord,
    where: string,
    node: NodeRecord,
  ): NodeRecord | null {
    var parent: NodeRecord | null | undefined;
    var reference: NodeRecord | null | undefined;
    if (where === 'beforebegin' || where === 'afterend') {
      parent = context.parentNode;
      if (parent === null || parent === undefined) {
        return null;
      }
      reference = where === 'beforebegin' ? context : context.nextSibling;
    } else {
      parent = context;
      reference = where === 'afterbegin' ? context.firstChild : null;
    }
    // The pre-insertion checks still apply, so a document parent refuses a
    // second element or a text node with a HierarchyRequestError.
    parent!.insertBefore(node, reference as NodeRecord | null);
    return node;
  }

  var elementMethods = {
    matches: function (this: NodeRecord, selector: unknown) {
      requireArguments('matches', 1, arguments.length);
      return zipHost.__zipMatches(this, String(selector)) === true;
    },
    insertAdjacentElement: function (this: NodeRecord, position: unknown, element: unknown) {
      requireArguments('insertAdjacentElement', 2, arguments.length);
      var where = adjacentPosition(position);
      if (!(element instanceof Element)) {
        throw new TypeError(
          "Failed to execute 'insertAdjacentElement': The provided value is " +
            "not of type 'Element'.",
        );
      }
      return insertAdjacentNode(this, where, element as NodeRecord);
    },
    insertAdjacentText: function (this: NodeRecord, position: unknown, data: unknown) {
      requireArguments('insertAdjacentText', 2, arguments.length);
      var where = adjacentPosition(position);
      insertAdjacentNode(this, where, documentOf(this).createTextNode(String(data)));
    },
    closest: function (this: NodeRecord, selector: unknown) {
      requireArguments('closest', 1, arguments.length);
      var found = zipHost.__zipClosest(this, String(selector));
      return found === undefined ? null : found;
    },
  };
  Object.defineProperty(Element.prototype, 'matches', {
    value: elementMethods.matches,
    writable: true,
    configurable: true,
  });
  Object.defineProperty(Element.prototype, 'webkitMatchesSelector', {
    value: elementMethods.matches,
    writable: true,
    configurable: true,
  });
  Object.defineProperty(Element.prototype, 'closest', {
    value: elementMethods.closest,
    writable: true,
    configurable: true,
  });
  ['insertAdjacentElement', 'insertAdjacentText'].forEach(function (name: string) {
    Object.defineProperty(Element.prototype, name, {
      value: (elementMethods as Record<string, unknown>)[name],
      writable: true,
      configurable: true,
    });
  });
}
