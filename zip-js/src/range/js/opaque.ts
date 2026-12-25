import { host as zipHost } from 'zip:host';
(function () {
  'use strict';

  if ((zipHost.__zipOpaqueRanges as unknown) === true) {
    return;
  }
  (zipHost as unknown as { __zipOpaqueRanges: unknown }).__zipOpaqueRanges = true;

  interface OpaqueElement {
    localName: string;
    type?: string | null;
    value?: unknown;
    ownerDocument: unknown;
    isConnected?: boolean;
  }
  interface OpaqueRangeState {
    __element: OpaqueElement | null;
    __start: number;
    __end: number;
    __document: unknown;
    __type: string | null;
    __connected: boolean;
  }

  var elementProto = globalThis.Element.prototype;
  var rangeProto = globalThis.Range.prototype;
  var staticProto = globalThis.StaticRange === undefined ? null : globalThis.StaticRange.prototype;

  // The two range kinds share one interface, as the DOM standard says.
  function AbstractRange() {
    throw new TypeError('Illegal constructor');
  }
  Object.defineProperty(AbstractRange.prototype, Symbol.toStringTag, {
    value: 'AbstractRange',
    configurable: true,
  });
  ['startContainer', 'startOffset', 'endContainer', 'endOffset'].forEach(function (name) {
    Object.defineProperty(AbstractRange.prototype, name, {
      get: function () {
        return undefined;
      },
      configurable: true,
    });
  });
  Object.defineProperty(AbstractRange.prototype, 'collapsed', {
    get: function () {
      return this.startOffset === this.endOffset;
    },
    configurable: true,
  });
  (globalThis as unknown as { AbstractRange: unknown }).AbstractRange = AbstractRange;
  if (Object.getPrototypeOf(rangeProto) !== AbstractRange.prototype) {
    Object.setPrototypeOf(rangeProto, AbstractRange.prototype);
  }
  if (staticProto !== null && Object.getPrototypeOf(staticProto) !== AbstractRange.prototype) {
    Object.setPrototypeOf(staticProto, AbstractRange.prototype);
  }

  // The input types that carry a selection, from the HTML standard.
  var TYPES = ['text', 'search', 'url', 'tel', 'password'];
  var ELEMENT_RANGES = new WeakMap<OpaqueElement, OpaqueRangeState[]>();

  function controlType(element: OpaqueElement): string | null {
    var local = element.localName;
    if (local === 'textarea') {
      return 'textarea';
    }
    if (local !== 'input') {
      return null;
    }
    var type = element.type;
    type = type === undefined || type === null ? 'text' : String(type).toLowerCase();
    return TYPES.indexOf(type) >= 0 ? type : null;
  }

  function lengthOf(element: OpaqueElement): number {
    var value = element.value;
    return value === undefined || value === null ? 0 : String(value).length;
  }

  function toIndex(value: unknown): number {
    var index = Math.floor(Number(value));
    if (index !== index || index < 0) {
      return 0;
    }
    return index;
  }

  function rangesOf(element: OpaqueElement): OpaqueRangeState[] {
    var list = ELEMENT_RANGES.get(element);
    if (list === undefined) {
      list = [];
      ELEMENT_RANGES.set(element, list);
    }
    return list;
  }

  // Drops a range from its control and puts it back at the empty value.
  function forget(range: OpaqueRangeState): void {
    range.__element = null;
    range.__start = 0;
    range.__end = 0;
  }

  // Reads the state of the control the range measures, and disconnects the
  // range when that control is gone, adopted or no longer a text control.
  function refresh(range: OpaqueRangeState): void {
    var element = range.__element;
    if (element === null || element === undefined) {
      return;
    }
    if (
      element.ownerDocument !== range.__document ||
      (range.__connected && element.isConnected !== true)
    ) {
      forget(range);
      return;
    }
    if (controlType(element) !== range.__type) {
      forget(range);
      return;
    }
    var length = lengthOf(element);
    if (range.__start > length) {
      range.__start = length;
    }
    if (range.__end > length) {
      range.__end = length;
    }
  }

  function OpaqueRange() {
    throw new TypeError('Illegal constructor');
  }
  Object.setPrototypeOf(OpaqueRange.prototype, AbstractRange.prototype);
  Object.defineProperty(OpaqueRange.prototype, Symbol.toStringTag, {
    value: 'OpaqueRange',
    configurable: true,
  });
  Object.defineProperty(OpaqueRange.prototype, 'startContainer', {
    get: function () {
      return undefined;
    },
    configurable: true,
  });
  Object.defineProperty(OpaqueRange.prototype, 'endContainer', {
    get: function () {
      return undefined;
    },
    configurable: true,
  });
  Object.defineProperty(OpaqueRange.prototype, 'startOffset', {
    get: function (this: OpaqueRangeState) {
      refresh(this);
      return this.__start;
    },
    configurable: true,
  });
  Object.defineProperty(OpaqueRange.prototype, 'endOffset', {
    get: function (this: OpaqueRangeState) {
      refresh(this);
      return this.__end;
    },
    configurable: true,
  });
  Object.defineProperty(OpaqueRange.prototype, 'collapsed', {
    get: function (this: OpaqueRangeState) {
      refresh(this);
      return this.__start === this.__end;
    },
    configurable: true,
  });
  Object.defineProperty(OpaqueRange.prototype, 'disconnect', {
    value: function (this: OpaqueRangeState) {
      forget(this);
    },
    writable: true,
    enumerable: true,
    configurable: true,
  });
  Object.defineProperty(OpaqueRange.prototype, 'getClientRects', {
    value: function () {
      return [];
    },
    writable: true,
    enumerable: true,
    configurable: true,
  });
  Object.defineProperty(OpaqueRange.prototype, 'getBoundingClientRect', {
    value: function () {
      return {
        x: 0,
        y: 0,
        width: 0,
        height: 0,
        top: 0,
        right: 0,
        bottom: 0,
        left: 0,
      };
    },
    writable: true,
    enumerable: true,
    configurable: true,
  });
  (globalThis as unknown as { OpaqueRange: unknown }).OpaqueRange = OpaqueRange;

  Object.defineProperty(elementProto, 'createValueRange', {
    value: function createValueRange(this: OpaqueElement, start?: unknown, end?: unknown) {
      if (this === null || typeof this !== 'object') {
        throw new TypeError('Illegal invocation');
      }
      var type = controlType(this);
      if (type === null) {
        throw new DOMException('The element has no value range.', 'NotSupportedError');
      }
      var length = lengthOf(this);
      var first = toIndex(start === undefined ? 0 : start);
      var last = toIndex(end === undefined ? first : end);
      if (first > length || last > length) {
        throw new DOMException('The offset is past the end of the value.', 'IndexSizeError');
      }
      if (last < first) {
        last = first;
      }
      var range = Object.create(OpaqueRange.prototype) as OpaqueRangeState;
      range.__element = this;
      range.__start = first;
      range.__end = last;
      range.__document = this.ownerDocument;
      range.__type = type;
      range.__connected = this.isConnected === true;
      rangesOf(this).push(range);
      return range;
    },
    writable: true,
    enumerable: true,
    configurable: true,
  });

  var valueDescriptor = Object.getOwnPropertyDescriptor(elementProto, 'value');
  var readValue: (element: unknown) => unknown =
    valueDescriptor !== undefined && typeof valueDescriptor.get === 'function'
      ? function (element: unknown) {
          return (valueDescriptor!.get as (this: unknown) => unknown).call(element);
        }
      : function () {
          return undefined;
        };

  // A `value` assignment replaces the whole text of the control.
  function collapsedByValue(element: OpaqueElement): void {
    var list = ELEMENT_RANGES.get(element);
    if (list === undefined) {
      return;
    }
    for (var index = 0; index < list.length; index += 1) {
      forget(list[index]!);
    }
  }

  // An offset that sits after the replaced segment shifts by the net delta, and
  // one that sits inside it moves to the start of the segment, as a data change
  // moves the boundary point of a `Range`.
  function shifted(offset: number, start: number, oldEnd: number, delta: number): number {
    if (offset > oldEnd) {
      return offset + delta;
    }
    if (offset > start) {
      return start;
    }
    return offset;
  }

  function moved(element: OpaqueElement, before: string, after: string): void {
    var list = ELEMENT_RANGES.get(element);
    if (list === undefined) {
      return;
    }
    var shorter = before.length < after.length ? before.length : after.length;
    var start = 0;
    while (start < shorter && before.charCodeAt(start) === after.charCodeAt(start)) {
      start += 1;
    }
    var tail = 0;
    while (
      tail < shorter - start &&
      before.charCodeAt(before.length - 1 - tail) === after.charCodeAt(after.length - 1 - tail)
    ) {
      tail += 1;
    }
    var oldEnd = before.length - tail;
    var delta = after.length - tail - oldEnd;
    for (var index = 0; index < list.length; index += 1) {
      var range = list[index]!;
      if (range.__element === null) {
        continue;
      }
      range.__start = shifted(range.__start, start, oldEnd, delta);
      range.__end = shifted(range.__end, start, oldEnd, delta);
    }
  }

  if (valueDescriptor !== undefined && typeof valueDescriptor.set === 'function') {
    Object.defineProperty(elementProto, 'value', {
      get: valueDescriptor.get!,
      set: function (this: OpaqueElement, value: unknown) {
        var before = readValue(this);
        (valueDescriptor!.set as (this: unknown, value: unknown) => void).call(this, value);
        var after = readValue(this);
        if (before !== after) {
          collapsedByValue(this);
        }
      },
      enumerable: valueDescriptor.enumerable!,
      configurable: true,
    });
  }

  var textDescriptor = Object.getOwnPropertyDescriptor(elementProto, 'setRangeText');
  if (textDescriptor !== undefined && typeof textDescriptor.value === 'function') {
    var setRangeText = textDescriptor.value as (...args: unknown[]) => unknown;
    Object.defineProperty(elementProto, 'setRangeText', {
      value: function (this: OpaqueElement) {
        var before = readValue(this);
        var result = setRangeText.apply(this, arguments as unknown as unknown[]);
        var after = readValue(this);
        if (typeof before === 'string' && typeof after === 'string' && before !== after) {
          moved(this, before, after);
        }
        return result;
      },
      writable: textDescriptor.writable!,
      enumerable: textDescriptor.enumerable!,
      configurable: true,
    });
  }

  // Highlights and the CSS.highlights registry.
  var HIGHLIGHT_RANGES = new WeakMap<object, Set<OpaqueRangeState>>();
  function Highlight(this: unknown) {
    if (!(this instanceof Highlight)) {
      throw new TypeError("Failed to construct 'Highlight': constructor requires 'new'.");
    }
    var ranges = new Set<OpaqueRangeState>();
    for (var index = 0; index < arguments.length; index++) {
      var range = arguments[index];
      if (!(range instanceof AbstractRange)) {
        throw new TypeError('The value is not an AbstractRange');
      }
      ranges.add(range as OpaqueRangeState);
    }
    HIGHLIGHT_RANGES.set(this as object, ranges);
  }
  function highlightSet(highlight: unknown): Set<OpaqueRangeState> {
    var set = HIGHLIGHT_RANGES.get(highlight as object);
    if (set === undefined) {
      throw new TypeError('Illegal invocation');
    }
    return set;
  }
  Object.defineProperty(Highlight.prototype, Symbol.toStringTag, {
    value: 'Highlight',
    configurable: true,
  });
  Object.defineProperty(Highlight.prototype, 'size', {
    get: function (this: object) {
      return highlightSet(this).size;
    },
    configurable: true,
  });
  Highlight.prototype.add = function (this: object, range: unknown) {
    if (!(range instanceof AbstractRange)) {
      throw new TypeError('The value is not an AbstractRange');
    }
    highlightSet(this).add(range as OpaqueRangeState);
    return this;
  };
  Highlight.prototype.delete = function (this: object, range: unknown) {
    return highlightSet(this).delete(range as OpaqueRangeState);
  };
  Highlight.prototype.has = function (this: object, range: unknown) {
    return highlightSet(this).has(range as OpaqueRangeState);
  };
  Highlight.prototype.clear = function (this: object) {
    highlightSet(this).clear();
  };
  Highlight.prototype.forEach = function (this: object, callback: unknown, thisArg?: unknown) {
    (highlightSet(this) as Set<unknown>).forEach(
      callback as (value: unknown, value2: unknown, set: Set<unknown>) => void,
      thisArg,
    );
  };
  Highlight.prototype.values = function (this: object) {
    return highlightSet(this).values();
  };
  Highlight.prototype.keys = function (this: object) {
    return highlightSet(this).keys();
  };
  Highlight.prototype.entries = function (this: object) {
    return highlightSet(this).entries();
  };
  Highlight.prototype[Symbol.iterator] = Highlight.prototype.values;
  (globalThis as unknown as { Highlight: unknown }).Highlight = Highlight;

  function HighlightRegistry() {
    throw new TypeError('Illegal constructor');
  }
  var HIGHLIGHTS = new Map<string, OpaqueRangeState>();
  Object.defineProperty(HighlightRegistry.prototype, Symbol.toStringTag, {
    value: 'HighlightRegistry',
    configurable: true,
  });
  Object.defineProperty(HighlightRegistry.prototype, 'size', {
    get: function (this: unknown) {
      return HIGHLIGHTS.size;
    },
    configurable: true,
  });
  HighlightRegistry.prototype.set = function (this: unknown, name: unknown, highlight: unknown) {
    if (!(highlight instanceof Highlight)) {
      throw new TypeError('The value is not a Highlight');
    }
    HIGHLIGHTS.set(String(name), highlight as OpaqueRangeState);
    return this;
  };
  HighlightRegistry.prototype.clear = function (this: unknown) {
    HIGHLIGHTS.clear();
  };
  HighlightRegistry.prototype.delete = function (this: unknown, name: unknown) {
    return HIGHLIGHTS.delete(String(name));
  };
  HighlightRegistry.prototype.get = function (this: unknown, name: unknown) {
    return HIGHLIGHTS.get(String(name));
  };
  HighlightRegistry.prototype.has = function (this: unknown, name: unknown) {
    return HIGHLIGHTS.has(String(name));
  };
  HighlightRegistry.prototype.forEach = function (
    this: unknown,
    callback: unknown,
    thisArg?: unknown,
  ) {
    HIGHLIGHTS.forEach(function (this: unknown, highlight: OpaqueRangeState, name: string) {
      (callback as (this: unknown, h: unknown, n: string, r: unknown) => void).call(
        thisArg,
        highlight,
        name,
        this,
      );
    }, this);
  };
  HighlightRegistry.prototype.keys = function (this: unknown) {
    return HIGHLIGHTS.keys();
  };
  HighlightRegistry.prototype.values = function (this: unknown) {
    return HIGHLIGHTS.values();
  };
  HighlightRegistry.prototype.entries = function (this: unknown) {
    return HIGHLIGHTS.entries();
  };
  HighlightRegistry.prototype[Symbol.iterator] = HighlightRegistry.prototype.entries;
  HighlightRegistry.prototype.highlightsFromPoint = function (this: unknown) {
    return [];
  };
  (globalThis as unknown as { HighlightRegistry: unknown }).HighlightRegistry = HighlightRegistry;
  if (globalThis.CSS === undefined || globalThis.CSS === null) {
    (globalThis as unknown as { CSS: unknown }).CSS = {};
  }
  if (globalThis.CSS.highlights === undefined) {
    Object.defineProperty(globalThis.CSS, 'highlights', {
      value: Object.create(HighlightRegistry.prototype),
      writable: true,
      enumerable: true,
      configurable: true,
    });
  }
})();
