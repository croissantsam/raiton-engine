// `Selection` and `getSelection`.
//
// A realm owns one selection, and `getSelection()` and
// `document.getSelection()` return that object. The selection holds at most
// one Range of the range module and hands it back from `getRangeAt`. The
// Rust bridge is in `src/selection.rs`.
import { host as zipHost } from 'zip:host';

(function () {
  'use strict';

  interface SelectionHost {
    __zipControlSelectionText?: () => unknown;
    __zipSelection?: unknown;
  }
  interface RangeLike {
    collapsed: boolean;
    startContainer: unknown;
    startOffset: number;
    endContainer: unknown;
    endOffset: number;
    setStart(node: unknown, offset: number): void;
    setEnd(node: unknown, offset: number): void;
    selectNodeContents(node: unknown): void;
    deleteContents(): void;
    intersectsNode(node: unknown): boolean;
  }
  interface SelectionObject {
    __range: RangeLike | null;
    __shadowVisible?: boolean;
  }
  interface SelectionConstructor {
    new (token: unknown): SelectionObject;
    prototype: SelectionObject;
  }
  interface NodeLike {
    nodeType?: number;
    parentNode?: unknown;
    parentElement?: unknown;
    namespaceURI?: string | null;
    __zipShadowRoot?: unknown;
  }

  var host = zipHost as unknown as SelectionHost;

  // Only the realm makes a selection: `new Selection()` is an illegal
  // constructor, as the standard says.
  var TOKEN = {};

  function sizeOf(value: unknown): number {
    var number = Number(value);
    if (!isFinite(number) || number < 0) {
      return 0;
    }
    return Math.floor(number);
  }

  function fail(name: string, message: string): DOMException {
    return new DOMException(message, name);
  }

  var Selection = function (this: SelectionObject, token: unknown) {
    if (token !== TOKEN) {
      throw new TypeError('Illegal constructor');
    }
    this.__range = null;
  } as unknown as SelectionConstructor;

  Object.defineProperty(Selection.prototype, Symbol.toStringTag, {
    value: 'Selection',
    configurable: true,
  });

  Object.defineProperty(Selection.prototype, 'rangeCount', {
    get: function (this: SelectionObject) {
      return this.__range === null ? 0 : 1;
    },
    configurable: true,
  });

  Object.defineProperty(Selection.prototype, 'type', {
    get: function (this: SelectionObject) {
      if (this.__range === null) {
        return 'None';
      }
      return this.__range.collapsed ? 'Caret' : 'Range';
    },
    configurable: true,
  });

  Object.defineProperty(Selection.prototype, 'isCollapsed', {
    get: function (this: SelectionObject) {
      return this.__range === null ? true : this.__range.collapsed;
    },
    configurable: true,
  });

  Object.defineProperty(Selection.prototype, 'direction', {
    get: function (this: SelectionObject) {
      return this.__range === null ? 'none' : 'forward';
    },
    configurable: true,
  });

  // A read of `startContainer` or `endContainer` replays the mutations that the
  // range has not seen yet, so the selection reads them the same way.
  Object.defineProperty(Selection.prototype, 'anchorNode', {
    get: function (this: SelectionObject) {
      return this.__range === null ? null : this.__range.startContainer;
    },
    configurable: true,
  });

  Object.defineProperty(Selection.prototype, 'anchorOffset', {
    get: function (this: SelectionObject) {
      return this.__range === null ? 0 : this.__range.startOffset;
    },
    configurable: true,
  });

  Object.defineProperty(Selection.prototype, 'focusNode', {
    get: function (this: SelectionObject) {
      return this.__range === null ? null : this.__range.endContainer;
    },
    configurable: true,
  });

  Object.defineProperty(Selection.prototype, 'focusOffset', {
    get: function (this: SelectionObject) {
      return this.__range === null ? 0 : this.__range.endOffset;
    },
    configurable: true,
  });

  function checkedRange(selection: SelectionObject, index: number): RangeLike {
    if (index < 0 || index >= (selection.__range === null ? 0 : 1)) {
      throw fail('IndexSizeError', 'The index is larger than the range count.');
    }
    return selection.__range!;
  }

  function rangeFor(selection: SelectionObject): RangeLike {
    if (selection.__range === null) {
      selection.__range = (
        globalThis.document as unknown as { createRange(): RangeLike }
      ).createRange();
    }
    return selection.__range;
  }

  Object.defineProperty(Selection.prototype, 'getRangeAt', {
    value: function (this: SelectionObject, index: unknown) {
      return checkedRange(this, sizeOf(index));
    },
    writable: true,
    configurable: true,
  });

  function isRange(range: unknown): range is RangeLike {
    if (range === null || typeof range !== 'object') {
      return false;
    }
    if (
      typeof (globalThis as unknown as { Range?: unknown }).Range === 'function' &&
      range instanceof (globalThis as unknown as { Range: new () => object }).Range
    ) {
      return true;
    }
    return Object.prototype.toString.call(range) === '[object Range]';
  }

  // Reports whether the tree root of a node is a shadow root.
  function flatRootIsShadow(node: unknown): boolean {
    var current = node;
    for (var step = 0; step < 10000 && current !== null && current !== undefined; step++) {
      var currentObject = current as NodeLike;
      if (currentObject.__zipShadowRoot === true) {
        return true;
      }
      current = currentObject.parentNode;
    }
    return false;
  }

  function rangeTouchesShadow(range: RangeLike | null | undefined): boolean {
    if (range === null || range === undefined) {
      return false;
    }
    return flatRootIsShadow(range.startContainer) || flatRootIsShadow(range.endContainer);
  }

  Object.defineProperty(Selection.prototype, 'addRange', {
    value: function (this: SelectionObject, range: unknown) {
      if (!isRange(range)) {
        throw new TypeError('The argument is not a Range.');
      }
      // The standard adds the range only when the selection is empty.
      if (this.__range === null) {
        this.__range = range;
      }
    },
    writable: true,
    configurable: true,
  });

  Object.defineProperty(Selection.prototype, 'removeRange', {
    value: function (this: SelectionObject, range: unknown) {
      if (this.__range === null || this.__range !== range) {
        throw fail('NotFoundError', 'The range is not in the selection.');
      }
      this.__range = null;
    },
    writable: true,
    configurable: true,
  });

  Object.defineProperty(Selection.prototype, 'removeAllRanges', {
    value: function (this: SelectionObject) {
      this.__range = null;
    },
    writable: true,
    configurable: true,
  });

  Object.defineProperty(Selection.prototype, 'empty', {
    value: function (this: SelectionObject) {
      this.__range = null;
    },
    writable: true,
    configurable: true,
  });

  Object.defineProperty(Selection.prototype, 'collapse', {
    value: function (this: SelectionObject, node: unknown, offset: unknown) {
      var range = rangeFor(this);
      var index = node === null ? 0 : sizeOf(offset);
      if (node === null) {
        range.setStart(globalThis.document, 0);
        range.setEnd(globalThis.document, 0);
        return;
      }
      range.setStart(node, index);
      range.setEnd(node, index);
    },
    writable: true,
    configurable: true,
  });

  Object.defineProperty(Selection.prototype, 'setPosition', {
    value: function (this: SelectionObject, node: unknown, offset: unknown) {
      var collapse = (Selection.prototype as unknown as Record<string, unknown>)['collapse'] as (
        this: SelectionObject,
        node: unknown,
        offset: unknown,
      ) => void;
      collapse.call(this, node, offset);
    },
    writable: true,
    configurable: true,
  });

  Object.defineProperty(Selection.prototype, 'setBaseAndExtent', {
    value: function (
      this: SelectionObject,
      node: unknown,
      offset: unknown,
      focusNode: unknown,
      focusOffset: unknown,
    ) {
      if (node === null || node === undefined || focusNode === null || focusNode === undefined) {
        this.__range = null;
        return;
      }
      var range = rangeFor(this);
      range.setStart(node, sizeOf(offset));
      range.setEnd(focusNode, sizeOf(focusOffset));
    },
    writable: true,
    configurable: true,
  });

  Object.defineProperty(Selection.prototype, 'collapseToStart', {
    value: function (this: SelectionObject) {
      var range = checkedRange(this, 0);
      range.setEnd(range.startContainer, range.startOffset);
    },
    writable: true,
    configurable: true,
  });

  Object.defineProperty(Selection.prototype, 'collapseToEnd', {
    value: function (this: SelectionObject) {
      var range = checkedRange(this, 0);
      range.setStart(range.endContainer, range.endOffset);
    },
    writable: true,
    configurable: true,
  });

  Object.defineProperty(Selection.prototype, 'extend', {
    value: function (this: SelectionObject, node: unknown, offset: unknown) {
      var range = rangeFor(this);
      range.setEnd(node, sizeOf(offset));
    },
    writable: true,
    configurable: true,
  });

  Object.defineProperty(Selection.prototype, 'selectAllChildren', {
    value: function (this: SelectionObject, node: unknown) {
      var range = rangeFor(this);
      range.selectNodeContents(node);
    },
    writable: true,
    configurable: true,
  });

  Object.defineProperty(Selection.prototype, 'deleteFromDocument', {
    value: function (this: SelectionObject) {
      if (this.__range !== null) {
        this.__range.deleteContents();
      }
    },
    writable: true,
    configurable: true,
  });

  Object.defineProperty(Selection.prototype, 'containsNode', {
    value: function (this: SelectionObject, node: unknown) {
      return this.__range !== null && this.__range.intersectsNode(node);
    },
    writable: true,
    configurable: true,
  });

  Object.defineProperty(Selection.prototype, 'modify', {
    value: function () {},
    writable: true,
    configurable: true,
  });

  function mathAutoCharacter(character: string): string {
    var code = character.codePointAt(0) ?? 0;
    if (code === 0x68) return '\u210E';
    if (code >= 0x41 && code <= 0x5a) {
      return String.fromCodePoint(0x1d434 + code - 0x41);
    }
    if (code >= 0x61 && code <= 0x7a) {
      return String.fromCodePoint(0x1d44e + code - 0x61);
    }
    if (code === 0x131) return String.fromCodePoint(0x1d6a4);
    if (code === 0x237) return String.fromCodePoint(0x1d6a5);
    if (code >= 0x391 && code <= 0x3a1) {
      return String.fromCodePoint(0x1d6e2 + code - 0x391);
    }
    if (code === 0x3f4) return String.fromCodePoint(0x1d6f3);
    if (code >= 0x3a3 && code <= 0x3a9) {
      return String.fromCodePoint(0x1d6f4 + code - 0x3a3);
    }
    if (code === 0x2207) return String.fromCodePoint(0x1d6fb);
    if (code >= 0x3b1 && code <= 0x3c1) {
      return String.fromCodePoint(0x1d6fc + code - 0x3b1);
    }
    if (code === 0x3c2) return String.fromCodePoint(0x1d70d);
    if (code >= 0x3c3 && code <= 0x3c9) {
      return String.fromCodePoint(0x1d70e + code - 0x3c3);
    }
    var extra: Record<number, number> = {
      0x2202: 0x1d715,
      0x3f5: 0x1d716,
      0x3d1: 0x1d717,
      0x3f0: 0x1d718,
      0x3d5: 0x1d719,
      0x3f1: 0x1d71a,
      0x3d6: 0x1d71b,
    };
    var mapped = extra[code];
    if (mapped !== undefined) return String.fromCodePoint(mapped);
    return character;
  }
  function mathAutoText(text: string): string {
    var output = '';
    for (var index = 0; index < text.length; index++) {
      var code = text.charCodeAt(index);
      if (code >= 0xd800 && code <= 0xdbff && index + 1 < text.length) {
        output += mathAutoCharacter(text.slice(index, index + 2));
        index++;
      } else {
        output += mathAutoCharacter(text.charAt(index));
      }
    }
    return output;
  }
  Object.defineProperty(Selection.prototype, 'toString', {
    value: function (this: SelectionObject) {
      if (
        this.__shadowVisible !== true &&
        this.__range !== null &&
        rangeTouchesShadow(this.__range)
      ) {
        return '';
      }
      if (this.__range === null) {
        // A focused text control owns the selection: its selected text is what
        // `toString()` answers, even when the document has no range.
        var controlText =
          typeof host.__zipControlSelectionText === 'function'
            ? host.__zipControlSelectionText()
            : null;
        return controlText === null || controlText === undefined ? '' : String(controlText);
      }
      var text = String(this.__range);
      try {
        var start = this.__range.startContainer;
        var end = this.__range.endContainer;
        if (
          start === end &&
          start !== null &&
          (start as NodeLike).nodeType === 3 &&
          typeof (globalThis as unknown as { getComputedStyle?: unknown }).getComputedStyle ===
            'function'
        ) {
          var parent = (start as NodeLike).parentElement as NodeLike | null | undefined;
          if (
            parent !== null &&
            parent !== undefined &&
            parent.namespaceURI === 'http://www.w3.org/1998/Math/MathML'
          ) {
            var computed = (
              globalThis as unknown as {
                getComputedStyle(element: object): { getPropertyValue(name: string): string };
              }
            ).getComputedStyle(parent);
            if (
              computed !== null &&
              computed !== undefined &&
              computed.getPropertyValue('text-transform') === 'math-auto'
            ) {
              return mathAutoText(text);
            }
          }
        }
      } catch (error) {}
      return text;
    },
    writable: true,
    configurable: true,
  });

  var selection = new Selection(TOKEN);

  (globalThis as unknown as Record<string, unknown>)['Selection'] = Selection;
  host.__zipSelection = selection;
  (globalThis as unknown as Record<string, unknown>)['getSelection'] = function () {
    return selection;
  };
})();
