// Marker geometry, container unions, use references and getBBox installation.

import type { BBoxOptions, SvgElement } from './geometry-types';
import { API, SVG_NS } from './geometry-api';
import { checkNodeIntersection, getIntersectionList, rectOf } from './geometry-hit';
import { makeBBox } from './geometry-boxes';
import { transformGeometry } from './geometry-transform';

function namedOperation(
  name: string,
  length: number,
  body: (this: unknown, ...args: unknown[]) => unknown,
): (this: unknown, ...args: unknown[]) => unknown {
  var wrapper = function (this: unknown) {
    if (arguments.length < length) {
      throw new TypeError(name + ' needs ' + length + ' arguments.');
    }
    return body.apply(this, arguments as unknown as unknown[]);
  };
  Object.defineProperty(wrapper, 'name', { value: name, configurable: true });
  Object.defineProperty(wrapper, 'length', { value: length, configurable: true });
  return wrapper;
}
function svgRoot(element: unknown): SvgElement {
  if (
    element === null ||
    typeof element !== 'object' ||
    (element as SvgElement).namespaceURI !== SVG_NS ||
    (element as SvgElement).localName !== 'svg'
  ) {
    throw new TypeError('Illegal invocation');
  }
  return element as SvgElement;
}
var SVG_ROOT_PROTO = globalThis.SVGSVGElement.prototype;
Object.defineProperty(SVG_ROOT_PROTO, 'checkIntersection', {
  configurable: true,
  enumerable: true,
  writable: true,
  value: namedOperation('checkIntersection', 2, function (element, rect) {
    svgRoot(this);
    if (element === null || element === undefined || typeof element !== 'object') {
      throw new TypeError('checkIntersection requires an Element');
    }
    var query = rectOf(rect);
    if (query === null) return false;
    return checkNodeIntersection(element as SvgElement, query, [1, 0, 0, 1, 0, 0]);
  }),
});
Object.defineProperty(SVG_ROOT_PROTO, 'checkEnclosure', {
  configurable: true,
  enumerable: true,
  writable: true,
  value: namedOperation('checkEnclosure', 2, function (element, rect) {
    svgRoot(this);
    if (element === null || element === undefined || typeof element !== 'object') {
      throw new TypeError('checkEnclosure requires an Element');
    }
    return true;
  }),
});
Object.defineProperty(SVG_ROOT_PROTO, 'getIntersectionList', {
  configurable: true,
  enumerable: true,
  writable: true,
  value: namedOperation('getIntersectionList', 2, function (rect, referenceElement) {
    svgRoot(this);
    return getIntersectionList(
      this as unknown as SvgElement,
      rect,
      referenceElement as SvgElement | null | undefined,
    );
  }),
});

API.transformGeometry = transformGeometry;

Object.defineProperty(globalThis.SVGGraphicsElement.prototype, 'getBBox', {
  configurable: true,
  enumerable: true,
  writable: true,
  value: namedOperation('getBBox', 0, function () {
    if (this === null || typeof this !== 'object' || (this as SvgElement).namespaceURI !== SVG_NS) {
      throw new TypeError('Illegal invocation');
    }
    return makeBBox(
      this as SvgElement,
      arguments.length > 0 ? (arguments[0] as BBoxOptions | undefined) : undefined,
    );
  }),
});
