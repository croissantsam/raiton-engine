// Element metrics, scrolling and the public geometry API.

import type { RectList, SvgGeometryAPI, TreeNode } from './types';
import { API, HTML_NS, MATHML_NS, SVG_NS } from './context';
import { parseLength, styleValue } from './style';
import { viewportRect } from './viewport';
import { SCROLL, inSkippedSubtree, layoutDocumentBoxes, scrollsOverflow } from './layout';
import { imageNaturalSize } from '../../../shared/image-natural-size';
import { syncFrameViewport } from '../../../shared/frame-viewport';
export function clientRect(x: number, y: number, width: number, height: number) {
  return {
    x: x,
    y: y,
    width: width,
    height: height,
    top: y,
    left: x,
    right: x + width,
    bottom: y + height,
    toJSON: function () {
      return {
        x: this.x,
        y: this.y,
        width: this.width,
        height: this.height,
        top: this.top,
        left: this.left,
        right: this.right,
        bottom: this.bottom,
      };
    },
  };
}
export function transformedRect(
  box: { x: number; y: number; width: number; height: number },
  matrix: { a: number; b: number; c: number; d: number; e: number; f: number },
) {
  var points: Array<[number, number]> = [
    [box.x, box.y],
    [box.x + box.width, box.y],
    [box.x, box.y + box.height],
    [box.x + box.width, box.y + box.height],
  ];
  var minX = Infinity,
    minY = Infinity,
    maxX = -Infinity,
    maxY = -Infinity;
  for (var index = 0; index < points.length; index++) {
    var x = matrix.a * points[index]![0] + matrix.c * points[index]![1] + matrix.e;
    var y = matrix.b * points[index]![0] + matrix.d * points[index]![1] + matrix.f;
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
  }
  return boxOf(minX, minY, maxX - minX, maxY - minY);
}
export function boxOf(x: number, y: number, width: number, height: number) {
  return { x: x, y: y, width: width, height: height };
}
function scrolledRect(
  element: TreeNode,
  box: { x: number; y: number; width: number; height: number },
) {
  if (styleValue(element, 'position').toLowerCase() === 'fixed') return box;
  var dx = 0;
  var dy = 0;
  var node = element.parentElement || (element.parentNode as TreeNode | null);
  var doc = element.ownerDocument as unknown as {
    documentElement?: TreeNode | null;
    scrollingElement?: TreeNode | null;
  } | null;
  while (node !== null && node !== undefined && node.nodeType === 1) {
    if (scrollsOverflow(node)) {
      if (doc && (node === doc.scrollingElement || node === doc.documentElement)) {
        dx += Number((globalThis as unknown as { scrollX?: number }).scrollX) || 0;
        dy += Number((globalThis as unknown as { scrollY?: number }).scrollY) || 0;
      } else {
        var state = SCROLL.get(node);
        if (state !== undefined) {
          dx += state.left || 0;
          dy += state.top || 0;
        }
      }
    }
    node = node.parentElement || (node.parentNode as TreeNode | null);
  }
  if (dx === 0 && dy === 0) return box;
  return boxOf(box.x - dx, box.y - dy, box.width, box.height);
}
// Applies the CSS transform property, or an SVG transform attribute, to one
// border box. The result is the painted border box of the element in the
// coordinates of its containing block.
function transformedBox(
  element: TreeNode,
  box: { x: number; y: number; width: number; height: number },
) {
  var resultBox = boxOf(box.x, box.y, box.width, box.height);
  var appliedCss = false;
  var transformText = styleValue(element, 'transform');
  if (
    transformText !== '' &&
    transformText.toLowerCase() !== 'none' &&
    typeof API.parseCssTransform === 'function'
  ) {
    var matrix:
      | { a: number; b: number; c: number; d: number; e: number; f: number }
      | number[]
      | null = API.parseCssTransform(transformText, resultBox);
    if (Array.isArray(matrix)) {
      matrix = {
        a: matrix[0]!,
        b: matrix[1]!,
        c: matrix[2]!,
        d: matrix[3]!,
        e: matrix[4]!,
        f: matrix[5]!,
      };
    }
    if (matrix !== null) {
      resultBox = transformedRect(resultBox, matrix);
      appliedCss = true;
    }
  }
  if (!appliedCss && element.namespaceURI === SVG_NS && typeof API.parseTransform === 'function') {
    var transformAttribute = element.getAttribute('transform');
    if (
      transformAttribute !== null &&
      transformAttribute !== undefined &&
      String(transformAttribute).trim() !== ''
    ) {
      var svgMatrix = API.parseTransform(transformAttribute);
      if (svgMatrix !== null) {
        resultBox = transformedRect(resultBox, {
          a: svgMatrix[0]!,
          b: svgMatrix[1]!,
          c: svgMatrix[2]!,
          d: svgMatrix[3]!,
          e: svgMatrix[4]!,
          f: svgMatrix[5]!,
        });
      }
    }
  }
  return resultBox;
}
export function elementClientRect(element: TreeNode) {
  if (element.isConnected !== true) return null;
  if (element.localName === 'iframe' || element.localName === 'frame') {
    syncFrameViewport(element);
  }
  if (inSkippedSubtree(element)) return null;
  var boxes = layoutDocumentBoxes(element);
  var box = boxes.get(element);
  if (box !== undefined) {
    return scrolledRect(element, transformedBox(element, box));
  }
  if (element.namespaceURI !== SVG_NS) return null;
  if (typeof element.getBBox !== 'function') return null;
  var bbox = element.getBBox({ fill: true, stroke: true, markers: true });
  if (bbox === null || bbox === undefined) return null;
  var local = boxOf(bbox.x, bbox.y, bbox.width, bbox.height);
  if (typeof element.getScreenCTM === 'function') {
    var matrix:
      | { a: number; b: number; c: number; d: number; e: number; f: number }
      | number[]
      | null = element.getScreenCTM();
    if (matrix !== null && matrix !== undefined) {
      return scrolledRect(
        element,
        transformedRect(
          local,
          matrix as unknown as { a: number; b: number; c: number; d: number; e: number; f: number },
        ),
      );
    }
  }
  return scrolledRect(element, local);
}
export var previousRect = Object.getOwnPropertyDescriptor(
  Element.prototype,
  'getBoundingClientRect',
);
Object.defineProperty(Element.prototype, 'getBoundingClientRect', {
  configurable: true,
  enumerable: true,
  writable: true,
  value: function () {
    if (this !== null && typeof this === 'object' && this.nodeType === 1) {
      var box = elementClientRect(this);
      if (box !== null) return clientRect(box.x, box.y, box.width, box.height);
    }
    if (previousRect && typeof previousRect.value === 'function') {
      return previousRect.value.apply(this, arguments);
    }
    return clientRect(0, 0, 0, 0);
  },
});
export var previousRects = Object.getOwnPropertyDescriptor(Element.prototype, 'getClientRects');
Object.defineProperty(Element.prototype, 'getClientRects', {
  configurable: true,
  enumerable: true,
  writable: true,
  value: function () {
    if (this !== null && typeof this === 'object' && this.nodeType === 1) {
      if (
        this.namespaceURI === SVG_NS ||
        this.namespaceURI === HTML_NS ||
        this.namespaceURI === MATHML_NS
      ) {
        var box = elementClientRect(this);
        if (box === null) {
          var empty: RectList = [];
          empty.item = function (index) {
            return this[index]! || null;
          };
          return empty;
        }
        var rect = clientRect(box.x, box.y, box.width, box.height);
        var list: RectList = [rect];
        list.item = function (index) {
          return this[index]! || null;
        };
        return list;
      }
    }
    if (previousRects && typeof previousRects.value === 'function') {
      return previousRects.value.apply(this, arguments);
    }
    var list: RectList = [clientRect(0, 0, 0, 0)];
    list.item = function (index) {
      return this[index]! || null;
    };
    return list;
  },
});

