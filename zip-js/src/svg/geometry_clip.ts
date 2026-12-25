// Clip-path resolution and bounding-box clipping for SVG geometry.
import { host as zipHost } from 'zip:host';
(function () {
  'use strict';

  interface SvgClipBox {
    x: number;
    y: number;
    width: number;
    height: number;
  }
  interface SvgClipElement {
    namespaceURI?: string | null;
    localName?: string;
    ownerDocument?: SvgClipDocument | null;
    children?: ArrayLike<SvgClipElement> | null;
    getAttribute(name: string): string | null;
    getAttributeNS?(namespace: string, name: string): string | null;
  }
  interface SvgClipDocument {
    documentElement?: SvgClipElement | null;
    getElementById?(id: string): SvgClipElement | null;
  }
  interface SvgClipScale {
    sx: number;
    sy: number;
    ox: number;
    oy: number;
  }
  interface SvgClipOffset {
    x: number;
    y: number;
  }
  interface SvgClipOptions {
    clipped: boolean;
    [key: string]: unknown;
  }
  interface SvgClipAPI {
    SVG_NS: string;
    XLINK_NS: string;
    boxOf(x: number, y: number, width: number, height: number): SvgClipBox;
    parseNumberText(text: unknown, basis?: unknown): number | null;
    attrLength(element: unknown, name: string, fallback: number): number;
    presentation(element: unknown, name: string): string | null;
    isDisplayNone(element: unknown): boolean;
    unionTwo(first: SvgClipBox | null, second: SvgClipBox | null): SvgClipBox | null;
    intersectBox(first: SvgClipBox, second: SvgClipBox): SvgClipBox | null;
    translateBox(box: SvgClipBox, x: number, y: number): SvgClipBox;
    transformBox(box: SvgClipBox, matrix: unknown): SvgClipBox;
    elementTransform(element: unknown): unknown | null;
    shapeFillBox(element: SvgClipElement, scale: SvgClipScale): SvgClipBox | null;
    parseUrlId?: (value: unknown) => string | null;
    findByPrefix?: (value: unknown) => string | null;
    hrefOf?: (element: SvgClipElement) => string | null;
    findById?: (element: SvgClipElement, id: string) => SvgClipElement | null;
    applyClipReference?: unknown;
    applyClipping?: unknown;
  }
  var API = zipHost.__zipSvgGeometryAPI as unknown as SvgClipAPI;
  var SVG_NS = API.SVG_NS;
  var XLINK_NS = API.XLINK_NS;
  var boxOf = API.boxOf;
  var parseNumberText = API.parseNumberText;
  var attrLength = API.attrLength;
  var presentation = API.presentation;
  var isDisplayNone = API.isDisplayNone;
  var unionTwo = API.unionTwo;
  var intersectBox = API.intersectBox;
  var translateBox = API.translateBox;
  var transformBox = API.transformBox;
  var elementTransform = API.elementTransform;
  var shapeFillBox = API.shapeFillBox;

  function parseUrlId(value: unknown): string | null {
    if (value === null || value === undefined) return null;
    var match = /url\(\s*([^)]*?)\s*\)/i.exec(String(value));
    if (match === null) return null;
    var inner = match[1]!.replace(/^\s+|\s+$/g, '');
    if (
      inner.length >= 2 &&
      ((inner.charAt(0) === "'" && inner.charAt(inner.length - 1) === "'") ||
        (inner.charAt(0) === '"' && inner.charAt(inner.length - 1) === '"'))
    ) {
      inner = inner.slice(1, -1).replace(/^\s+|\s+$/g, '');
    }
    var hash = inner.lastIndexOf('#');
    if (hash >= 0) inner = inner.slice(hash + 1);
    return inner === '' ? null : inner;
  }
  function findByPrefix(value: unknown): string | null {
    if (value === null || value === undefined) return null;
    var text = String(value).trim();
    if (text === '') return null;
    var hash = text.indexOf('#');
    if (hash >= 0) return text.slice(hash + 1);
    return text.charAt(0) === '#' ? text.slice(1) : null;
  }
  function hrefOf(element: SvgClipElement): string | null {
    var href = element.getAttribute('href');
    if (href !== null && href !== undefined) return href;
    try {
      href = (element.getAttributeNS as
        | ((namespace: string, name: string) => string | null)
        | undefined)!(XLINK_NS, 'href');
    } catch (error) {
      href = null;
    }
    if (href !== null && href !== undefined) return href;
    return element.getAttribute('xlink:href');
  }
  function findById(element: SvgClipElement, id: string): SvgClipElement | null {
    var doc =
      (element.ownerDocument as SvgClipDocument | null | undefined) ||
      (globalThis.document as unknown as SvgClipDocument);
    if (doc !== null && doc !== undefined && typeof doc.getElementById === 'function') {
      var found = doc.getElementById(id);
      if (found !== null && found !== undefined) return found;
    }
    var root: SvgClipElement = doc && doc.documentElement ? doc.documentElement : element;
    return searchTree(root, id);
  }
  function searchTree(node: SvgClipElement | null | undefined, id: string): SvgClipElement | null {
    if (node === null || node === undefined || (node as { nodeType?: number }).nodeType !== 1)
      return null;
    if (node.getAttribute('id') === id) return node;
    var children = node.children;
    if (children === null || children === undefined) return null;
    for (var index = 0; index < children.length; index++) {
      var found = searchTree(children[index]!, id);
      if (found !== null) return found;
    }
    return null;
  }

  function clipRectBox(
    referenceBox: SvgClipBox | null | undefined,
    value: unknown,
  ): SvgClipBox | null {
    if (referenceBox === null || referenceBox === undefined) return null;
    var match = /^\s*rect\s*\(([^)]*)\)\s*$/i.exec(String(value));
    if (match === null) return null;
    var parts = match[1]!.split(/[\s,]+/).filter(function (item: string): boolean {
      return item !== '';
    });
    if (parts.length < 4) return null;
    var top = parseNumberText(parts[0]!);
    var right = parseNumberText(parts[1]!);
    var bottom = parseNumberText(parts[2]!);
    var left = parseNumberText(parts[3]!);
    if (top === null || right === null || bottom === null || left === null) return null;
    var x = referenceBox.x + left;
    var y = referenceBox.y + top;
    var width = right - left;
    var height = bottom - top;
    if (!(width > 0) || !(height > 0)) return null;
    return boxOf(x, y, width, height);
  }
  function applyClipReference(
    element: SvgClipElement,
    box: SvgClipBox | null | undefined,
    referenceBox: SvgClipBox | null | undefined,
    offset: SvgClipOffset,
    options: SvgClipOptions,
  ): SvgClipBox | null {
    if (box === null || box === undefined) return null;
    var value = presentation(element, 'clip-path');
    if (value === null || value === undefined) return box;
    if (/^\s*none\s*$/i.test(String(value))) return box;
    var id = parseUrlId(value);
    if (id === null) return box;
    var target = findById(element, id);
    if (target === null || target === undefined) return box;
    if (target.localName !== 'clipPath') return null;
    var clipBox: SvgClipBox | null = computeClipPathBox(target, referenceBox, offset, options);
    if (clipBox === null) return null;
    return intersectBox(box, clipBox);
  }
  function applyClipping(
    element: SvgClipElement,
    box: SvgClipBox | null | undefined,
    referenceBox: SvgClipBox | null | undefined,
    offset: SvgClipOffset,
    options: SvgClipOptions,
  ): SvgClipBox | null | undefined {
    if (!options.clipped || box === null || box === undefined) return box;
    var clip = presentation(element, 'clip');
    if (clip !== null && clip !== undefined && !/^\s*auto\s*$/i.test(String(clip))) {
      var clipBox = clipRectBox(referenceBox, clip);
      if (clipBox === null) return null;
      box = intersectBox(box, clipBox);
      if (box === null) return null;
    }
    return applyClipReference(element, box, referenceBox, offset, options);
  }

  function computeClipChildBox(
    child: SvgClipElement,
    scale: SvgClipScale,
    offset: SvgClipOffset,
    referenceBox: SvgClipBox | null | undefined,
    options: SvgClipOptions,
  ): SvgClipBox | null {
    if (child.namespaceURI !== SVG_NS || isDisplayNone(child)) return null;
    var name = child.localName;
    var result: SvgClipBox | null = null;
    if (name === 'g') {
      var children = child.children;
      if (children !== null && children !== undefined) {
        for (var index = 0; index < children.length; index++) {
          result = unionTwo(
            result,
            computeClipChildBox(children[index]!, scale, offset, referenceBox, options),
          );
        }
      }
    } else if (name === 'use') {
      var href = hrefOf(child);
      var id = (findByPrefix as (value: unknown) => string | null)(href);
      if (id !== null) {
        var target = findById(child, id);
        if (target !== null && target !== undefined) {
          result = shapeFillBox(target, scale);
          if (result !== null) {
            var ux = attrLength(child, 'x', 0) * scale.sx;
            var uy = attrLength(child, 'y', 0) * scale.sy;
            result = translateBox(result, ux, uy);
          }
        }
      }
    } else {
      result = shapeFillBox(child, scale);
    }
    if (result === null) return null;
    var matrix = elementTransform(child);
    if (matrix !== null) result = transformBox(result, matrix);
    return applyClipReference(child, result, result, offset, options);
  }

  function computeClipPathBox(
    clipElement: SvgClipElement,
    referenceBox: SvgClipBox | null | undefined,
    offset: SvgClipOffset,
    options: SvgClipOptions,
  ): SvgClipBox | null {
    var units = clipElement.getAttribute('clipPathUnits');
    var scale: SvgClipScale;
    if (units === 'objectBoundingBox') {
      if (
        referenceBox === null ||
        referenceBox === undefined ||
        !(referenceBox.width > 0) ||
        !(referenceBox.height > 0)
      )
        return null;
      scale = {
        sx: referenceBox.width,
        sy: referenceBox.height,
        ox: referenceBox.x,
        oy: referenceBox.y,
      };
    } else {
      scale = { sx: 1, sy: 1, ox: offset.x, oy: offset.y };
    }
    var result: SvgClipBox | null = null;
    var children = clipElement.children;
    if (children !== null && children !== undefined) {
      for (var index = 0; index < children.length; index++) {
        result = unionTwo(
          result,
          computeClipChildBox(children[index]!, scale, offset, referenceBox, options),
        );
      }
    }
    if (result === null) return null;
    var clipTransform = elementTransform(clipElement);
    if (clipTransform !== null) result = transformBox(result, clipTransform);
    return applyClipReference(clipElement, result, referenceBox, offset, options);
  }

  API.parseUrlId = parseUrlId;
  API.findByPrefix = findByPrefix;
  API.hrefOf = hrefOf;
  API.findById = findById;
  API.applyClipReference = applyClipReference;
  API.applyClipping = applyClipping;
})();
