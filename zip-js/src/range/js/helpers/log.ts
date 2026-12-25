import { host as zipHost } from 'zip:host';
import type { RangeBoundaryPoint, RangeLogRecord, RangeStateLike } from './types';
import { isInclusiveAncestor } from './nodes';

// range, not the number of ranges alive at the same time, which the range
// matrices make very large.
var log: RangeLogRecord[] = [];
// The log is capped, so one long script cannot grow it without bound. `base`
// is the absolute index of `log[0]`: a range counts records with one absolute
// number, so dropping the oldest records costs it nothing but the records it
// never read, which is the documented limit of the module. Counting from a
// per-generation zero instead would make every range replay the whole log
// after each drop.
var base = 0;

var LOG_LIMIT = 8000;

// The number of ranges that have read the log at least once. Until one
// exists, no range can observe a record: a new range starts its sync at the
// end of the log, so an older record is unreadable for it. A page that never
// reads a range therefore stores nothing, and moving a fragment of 10,000
// children costs no record at all.
var watching = 0;

function watch(range: RangeStateLike) {
  if (range.__sync === undefined) {
    watching += 1;
  }
}

function push(record: RangeLogRecord) {
  if (watching === 0) {
    return;
  }
  log.push(record);
  if (log.length >= LOG_LIMIT) {
    log.length = 0;
    base += LOG_LIMIT;
  }
}

function inserted(parent: Node, index: number, count: number) {
  push({ kind: 1, parent: parent, index: index, count: count });
}

function removed(parent: Node, index: number, node: Node) {
  push({ kind: 2, parent: parent, index: index, node: node });
}

function replacedData(node: Node, offset: number, count: number, added: number) {
  push({ kind: 3, node: node, offset: offset, count: count, added: added });
}

function splitted(
  node: Node,
  offset: number,
  tail: Node | null,
  parent: Node | null,
  index: number,
) {
  push({
    kind: 4,
    node: node,
    offset: offset,
    tail: tail,
    parent: parent,
    index: index,
  });
}

function merged(node: Node, sibling: Node, offset: number, parent: Node | null, index: number) {
  push({
    kind: 5,
    node: node,
    sibling: sibling,
    offset: offset,
    parent: parent,
    index: index,
  });
}

function applyInserted(range: RangeStateLike, record: RangeLogRecord) {
  var parent = record.parent;
  if (range.__start.node === parent && range.__start.offset > record.index!) {
    range.__start.offset += record.count!;
  }
  if (range.__end.node === parent && range.__end.offset > record.index!) {
    range.__end.offset += record.count!;
  }
}

function applyRemoved(range: RangeStateLike, record: RangeLogRecord) {
  var parent = record.parent;
  var index = record.index!;
  var collapse = function (point: RangeBoundaryPoint) {
    if (isInclusiveAncestor(record.node!, point.node)) {
      point.node = parent!;
      point.offset = index;
      return;
    }
    if (point.node === parent && point.offset > index) {
      point.offset -= 1;
    }
  };
  collapse(range.__start);
  collapse(range.__end);
}

function applyData(range: RangeStateLike, record: RangeLogRecord) {
  var adjust = function (point: RangeBoundaryPoint) {
    if (point.node !== record.node || point.offset <= record.offset!) {
      return;
    }
    if (point.offset <= record.offset! + record.count!) {
      point.offset = record.offset!;
      return;
    }
    point.offset = point.offset - record.count! + record.added!;
  };
  adjust(range.__start);
  adjust(range.__end);
}

function applySplit(range: RangeStateLike, record: RangeLogRecord) {
  var move = function (point: RangeBoundaryPoint) {
    if (point.node === record.node && point.offset > record.offset!) {
      // A split that inserted its tail moves the point into the tail. A
      // split of a detached node inserts nothing, so the point stays on the
      // node and its offset clamps to the split point, as replaceData does.
      if (record.tail === null) {
        point.offset = record.offset!;
      } else {
        point.node = record.tail!;
        point.offset -= record.offset!;
      }
      return;
    }
    // The tail takes the place just after the split node, so a point of the
    // parent that sits right after that node moves one place further.
    if (
      record.tail !== null &&
      point.node === record.parent &&
      point.offset === record.index! + 1
    ) {
      point.offset += 1;
    }
  };
  move(range.__start);
  move(range.__end);
}

function applyMerged(range: RangeStateLike, record: RangeLogRecord) {
  var move = function (point: RangeBoundaryPoint) {
    if (point.node === record.sibling) {
      point.node = record.node!;
      point.offset += record.offset!;
      return;
    }
    // A point of the parent that sits at the boundary the merged text now
    // covers moves into the kept text, at the offset it names.
    if (
      record.parent !== undefined &&
      record.parent !== null &&
      point.node === record.parent &&
      point.offset === record.index
    ) {
      point.node = record.node!;
      point.offset = record.offset!;
    }
  };
  move(range.__start);
  move(range.__end);
}

// Applies the mutations that happened since the last read of `range`.
function sync(range: RangeStateLike) {
  var end = base + log.length;
  if (range.__sync === undefined) {
    watch(range);
    range.__sync = end;
    return;
  }
  if (range.__sync < base) {
    // The records this range never read are gone; it starts at the oldest
    // record that is still here.
    range.__sync = base;
  }
  while (range.__sync < end) {
    var record = log[range.__sync - base]!;
    range.__sync += 1;
    if (record.kind === 1) {
      applyInserted(range, record);
    } else if (record.kind === 2) {
      applyRemoved(range, record);
    } else if (record.kind === 3) {
      applyData(range, record);
    } else if (record.kind === 4) {
      applySplit(range, record);
    } else {
      applyMerged(range, record);
    }
  }
}

// Sets one boundary point, after the mutations that the caller already saw.
// The records up to this point are dropped for this range.
function at(range: RangeStateLike, which: string, node: Node, offset: number) {
  watch(range);
  if (which === 'start') {
    range.__start = { node: node, offset: offset };
  } else {
    range.__end = { node: node, offset: offset };
  }
  range.__sync = base + log.length;
}

(zipHost as unknown as { __zipRangeUpdates: unknown }).__zipRangeUpdates = {
  // True while at least one range reads the log, so a wrapper can skip its
  // own bookkeeping when none does.
  active: function () {
    return watching > 0;
  },
  inserted: inserted,
  removed: removed,
  replacedData: replacedData,
  splitted: splitted,
  merged: merged,
};

// A doctype may be selected: the boundary points land in its parent, so no
// point is ever inside the doctype itself.

export { sync, at };