export function offsetBox(element: TreeNode) {
  if (!element || typeof element.getBoundingClientRect !== 'function') {
    return { left: 0, top: 0, width: 0, height: 0 };
  }
  var rect = element.getBoundingClientRect();
  var parent = element.offsetParent || element.parentElement;
  var left = rect.left;
  var top = rect.top;
  if (parent && typeof parent.getBoundingClientRect === 'function') {
    var prect = parent.getBoundingClientRect();
    // An inline offset parent measures from its border edge; a block one from
    // its padding edge.
    if (styleValue(parent, 'display').toLowerCase() === 'inline') {
      left -= prect.left;
      top -= prect.top;
    } else {
      left -= prect.left + (parent.clientLeft || 0);
      top -= prect.top + (parent.clientTop || 0);
    }
  }
  return { left: left, top: top, width: rect.width, height: rect.height };
}
Object.defineProperty(Element.prototype, 'offsetParent', {
  configurable: true,
  enumerable: true,
  get: function () {
    if (this === null || typeof this !== 'object' || this.nodeType !== 1) return null;
    var ownPosition = styleValue(this, 'position').toLowerCase();
    var parent = this.parentElement;
    while (parent !== null && parent !== undefined) {
      if (parent.localName === 'foreignObject') return parent;
      var position = styleValue(parent, 'position').toLowerCase();
      if (
        ownPosition !== 'fixed' &&
        (position === 'absolute' ||
          position === 'relative' ||
          position === 'fixed' ||
          position === 'sticky' ||
          parent.localName === 'body' ||
          parent.localName === 'html')
      ) {
        return parent;
      }
      parent = parent.parentElement;
    }
    return null;
  },
});
['offsetWidth', 'offsetHeight', 'offsetLeft', 'offsetTop'].forEach(function (name) {
  var prop: keyof { left: number; top: number; width: number; height: number } =
    name === 'offsetWidth'
      ? 'width'
      : name === 'offsetHeight'
        ? 'height'
        : name === 'offsetLeft'
          ? 'left'
          : 'top';
  Object.defineProperty(Element.prototype, name, {
    configurable: true,
    enumerable: true,
    get: function () {
      if (this === null || typeof this !== 'object' || this.nodeType !== 1) return 0;
      var box = offsetBox(this);
      return Math.round(box[prop]!);
    },
  });
});

