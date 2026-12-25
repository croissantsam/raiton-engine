import { host as zipHost } from 'zip:host';
import type { RangeSelf, RangeStateLike, StaticRangeInit } from './types';
import { at, sync } from './log';
import { Range } from './range';
import { fail, toUnsignedLong } from './nodes';

function StaticRange(this: RangeSelf, init: StaticRangeInit) {
  if (!(this instanceof StaticRange)) {
    throw new TypeError('Illegal constructor');
  }
  if (init === undefined || init === null) {
    throw new TypeError('The init member is required.');
  }
  var startContainer = init.startContainer;
  var endContainer = init.endContainer;
  if (!(startContainer instanceof Node) || !(endContainer instanceof Node)) {
    throw new TypeError('The boundary points need nodes.');
  }
  // Every member of the dictionary is required: an absent one is a conversion
  // failure, which is a TypeError, and not the zero a missing number becomes.
  if (init.startOffset === undefined || init.endOffset === undefined) {
    throw new TypeError('The boundary points need offsets.');
  }
  var startOffset = toUnsignedLong(init.startOffset);
  var endOffset = toUnsignedLong(init.endOffset);
  // A static range is a pair of numbers, not a live boundary point: the
  // standard takes the offsets as they come, and only a live range checks
  // them against the node it reads. The node type is still checked, because
  // a doctype or an attribute is no container at all.
  if (
    startContainer.nodeType === 2 ||
    startContainer.nodeType === 10 ||
    endContainer.nodeType === 2 ||
    endContainer.nodeType === 10
  ) {
    throw fail('InvalidNodeTypeError', 'The container cannot hold a boundary point.');
  }
  at(this, 'start', startContainer, startOffset);
  at(this, 'end', endContainer, endOffset);
}
Object.defineProperty(StaticRange.prototype, Symbol.toStringTag, {
  value: 'StaticRange',
  configurable: true,
});
['startContainer', 'startOffset', 'endContainer', 'endOffset'].forEach(function (
  this: RangeSelf,
  name,
) {
  Object.defineProperty(StaticRange.prototype, name, {
    get: function (this: RangeSelf) {
      return name === 'startContainer' || name === 'startOffset'
        ? this.__start[name === 'startContainer' ? 'node' : 'offset']
        : this.__end[name === 'endContainer' ? 'node' : 'offset'];
    },
    configurable: true,
  });
});
Object.defineProperty(StaticRange.prototype, 'collapsed', {
  get: function (this: RangeSelf) {
    sync(this);
    return this.__start.node === this.__end.node && this.__start.offset === this.__end.offset;
  },
  configurable: true,
});

// `document.createRange` roots the range at the document it was called on,
// which is not always the page document: a test makes one per document.
zipHost.__zipCreateRange = function (this: unknown) {
  var made = new (Range as unknown as new () => RangeStateLike)();
  var doc: unknown = this;
  if (
    doc === null ||
    doc === undefined ||
    typeof doc !== 'object' ||
    (doc as { nodeType?: number }).nodeType !== 9
  ) {
    doc = document;
  }
  at(made, 'start', doc as unknown as Node, 0);
  at(made, 'end', doc as unknown as Node, 0);
  return made;
};
(globalThis as unknown as { Range: unknown }).Range = Range;
(globalThis as unknown as { StaticRange: unknown }).StaticRange = StaticRange;

export { StaticRange };
