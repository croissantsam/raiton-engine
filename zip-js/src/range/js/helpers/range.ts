import { host as zipHost } from 'zip:host';
import type { RangeBoundaryPoint, RangeClientRectList, RangeSelf, RangeStateLike } from './types';
import { at, sync } from './log';
import { fail, indexOf } from './nodes';
import { commonAncestor } from './content';
import { rangeClientRect } from './rects';

function selectNode(range: RangeStateLike, node: Node) {
  var parent = node.parentNode;
  if (parent === null) {
    throw fail('InvalidNodeTypeError', 'The node has no parent.');
  }
  var index = indexOf(node);
  at(range, 'start', parent, index);
  at(range, 'end', parent, index + 1);
}

function Range(this: RangeSelf) {
  if (!(this instanceof Range)) {
    throw new TypeError('Illegal constructor');
  }
  at(this, 'start', document, 0);
  at(this, 'end', document, 0);
}
Object.defineProperty(Range.prototype, Symbol.toStringTag, {
  value: 'Range',
  configurable: true,
});
Object.defineProperty(Range.prototype, 'startContainer', {
  get: function (this: RangeSelf) {
    sync(this);
    return this.__start.node;
  },
  configurable: true,
});
Object.defineProperty(Range.prototype, 'startOffset', {
  get: function (this: RangeSelf) {
    sync(this);
    return this.__start.offset;
  },
  configurable: true,
});
Object.defineProperty(Range.prototype, 'endContainer', {
  get: function (this: RangeSelf) {
    sync(this);
    return this.__end.node;
  },
  configurable: true,
});
Object.defineProperty(Range.prototype, 'endOffset', {
  get: function (this: RangeSelf) {
    sync(this);
    return this.__end.offset;
  },
  configurable: true,
});
Object.defineProperty(Range.prototype, 'collapsed', {
  get: function (this: RangeSelf) {
    sync(this);
    return this.__start.node === this.__end.node && this.__start.offset === this.__end.offset;
  },
  configurable: true,
});
Object.defineProperty(Range.prototype, 'commonAncestorContainer', {
  get: function (this: RangeSelf) {
    sync(this);
    return commonAncestor(this);
  },
  configurable: true,
});

Object.defineProperty(Range.prototype, 'getBoundingClientRect', {
  value: function (this: RangeSelf) {
    return rangeClientRect(this);
  },
  writable: true,
  enumerable: true,
  configurable: true,
});
Object.defineProperty(Range.prototype, 'getClientRects', {
  value: function (this: RangeSelf) {
    var rect = rangeClientRect(this);
    var list: RangeClientRectList = [rect];
    list.item = function (this: RangeClientRectList, index: number) {
      return this[index] || null;
    };
    return list;
  },
  writable: true,
  enumerable: true,
  configurable: true,
});

var CONSTANTS: [string, number][] = [
  ['START_TO_START', 0],
  ['START_TO_END', 1],
  ['END_TO_END', 2],
  ['END_TO_START', 3],
];
CONSTANTS.forEach(function (constant: [string, number]) {
  [Range, Range.prototype].forEach(function (target: unknown) {
    Object.defineProperty(target, constant[0]!, {
      value: constant[1]!,
      writable: false,
      enumerable: true,
      configurable: false,
    });
  });
});

// The fragment parses in the context of the start node, or of the element
// around it when that node is not an element, and belongs to its document.
Object.defineProperty(Range.prototype, 'createContextualFragment', {
  value: function (this: RangeSelf, html: unknown) {
    if (arguments.length === 0) {
      throw new TypeError('createContextualFragment needs a markup argument');
    }
    if (!(this instanceof Range)) {
      throw new TypeError('Illegal invocation');
    }
    return zipHost.__zipContextualFragment(this.startContainer, String(html));
  },
  writable: true,
  enumerable: true,
  configurable: true,
});

function makeRangeLike(
  range: RangeStateLike,
  start: RangeBoundaryPoint,
  end: RangeBoundaryPoint,
): RangeStateLike {
  var host = zipHost as unknown as { __zipRealmGlobalOf?: (object: unknown) => unknown };
  var realm =
    host.__zipRealmGlobalOf !== undefined
      ? (host.__zipRealmGlobalOf(start.node) as { Range?: new () => RangeStateLike } | null)
      : null;
  var Ctor =
    realm !== null && realm !== undefined && typeof realm.Range === 'function'
      ? realm.Range
      : (Range as unknown as new () => RangeStateLike);
  var made = new Ctor();
  at(made, 'start', start.node, start.offset);
  at(made, 'end', end.node, end.offset);
  return made;
}

export { selectNode, Range, makeRangeLike };
