// `NodeFilter` and `TreeWalker` for page scripts.
//
// The traversal algorithms stay in JavaScript because they only read the
// `Node` surface of the wrappers: the parent, child and sibling links. The
// document stays private to the realm session, so a walker holds wrapper
// objects and never a raw node identifier.
import { host as zipHost } from 'zip:host';

(function () {
  'use strict';

  interface TraversalNode {
    nodeType: number;
    nodeName: string;
    parentNode: TraversalNode | null;
    firstChild: TraversalNode | null;
    lastChild: TraversalNode | null;
    nextSibling: TraversalNode | null;
    previousSibling: TraversalNode | null;
  }

  interface Walker {
    __root: TraversalNode;
    __current: TraversalNode;
    __active: boolean;
    __whatToShow: number;
    __filter: unknown;
  }

  interface TraversalHost {
    __zipRealmGlobalOf?: (object: unknown) => unknown;
    __zipCreateTreeWalker?: (root: unknown, whatToShow: unknown, filter: unknown) => Walker;
    __zipFactoryDispatcher?: (
      name: string,
      fallback: (...args: unknown[]) => unknown,
    ) => (...args: unknown[]) => unknown;
  }

  var host = zipHost as unknown as TraversalHost;

  // A callback interface object has no `prototype` own property, and `new`
  // throws: an arrow function has no `prototype` and is not a constructor.
  var NodeFilter = () => {
    throw new TypeError('Illegal constructor');
  };
  var FILTER: Record<string, number> = {
    FILTER_ACCEPT: 1,
    FILTER_REJECT: 2,
    FILTER_SKIP: 3,
    SHOW_ALL: 0xffffffff,
    SHOW_ELEMENT: 0x1,
    SHOW_ATTRIBUTE: 0x2,
    SHOW_TEXT: 0x4,
    SHOW_CDATA_SECTION: 0x8,
    SHOW_ENTITY_REFERENCE: 0x10,
    SHOW_ENTITY: 0x20,
    SHOW_PROCESSING_INSTRUCTION: 0x40,
    SHOW_COMMENT: 0x80,
    SHOW_DOCUMENT: 0x100,
    SHOW_DOCUMENT_TYPE: 0x200,
    SHOW_DOCUMENT_FRAGMENT: 0x400,
    SHOW_NOTATION: 0x800,
  };
  Object.keys(FILTER).forEach(function (name) {
    Object.defineProperty(NodeFilter, name, {
      value: FILTER[name],
      writable: false,
      enumerable: true,
      configurable: false,
    });
  });

  // A node may come from another realm, whose `Node` is another function: the
  // standard asks for a node, not for one of this realm.
  function isNode(value: unknown): value is TraversalNode {
    return (
      value !== null &&
      typeof value === 'object' &&
      typeof (value as { nodeType?: unknown }).nodeType === 'number' &&
      typeof (value as { nodeName?: unknown }).nodeName === 'string'
    );
  }

  function TreeWalker() {
    throw new TypeError('Illegal constructor');
  }
  Object.defineProperty(TreeWalker.prototype, Symbol.toStringTag, {
    value: 'TreeWalker',
    configurable: true,
  });
  TreeWalker.prototype.toString = function () {
    return '[object TreeWalker]';
  };

  function toUnsignedLong(value: unknown): number {
    var number = Number(value);
    if (!isFinite(number)) {
      return 0;
    }
    number = Math.trunc(number) % 4294967296;
    return number < 0 ? number + 4294967296 : number;
  }

  function filterNode(walker: Walker, node: TraversalNode): number {
    if (walker.__active) {
      throw new DOMException('The filter is already active.', 'InvalidStateError');
    }
    var bit = node.nodeType - 1;
    if (bit < 0 || (walker.__whatToShow & Math.pow(2, bit)) === 0) {
      return FILTER['FILTER_SKIP']!;
    }
    var filter = walker.__filter;
    if (filter === null) {
      return FILTER['FILTER_ACCEPT']!;
    }
    walker.__active = true;
    try {
      var result;
      try {
        var raw = typeof filter === 'function';
        var callable = raw
          ? (filter as (...args: unknown[]) => unknown)
          : (filter as { acceptNode?: unknown }).acceptNode;
        if (typeof callable !== 'function') {
          throw (
            realmTypeError(filter, 'The filter is not a function.') ||
            new TypeError('The filter is not a function.')
          );
        }
        // A raw function filter runs with no receiver; an object filter runs
        // its `acceptNode` on itself.
        result = (callable as (...args: unknown[]) => unknown).call(raw ? undefined : filter, node);
      } catch (error) {
        // A filter of another realm gets a TypeError of its own realm, as the
        // callback interface of the standard says.
        if (
          error !== null &&
          typeof error === 'object' &&
          (error as { name?: unknown }).name === 'TypeError'
        ) {
          throw realmTypeError(filter, String((error as { message?: unknown }).message)) || error;
        }
        throw error;
      }
      return Number(result);
    } finally {
      walker.__active = false;
    }
  }

  // Builds a TypeError in the realm of `object`, so a filter of another realm
  // sees the error of its own realm.
  function realmTypeError(object: unknown, message: string): Error | null {
    if (typeof host.__zipRealmGlobalOf === 'function') {
      try {
        var realm = host.__zipRealmGlobalOf(object) as
          | { TypeError?: new (message: string) => Error }
          | null
          | undefined;
        if (realm !== null && realm !== undefined && typeof realm.TypeError === 'function') {
          return new realm.TypeError(message);
        }
      } catch (ignored) {}
    }
    try {
      var target = object as {
        constructor: {
          constructor: (source: string) => () => new (message: string) => Error;
        };
      };
      var realmFunction = target.constructor.constructor;
      var RealmTypeError = realmFunction('return TypeError')();
      return new RealmTypeError(message);
    } catch (error) {
      return null;
    }
  }

  function traverseChildren(walker: Walker, first: boolean): TraversalNode | null {
    var node: TraversalNode | null = walker.__current;
    node = first ? node.firstChild : node.lastChild;
    while (node !== null) {
      var result = filterNode(walker, node);
      if (result === FILTER['FILTER_ACCEPT']) {
        walker.__current = node;
        return node;
      }
      if (result === FILTER['FILTER_SKIP']) {
        var child = first ? node.firstChild : node.lastChild;
        if (child !== null) {
          node = child;
          continue;
        }
      }
      while (node !== null) {
        var sibling = first ? node.nextSibling : node.previousSibling;
        if (sibling !== null) {
          node = sibling;
          break;
        }
        var parent: TraversalNode | null = node.parentNode;
        if (parent === null || parent === walker.__root || parent === walker.__current) {
          return null;
        }
        node = parent;
      }
    }
    return null;
  }

  function traverseSiblings(walker: Walker, next: boolean): TraversalNode | null {
    var node = walker.__current;
    if (node === walker.__root) {
      return null;
    }
    while (true) {
      var sibling: TraversalNode | null = next ? node.nextSibling : node.previousSibling;
      while (sibling !== null) {
        node = sibling;
        var result = filterNode(walker, node);
        if (result === FILTER['FILTER_ACCEPT']) {
          walker.__current = node;
          return node;
        }
        sibling = next ? node.firstChild : node.lastChild;
        if (sibling === null || result === FILTER['FILTER_REJECT']) {
          sibling = next ? node.nextSibling : node.previousSibling;
        }
      }
      var parent: TraversalNode | null = node.parentNode;
      if (parent === null || parent === walker.__root) {
        return null;
      }
      node = parent;
      if (filterNode(walker, node) === FILTER['FILTER_ACCEPT']) {
        return null;
      }
    }
  }

  function previousNode(walker: Walker): TraversalNode | null {
    var node = walker.__current;
    while (node !== walker.__root) {
      var sibling: TraversalNode | null = node.previousSibling;
      while (sibling !== null) {
        node = sibling;
        var result = filterNode(walker, node);
        while (result !== FILTER['FILTER_REJECT'] && node.firstChild !== null) {
          node = node.firstChild;
          result = filterNode(walker, node);
        }
        if (result === FILTER['FILTER_ACCEPT']) {
          walker.__current = node;
          return node;
        }
        sibling = node.previousSibling;
      }
      var parent: TraversalNode | null = node.parentNode;
      if (node === walker.__root || parent === null) {
        return null;
      }
      node = parent;
      if (filterNode(walker, node) === FILTER['FILTER_ACCEPT']) {
        walker.__current = node;
        return node;
      }
    }
    return null;
  }

  function nextNode(walker: Walker): TraversalNode | null {
    var node = walker.__current;
    var result = FILTER['FILTER_ACCEPT']!;
    while (true) {
      while (result !== FILTER['FILTER_REJECT'] && node.firstChild !== null) {
        node = node.firstChild;
        result = filterNode(walker, node);
        if (result === FILTER['FILTER_ACCEPT']) {
          walker.__current = node;
          return node;
        }
      }
      var sibling: TraversalNode | null = null;
      var temporary: TraversalNode | null = node;
      while (temporary !== null) {
        if (temporary === walker.__root) {
          return null;
        }
        sibling = temporary.nextSibling;
        if (sibling !== null) {
          node = sibling;
          break;
        }
        temporary = temporary.parentNode;
      }
      if (sibling === null) {
        return null;
      }
      result = filterNode(walker, node);
      if (result === FILTER['FILTER_ACCEPT']) {
        walker.__current = node;
        return node;
      }
    }
  }

  Object.defineProperty(TreeWalker.prototype, 'root', {
    get: function (this: Walker) {
      return this.__root;
    },
    configurable: true,
  });
  Object.defineProperty(TreeWalker.prototype, 'whatToShow', {
    get: function (this: Walker) {
      return this.__whatToShow;
    },
    configurable: true,
  });
  Object.defineProperty(TreeWalker.prototype, 'filter', {
    get: function (this: Walker) {
      return this.__filter;
    },
    configurable: true,
  });
  Object.defineProperty(TreeWalker.prototype, 'currentNode', {
    get: function (this: Walker) {
      return this.__current;
    },
    set: function (this: Walker, value: unknown) {
      if (!isNode(value)) {
        throw new TypeError("Failed to set 'currentNode': The value must be a node.");
      }
      this.__current = value;
    },
    configurable: true,
  });

  var METHODS: Record<string, (this: Walker) => TraversalNode | null> = {
    parentNode: function (this: Walker) {
      var node: TraversalNode | null = this.__current;
      while (node !== null && node !== this.__root) {
        node = node.parentNode;
        if (node === null) {
          return null;
        }
        if (filterNode(this, node) === FILTER['FILTER_ACCEPT']) {
          this.__current = node;
          return node;
        }
      }
      return null;
    },
    firstChild: function (this: Walker) {
      return traverseChildren(this, true);
    },
    lastChild: function (this: Walker) {
      return traverseChildren(this, false);
    },
    nextSibling: function (this: Walker) {
      return traverseSiblings(this, true);
    },
    previousSibling: function (this: Walker) {
      return traverseSiblings(this, false);
    },
    previousNode: function (this: Walker) {
      return previousNode(this);
    },
    nextNode: function (this: Walker) {
      return nextNode(this);
    },
  };
  Object.keys(METHODS).forEach(function (name) {
    Object.defineProperty(TreeWalker.prototype, name, {
      value: METHODS[name],
      writable: true,
      configurable: true,
    });
  });

  host.__zipCreateTreeWalker = function (root: unknown, whatToShow: unknown, filter: unknown) {
    if (!isNode(root)) {
      throw new TypeError(
        "Failed to execute 'createTreeWalker' on 'Document': The root must be a node.",
      );
    }
    var walker = Object.create(TreeWalker.prototype) as Walker;
    walker.__root = root;
    walker.__current = root;
    walker.__active = false;
    walker.__whatToShow = whatToShow === undefined ? 0xffffffff : toUnsignedLong(whatToShow);
    walker.__filter = filter === undefined ? null : filter;
    return walker;
  };

  // A factory installed on a prototype sends foreign-realm receivers to the
  // own factory of their document, so the result belongs to their realm.
  host.__zipFactoryDispatcher = function (name: string, fallback: (...args: unknown[]) => unknown) {
    var dispatcher = function (this: unknown) {
      var own = Object.getOwnPropertyDescriptor(this as object, name);
      if (own && typeof own.value === 'function' && own.value !== dispatcher) {
        return (own.value as (...args: unknown[]) => unknown).apply(
          this,
          arguments as unknown as unknown[],
        );
      }
      return fallback.apply(this, arguments as unknown as unknown[]);
    };
    try {
      Object.defineProperty(dispatcher, 'name', { value: name, configurable: true });
    } catch (error) {}
    return dispatcher;
  };

  (globalThis as unknown as Record<string, unknown>)['NodeFilter'] = NodeFilter;
  (globalThis as unknown as Record<string, unknown>)['TreeWalker'] = TreeWalker;
})();