export function clientSize(element: TreeNode, axis: string) {
  if (element === null || typeof element !== 'object' || element.nodeType !== 1) return 0;
  if (element.localName === 'iframe' || element.localName === 'frame') {
    syncFrameViewport(element);
  }
  if (element.localName === 'img') {
    var natural: Record<string, number> | null = null;
    try {
      natural = imageNaturalSize(element) as Record<string, number> | null;
    } catch (error) {
      natural = null;
    }
    if (natural !== null && natural !== undefined && natural[axis]! > 0) {
      var attribute = element.getAttribute(axis === 'width' ? 'width' : 'height');
      if (attribute === null || String(attribute).trim() === '') {
        return Math.round(natural[axis]!);
      }
    }
  }
  var layoutBox = layoutDocumentBoxes(element).get(element);
  if (layoutBox === undefined) return 0;
  // A table reports its border box here: its client size matches its offset
  // size in the cssom-view cases.
  if (element.localName === 'table') {
    return Math.round(axis === 'width' ? layoutBox.width : layoutBox.height);
  }
  var paddingBox = layoutBox.paddingBox;
  if (paddingBox !== undefined && paddingBox !== null) {
    return Math.round(axis === 'width' ? paddingBox.width : paddingBox.height);
  }
  return Math.round(axis === 'width' ? layoutBox.width : layoutBox.height);
}
['clientWidth', 'clientHeight'].forEach(function (name) {
  var axis = name === 'clientWidth' ? 'width' : 'height';
  Object.defineProperty(Element.prototype, name, {
    configurable: true,
    enumerable: true,
    get: function () {
      return clientSize(this, axis);
    },
  });
});
['clientLeft', 'clientTop'].forEach(function (name) {
  var axis = name === 'clientLeft' ? 'left' : 'top';
  Object.defineProperty(Element.prototype, name, {
    configurable: true,
    enumerable: true,
    get: function () {
      if (this === null || typeof this !== 'object' || this.nodeType !== 1) return 0;
      var layoutBox = layoutDocumentBoxes(this).get(this);
      if (layoutBox === undefined || !layoutBox.border) return 0;
      return Math.round(layoutBox.border[axis as 'left' | 'top'] || 0);
    },
  });
});

