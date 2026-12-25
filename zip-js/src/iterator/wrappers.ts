import { host as zipHost } from 'zip:host';
(function () {
  'use strict';

  interface NodeLike {
    nodeType: number;
    firstChild: NodeLike | null;
    nextSibling: NodeLike | null;
    parentNode: NodeLike | null;
  }

  var prototypes = zipHost.__zipPrototypes as unknown as
    | {
        node?: Record<string, Function & { __zipTraversalWrap?: boolean }>;
      }
    | undefined;
  if (!prototypes || !prototypes.node) {
    return;
  }
  var proto: Record<string, Function & { __zipTraversalWrap?: boolean }> = prototypes.node;

  function movingNodes(node: NodeLike | null | undefined): NodeLike[] {
    if (!node || typeof node !== 'object') {
      return [];
    }
    if (node.nodeType === 11) {
      var children: NodeLike[] = [];
      var child = node.firstChild;
      while (child !== null) {
        children.push(child);
        child = child.nextSibling;
      }
      return children;
    }
    return node.parentNode ? [node] : [];
  }

  function wrap(name: string, collect: (self: unknown, args: IArguments) => unknown[]) {
    var original = proto[name] as Function & { __zipTraversalWrap?: boolean };
    if (typeof original !== 'function' || original.__zipTraversalWrap) {
      return;
    }
    var wrapped = function (this: unknown) {
      // With no live NodeIterator there is nothing to adjust, so the wrapper
      // stays out of the way instead of walking every moved node.
      if ((zipHost.__zipIterators as unknown as unknown[]).length === 0) {
        return original.apply(this, arguments);
      }
      var removed = collect(this, arguments);
      for (var index = 0; index < removed.length; index++) {
        zipHost.__zipNotifyRemoval(removed[index]);
      }
      return original.apply(this, arguments);
    };
    (wrapped as unknown as { __zipTraversalWrap?: boolean }).__zipTraversalWrap = true;
    // A case reads `length` to count the arguments of a method, so the wrapper
    // repeats the count of the method it wraps.
    Object.defineProperty(wrapped, 'length', {
      value: original.length,
      configurable: true,
    });
    Object.defineProperty(proto, name, {
      value: wrapped,
      writable: true,
      configurable: true,
    });
  }

  wrap('removeChild', function (self: unknown, args: IArguments) {
    return [args[0]];
  });
  wrap('remove', function (self: unknown) {
    return [self];
  });
  wrap('appendChild', function (self: unknown, args: IArguments) {
    return movingNodes(args[0]);
  });
  wrap('insertBefore', function (self: unknown, args: IArguments) {
    return movingNodes(args[0]);
  });
  wrap('replaceChild', function (self: unknown, args: IArguments) {
    return movingNodes(args[0]).concat([args[1]]);
  });
})();
