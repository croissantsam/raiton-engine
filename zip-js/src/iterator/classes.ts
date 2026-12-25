import { host as zipHost } from 'zip:host';
(function () {
  'use strict';

  function NodeIterator() {
    throw new TypeError('Illegal constructor');
  }
  Object.defineProperty(NodeIterator.prototype, Symbol.toStringTag, {
    value: 'NodeIterator',
    configurable: true,
  });
  NodeIterator.prototype.toString = function () {
    return '[object NodeIterator]';
  };

  function toUnsignedLong(value: unknown) {
    var number = Number(value);
    if (!isFinite(number)) {
      return 0;
    }
    number = Math.trunc(number) % 4294967296;
    return number < 0 ? number + 4294967296 : number;
  }

  interface RealmGlobal {
    TypeError?: new (message: string) => Error;
    frameElement?: { isConnected?: boolean } | null;
  }

  interface TraversalNode {
    nodeType: number;
    parentNode: TraversalNode | null;
    firstChild: TraversalNode | null;
    lastChild: TraversalNode | null;
    nextSibling: TraversalNode | null;
    previousSibling: TraversalNode | null;
  }

  interface Pointer {
    node: TraversalNode;
    before: boolean;
  }

  type FilterFunction = (node: TraversalNode) => unknown;
  type FilterValue = FilterFunction | { acceptNode: FilterFunction };

  interface IteratorState {
    __root: TraversalNode;
    __reference: TraversalNode;
    __pointerBefore: boolean;
    __candidate: Pointer | null;
    __active: boolean;
    __whatToShow: number;
    __filter: FilterValue | null;
  }

  interface IteratorRef {
    deref(): IteratorState | undefined;
  }

  function realmGlobalOf(value: unknown): RealmGlobal {
    if (typeof zipHost.__zipRealmGlobalOf === 'function') {
      try {
        var global = zipHost.__zipRealmGlobalOf(value);
        if (global !== null && global !== undefined && typeof global === 'object') {
          return global as unknown as RealmGlobal;
        }
      } catch (ignored) {}
    }
    return globalThis as unknown as RealmGlobal;
  }

  function inRealm(error: unknown, realm: RealmGlobal): unknown {
    if (realm === null || realm === undefined || (realm as unknown) === globalThis) return error;
    if (!(error instanceof TypeError)) return error;
    try {
      if (error instanceof (realm.TypeError as new (message: string) => Error)) return error;
      return new (realm.TypeError as new (message: string) => Error)(
        String((error as { message?: unknown }).message),
      );
    } catch (ignored) {
      return error;
    }
  }

  function filterNode(iterator: IteratorState, node: TraversalNode): number {
    if (iterator.__active) {
      throw new DOMException('The filter is already active.', 'InvalidStateError');
    }
    var bit = node.nodeType - 1;
    if (bit < 0 || (iterator.__whatToShow & Math.pow(2, bit)) === 0) {
      return 3;
    }
    var filter = iterator.__filter;
    if (filter === null) {
      return 1;
    }
    // A filter of a document that is not fully active is not called: the
    // realm of a removed frame has no active browsing context.
    var realm = realmGlobalOf(filter);
    var callback: FilterFunction | undefined;
    try {
      callback =
        typeof filter === 'function'
          ? filter
          : (filter as { acceptNode: FilterFunction }).acceptNode;
    } catch (error) {
      throw inRealm(error, realm);
    }
    if (typeof callback !== 'function') {
      var TypeErrorOfRealm = realm.TypeError || TypeError;
      throw new TypeErrorOfRealm('The filter is not callable.');
    }
    try {
      var realmFrame = realm && realm.frameElement;
      if (realmFrame !== null && realmFrame !== undefined && realmFrame.isConnected === false) {
        throw new DOMException('The document is not fully active.', 'InvalidStateError');
      }
    } catch (error) {
      if (
        error !== null &&
        typeof error === 'object' &&
        (error as { name?: unknown }).name === 'InvalidStateError'
      ) {
        throw error;
      }
    }
    iterator.__active = true;
    try {
      var result: unknown;
      try {
        result =
          typeof filter === 'function'
            ? (filter as FilterFunction)(node)
            : (filter as { acceptNode: FilterFunction }).acceptNode(node);
      } catch (error) {
        throw inRealm(error, realm);
      }
      // The DOM standard accepts only `FILTER_ACCEPT`. A filter that returns
      // `false`, `0`, `undefined` or `FILTER_REJECT` skips the node; a
      // `NodeIterator` has no rejected subtree, so reject and skip are equal.
      return Number(result) === 1 ? 1 : 3;
    } finally {
      iterator.__active = false;
    }
  }

  function isInclusiveAncestor(ancestor: TraversalNode, node: TraversalNode): boolean {
    var current: TraversalNode | null | undefined = node;
    while (current !== null && current !== undefined) {
      if (current === ancestor) {
        return true;
      }
      current = current.parentNode;
    }
    return false;
  }

  function lastDescendant(node: TraversalNode): TraversalNode {
    var current = node;
    while (current.lastChild) {
      current = current.lastChild!;
    }
    return current;
  }

  function firstFollowing(node: TraversalNode, root: TraversalNode): TraversalNode | null {
    if (node.firstChild) {
      return node.firstChild;
    }
    var current: TraversalNode | null | undefined = node;
    while (current !== null && current !== root) {
      if (current.nextSibling) {
        return current.nextSibling;
      }
      current = current.parentNode;
    }
    return null;
  }

  function firstPreceding(node: TraversalNode, root: TraversalNode): TraversalNode | null {
    if (node === root) {
      return null;
    }
    if (node.previousSibling) {
      return lastDescendant(node.previousSibling!);
    }
    var parent = node.parentNode;
    if (parent === null || parent === undefined) {
      return null;
    }
    return parent === root ? root : parent;
  }

  function firstFollowingOutside(node: TraversalNode, root: TraversalNode): TraversalNode | null {
    var next = node.firstChild
      ? firstFollowing(lastDescendant(node), root)
      : firstFollowing(node, root);
    while (next !== null && isInclusiveAncestor(node, next)) {
      next = firstFollowing(next, root);
    }
    return next;
  }

  function firstPrecedingOutside(node: TraversalNode, root: TraversalNode): TraversalNode | null {
    var previous = firstPreceding(node, root);
    while (previous !== null && isInclusiveAncestor(node, previous)) {
      previous = firstPreceding(previous, root);
    }
    return previous;
  }

  function adjustPointer(
    pointer: Pointer,
    iterator: IteratorState,
    removed: TraversalNode,
  ): Pointer {
    if (
      !isInclusiveAncestor(removed, pointer.node) ||
      isInclusiveAncestor(removed, iterator.__root)
    ) {
      return pointer;
    }
    if (pointer.before) {
      var next = firstFollowingOutside(removed, iterator.__root);
      if (next !== null) {
        return { node: next, before: true };
      }
      var fallback =
        removed.previousSibling === null
          ? removed.parentNode
          : lastDescendant(removed.previousSibling!);
      return fallback === null || fallback === undefined
        ? pointer
        : { node: fallback, before: false };
    }
    var previous = firstPrecedingOutside(removed, iterator.__root);
    if (previous !== null) {
      return { node: previous, before: false };
    }
    return removed.parentNode === null || removed.parentNode === undefined
      ? pointer
      : { node: removed.parentNode, before: false };
  }

  function adjustForRemoval(iterator: IteratorState, removed: TraversalNode): void {
    var reference = adjustPointer(
      { node: iterator.__reference, before: iterator.__pointerBefore },
      iterator,
      removed,
    );
    iterator.__reference = reference.node;
    iterator.__pointerBefore = reference.before;
    if (iterator.__candidate !== null) {
      iterator.__candidate = adjustPointer(iterator.__candidate, iterator, removed);
    }
  }

  // A traversal of a document that is not fully active throws before it
  // calls the filter: the realm of a removed frame is no longer active.
  function requireActive(): void {
    var frame = (globalThis as unknown as { frameElement?: { isConnected?: boolean } | null })
      .frameElement;
    if (frame !== null && frame !== undefined && frame.isConnected === false) {
      throw new DOMException('The document is not fully active.', 'InvalidStateError');
    }
  }

  function traverse(iterator: IteratorState, type: string): TraversalNode | null {
    requireActive();
    iterator.__candidate = { node: iterator.__reference, before: iterator.__pointerBefore };
    var result: number | null = null;
    var filtered: TraversalNode | null = null;
    while (true) {
      if (type === 'next') {
        if (iterator.__candidate!.before) {
          iterator.__candidate = { node: iterator.__candidate!.node, before: false };
        } else {
          var following = firstFollowing(iterator.__candidate!.node, iterator.__root);
          if (following === null) {
            break;
          }
          iterator.__candidate = { node: following, before: false };
        }
      } else if (iterator.__candidate!.before) {
        var preceding = firstPreceding(iterator.__candidate!.node, iterator.__root);
        if (preceding === null) {
          break;
        }
        iterator.__candidate = { node: preceding, before: true };
      } else {
        iterator.__candidate = { node: iterator.__candidate!.node, before: true };
      }
      filtered = iterator.__candidate!.node;
      result = filterNode(iterator, filtered);
      if (result === 1) {
        break;
      }
    }
    if (result === 1) {
      iterator.__reference = iterator.__candidate!.node;
      iterator.__pointerBefore = iterator.__candidate!.before;
    }
    iterator.__candidate = null;
    return result === 1 ? filtered : null;
  }

  Object.defineProperty(NodeIterator.prototype, 'root', {
    get: function (this: IteratorState) {
      return this.__root;
    },
    configurable: true,
  });
  Object.defineProperty(NodeIterator.prototype, 'referenceNode', {
    get: function (this: IteratorState) {
      return this.__reference;
    },
    configurable: true,
  });
  Object.defineProperty(NodeIterator.prototype, 'pointerBeforeReferenceNode', {
    get: function (this: IteratorState) {
      return this.__pointerBefore;
    },
    configurable: true,
  });
  Object.defineProperty(NodeIterator.prototype, 'whatToShow', {
    get: function (this: IteratorState) {
      return this.__whatToShow;
    },
    configurable: true,
  });
  Object.defineProperty(NodeIterator.prototype, 'filter', {
    get: function (this: IteratorState) {
      return this.__filter;
    },
    configurable: true,
  });
  Object.defineProperty(NodeIterator.prototype, 'nextNode', {
    value: function (this: IteratorState) {
      return traverse(this, 'next');
    },
    writable: true,
    configurable: true,
  });
  Object.defineProperty(NodeIterator.prototype, 'previousNode', {
    value: function (this: IteratorState) {
      return traverse(this, 'previous');
    },
    writable: true,
    configurable: true,
  });
  Object.defineProperty(NodeIterator.prototype, 'detach', {
    value: function () {},
    writable: true,
    configurable: true,
  });

  (zipHost as unknown as { __zipIterators: unknown[] }).__zipIterators = [];
  (
    zipHost as unknown as {
      __zipNotifyRemoval: (removed: TraversalNode | null | undefined) => void;
    }
  ).__zipNotifyRemoval = function (removed: TraversalNode | null | undefined): void {
    if (removed === null || removed === undefined) {
      return;
    }
    var list = (zipHost as unknown as { __zipIterators: IteratorRef[] }).__zipIterators;
    var kept: IteratorRef[] = [];
    for (var index = 0; index < list.length; index++) {
      var iterator = list[index]!.deref();
      if (!iterator) {
        continue;
      }
      kept.push(list[index]!);
      adjustForRemoval(iterator, removed);
    }
    (zipHost as unknown as { __zipIterators: IteratorRef[] }).__zipIterators = kept;
  };

  zipHost.__zipCreateNodeIterator = function (
    root: unknown,
    whatToShow: unknown,
    filter: unknown,
  ): unknown {
    if (
      root === null ||
      root === undefined ||
      typeof root !== 'object' ||
      typeof (root as { nodeType?: unknown }).nodeType !== 'number'
    ) {
      throw new TypeError(
        "Failed to execute 'createNodeIterator' on 'Document': The root must be a node.",
      );
    }
    var iterator = Object.create(NodeIterator.prototype) as IteratorState;
    iterator.__root = root as unknown as TraversalNode;
    iterator.__reference = root as unknown as TraversalNode;
    iterator.__pointerBefore = true;
    iterator.__candidate = null;
    iterator.__active = false;
    iterator.__whatToShow = whatToShow === undefined ? 0xffffffff : toUnsignedLong(whatToShow);
    iterator.__filter = filter === undefined ? null : (filter as FilterValue);
    (zipHost.__zipIterators as unknown as unknown[]).push(
      typeof WeakRef === 'function'
        ? new WeakRef(iterator)
        : {
            deref: function () {
              return iterator;
            },
          },
    );
    return iterator;
  };

  (globalThis as unknown as { NodeIterator: unknown }).NodeIterator = NodeIterator;
})();