function scrollsReversed(element: unknown, horizontal: boolean): boolean {
  if (element === null || typeof element !== 'object' || (element as TreeNode).nodeType !== 1) {
    return false;
  }
  var node = element as TreeNode;
  var doc = node.ownerDocument as unknown as {
    documentElement?: TreeNode | null;
    body?: TreeNode | null;
    scrollingElement?: TreeNode | null;
  } | null;
  var isRoot = !!(doc && (node === doc.scrollingElement || node === doc.documentElement));
  // The viewport takes its principal writing mode from the body when the
  // page has one, so scroll direction follows the body's values on the root.
  var styleNode = isRoot && doc && doc.body ? doc.body : node;
  var writingMode = (
    styleValue(styleNode, 'writing-mode') || styleValue(node, 'writing-mode')
  ).toLowerCase();
  var direction = (
    styleValue(styleNode, 'direction') || styleValue(node, 'direction')
  ).toLowerCase();
  var verticalWriting =
    writingMode === 'vertical-rl' ||
    writingMode === 'vertical-lr' ||
    writingMode === 'sideways-rl' ||
    writingMode === 'sideways-lr';
  if (horizontal) {
    if (verticalWriting) {
      return writingMode === 'vertical-rl' || writingMode === 'sideways-rl';
    }
    return direction === 'rtl';
  }
  if (writingMode === 'sideways-lr') return true;
  return verticalWriting && direction === 'rtl';
}
function clampScroll(element: unknown, horizontal: boolean, value: unknown): number {
  var number = Number(value);
  if (!isFinite(number)) number = 0;
  var max = Math.max(
    0,
    scrollSize(element as TreeNode, horizontal) -
      clientSize(element as TreeNode, horizontal ? 'width' : 'height'),
  );
  if (scrollsReversed(element, horizontal)) return Math.min(0, Math.max(-max, number));
  return Math.min(max, Math.max(0, number));
}
Object.defineProperty(Element.prototype, 'scrollTop', {
  configurable: true,
  enumerable: true,
  get: function () {
    var doc = this && this.ownerDocument;
    if (
      doc &&
      (this === doc.documentElement || this === doc.scrollingElement) &&
      typeof globalThis.scrollY === 'number'
    ) {
      return globalThis.scrollY;
    }
    var value = SCROLL.get(this);
    return value && typeof value.top === 'number' ? value.top : 0;
  },
  set: function (value) {
    var doc = this && this.ownerDocument;
    var clamped = clampScroll(this, false, value);
    if (
      doc &&
      (this === doc.documentElement || this === doc.scrollingElement) &&
      typeof globalThis.scrollTo === 'function'
    ) {
      void globalThis.scrollTo(
        typeof globalThis.scrollX === 'number' ? globalThis.scrollX : 0,
        clamped,
      );
      return;
    }
    var state = SCROLL.get(this) || { top: 0, left: 0 };
    state.top = clamped;
    SCROLL.set(this, state);
  },
});
Object.defineProperty(Element.prototype, 'scrollLeft', {
  configurable: true,
  enumerable: true,
  get: function () {
    var doc = this && this.ownerDocument;
    if (
      doc &&
      (this === doc.documentElement || this === doc.scrollingElement) &&
      typeof globalThis.scrollX === 'number'
    ) {
      return globalThis.scrollX;
    }
    var value = SCROLL.get(this);
    return value && typeof value.left === 'number' ? value.left : 0;
  },
  set: function (value) {
    var doc = this && this.ownerDocument;
    var clamped = clampScroll(this, true, value);
    if (
      doc &&
      (this === doc.documentElement || this === doc.scrollingElement) &&
      typeof globalThis.scrollTo === 'function'
    ) {
      void globalThis.scrollTo(
        clamped,
        typeof globalThis.scrollY === 'number' ? globalThis.scrollY : 0,
      );
      return;
    }
    var state = SCROLL.get(this) || { top: 0, left: 0 };
    state.left = clamped;
    SCROLL.set(this, state);
  },
});
export function scrollSize(element: TreeNode, horizontal: boolean) {
  var boxes = layoutDocumentBoxes(element);
  var own = boxes.get(element);
  var paddingBox = own !== undefined && own.paddingBox !== undefined ? own.paddingBox : null;
  var originX = paddingBox !== null ? paddingBox.x : own !== undefined ? own.x : 0;
  var originY = paddingBox !== null ? paddingBox.y : own !== undefined ? own.y : 0;
  var baseWidth = paddingBox !== null ? paddingBox.width : own !== undefined ? own.width : 0;
  var baseHeight = paddingBox !== null ? paddingBox.height : own !== undefined ? own.height : 0;
  var extent = 0;
  var padLeft = own !== undefined && own.padding ? own.padding.left : 0;
  var padRight = own !== undefined && own.padding ? own.padding.right : 0;
  var padBottom = own !== undefined && own.padding ? own.padding.bottom : 0;
  var horizontalRtl = horizontal && scrollsReversed(element, true);
  var contentStart =
    own !== undefined && own.padding
      ? horizontalRtl
        ? originX + baseWidth - padRight
        : originX + padLeft
      : originX;
  if (horizontal) {
    extent = Math.max(0, baseWidth - padLeft - padRight);
  }
  var all: ArrayLike<TreeNode> =
    typeof element.querySelectorAll === 'function' ? element.querySelectorAll('*') : [];
  for (var index = 0; index < all.length; index++) {
    var child = all[index]!;
    var childBox = boxes.get(child);
    if (childBox === undefined) continue;
    var painted = transformedBox(child, childBox);
    if (horizontal) {
      var reach = horizontalRtl
        ? contentStart - painted.x
        : painted.x + painted.width - contentStart;
      if (reach > extent) extent = reach;
    } else {
      var bottom = painted.y + painted.height - originY;
      if (bottom > extent) extent = bottom;
    }
  }
  var doc = element.ownerDocument as unknown as {
    documentElement?: TreeNode | null;
    scrollingElement?: TreeNode | null;
  } | null;
  var root = !!(doc && (element === doc.scrollingElement || element === doc.documentElement));
  if (root) {
    var widthBasis = (globalThis as unknown as { innerWidth?: number }).innerWidth || 1024;
    var heightBasis = (globalThis as unknown as { innerHeight?: number }).innerHeight || 768;
    padRight += parseLength(styleValue(element, 'padding-right'), widthBasis) || 0;
    padBottom += parseLength(styleValue(element, 'padding-bottom'), heightBasis) || 0;
    var baseWidthRoot = Math.max(baseWidth, extent);
    var baseHeightRoot = Math.max(baseHeight, extent);
    return horizontal ? baseWidthRoot + padRight : baseHeightRoot + padBottom;
  }
  if (horizontal) {
    return Math.max(baseWidth, padLeft + extent + padRight);
  }
  if (extent > 0) extent += padBottom;
  return Math.max(baseHeight, extent);
}
Object.defineProperty(Element.prototype, 'scrollWidth', {
  configurable: true,
  enumerable: true,
  get: function () {
    return scrollSize(this, true);
  },
});
Object.defineProperty(Element.prototype, 'scrollHeight', {
  configurable: true,
  enumerable: true,
  get: function () {
    return scrollSize(this, false);
  },
});
Object.defineProperty(Element.prototype, 'scrollIntoView', {
  configurable: true,
  enumerable: true,
  writable: true,
  value: function () {
    if (this === null || typeof this !== 'object' || this.nodeType !== 1) return;
    var rect = elementClientRect(this);
    if (rect === null) return;
    var node = this.parentNode;
    while (node !== null && node !== undefined && node.nodeType === 1) {
      var overflow = styleValue(node, 'overflow');
      if (overflow === '') overflow = styleValue(node, 'overflow-y');
      if (/auto|scroll|hidden/.test(overflow)) {
        var ancestor = elementClientRect(node);
        if (ancestor !== null) {
          var state = SCROLL.get(node) || { top: 0, left: 0 };
          state.top = rect.y - ancestor.y;
          SCROLL.set(node, state);
        }
      }
      node = node.parentNode;
    }
  },
});

API.styleValue = styleValue as unknown as SvgGeometryAPI['styleValue'];
API.parseCssLength = parseLength;
API.layoutBoxes = layoutDocumentBoxes;
API.viewportRect = viewportRect;
API.elementClientRect = elementClientRect;
