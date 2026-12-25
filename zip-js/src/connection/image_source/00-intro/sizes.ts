import { mathValue } from './css-math';
import { cssTokens, lengthValue, trimTokens, viewportSize } from './css-tokens';
import type {
  CalcValue,
  ImageDocument,
  ImageElement,
  ImageStyle,
  ImageView,
  Viewport,
} from './types';
import { asciiLower } from './util';

// --- sizes ---

export function allowsAutoSizes(img: ImageElement | null | undefined): boolean {
  if (img === null || img === undefined) return false;
  var loading = img.getAttribute('loading');
  if (loading === null || asciiLower(String(loading)) !== 'lazy') return false;
  if (!img.hasAttribute('sizes')) return false;
  var sizes = String(img.getAttribute('sizes'));
  return /^auto(?:\s*,|\s*$)/i.test(sizes);
}

export var LAST_AUTO_WIDTH = new WeakMap<ImageElement, number>();

export function isBeingRendered(img: ImageElement | null | undefined): boolean {
  if (img === null || img === undefined || img.isConnected !== true) return false;
  var document = img.ownerDocument;
  var view: ImageView =
    document && document.defaultView ? document.defaultView : (globalThis as unknown as ImageView);
  var getter: ((element: unknown) => ImageStyle | null) | null =
    view && typeof view.getComputedStyle === 'function' ? view.getComputedStyle : null;
  var element: ImageElement | null | undefined = img;
  while (element !== null && element !== undefined && element.nodeType === 1) {
    var style = null;
    if (getter !== null) {
      try {
        style = getter.call(view, element);
      } catch (error) {
        style = null;
      }
    }
    if (style !== null && String(style.display).toLowerCase() === 'none') {
      return false;
    }
    if (style === null) {
      var inline = element.getAttribute ? element.getAttribute('style') : null;
      if (inline !== null && /(?:^|;)\s*display\s*:\s*none/i.test(String(inline))) {
        return false;
      }
    }
    element = element.parentElement;
  }
  return true;
}

export function computedStyleFor(
  element: ImageElement | null | undefined,
  document: ImageDocument | null | undefined,
): ImageStyle | null {
  if (element === null || element === undefined || element.nodeType !== 1) return null;
  var view: ImageView =
    document && document.defaultView ? document.defaultView : (globalThis as unknown as ImageView);
  var getter: ((element: unknown) => ImageStyle | null) | null =
    view && typeof view.getComputedStyle === 'function'
      ? view.getComputedStyle
      : typeof globalThis.getComputedStyle === 'function'
        ? (globalThis.getComputedStyle as unknown as (element: unknown) => ImageStyle | null)
        : null;
  if (getter === null) return null;
  try {
    var style = getter.call(view, element);
    return style === undefined || style === null ? null : style;
  } catch (error) {
    return null;
  }
}

export function styleTextOf(img: ImageElement, property: string): string | null {
  var document = img.ownerDocument;
  var style = computedStyleFor(img, document);
  var text = null;
  if (style !== null) {
    try {
      text = style.getPropertyValue(property);
    } catch (error) {
      text = null;
    }
    if (text === null || text === undefined || text === '') {
      try {
        text = style[property] as string | null | undefined;
      } catch (error) {
        text = null;
      }
    }
  }
  if (text === null || text === undefined || text === '') {
    var inline = img.getAttribute('style');
    if (inline !== null && inline !== undefined) {
      var re = new RegExp('(?:^|;)\\s*' + property + '\\s*:\\s*([^;]+)', 'i');
      var match = re.exec(String(inline));
      if (match !== null) text = match[1]!.trim();
    }
  }
  if (text === null || text === undefined) return null;
  text = String(text).trim();
  if (
    text === '' ||
    asciiLower(text) === 'auto' ||
    asciiLower(text) === 'none' ||
    asciiLower(text) === 'normal'
  ) {
    return null;
  }
  return text;
}

export function resolveCssLength(
  text: unknown,
  img: ImageElement,
  axis: string,
  depth: number,
): number | null {
  if (text === null || text === undefined) return null;
  var value = String(text).trim();
  if (value === '') return null;
  var varMatch = /^var\(\s*(--[^,)]+)/.exec(value);
  if (varMatch !== null && depth < 4) {
    var custom = styleTextOf(img, varMatch[1]!.trim());
    if (custom !== null) return resolveCssLength(custom, img, axis, depth + 1);
    return null;
  }
  var percent = /^([+-]?(?:\d+\.?\d*|\.\d+))%$/.exec(value);
  if (percent !== null) {
    var baseWidth = containingBlockWidth(img, depth + 1);
    var base = baseWidth === null ? viewportSizeGlobal().width : baseWidth;
    return (base * parseFloat(percent[1]!)) / 100;
  }
  var px = /^([+-]?(?:\d+\.?\d*|\.\d+))px$/i.exec(value);
  if (px !== null) return parseFloat(px[1]!);
  var plain = /^([+-]?(?:\d+\.?\d*|\.\d+))$/.exec(value);
  if (plain !== null) return parseFloat(plain[1]!);
  var tokens = cssTokens(value);
  var trimmed = trimTokens(tokens);
  if (trimmed.length === 1) {
    var viewport = viewportSizeGlobal();
    var length = lengthValue(trimmed[0]!, viewport, 16, 16);
    if (length !== null) {
      if (!length.percent) return length.px;
      var base2 = containingBlockWidth(img, depth + 1);
      return ((base2 === null ? viewport.width : base2) * length.percent) / 100;
    }
    if (trimmed[0]!.kind === 'function' && trimmed[0]!.name === 'calc') {
      var result = mathValue(trimmed[0]!, viewport, 16, 16);
      if (result !== null && (result as CalcValue).unit === 'length')
        return (result as CalcValue).value;
    }
  }
  return null;
}

export function containingBlockWidth(element: ImageElement, depth: number): number | null {
  if (depth > 8) return null;
  var parent = element.parentElement;
  if (parent === null || parent === undefined) return viewportSizeGlobal().width;
  var tag = String(parent.localName || '');
  if (tag === 'html') return viewportSizeGlobal().width;
  var widthText = styleTextOf(parent, 'width');
  if (widthText !== null) {
    var width = resolveCssLength(widthText, parent, 'x', depth + 1);
    if (width !== null) return width;
  }
  if (tag === 'body') return viewportSizeGlobal().width;
  return containingBlockWidth(parent, depth + 1);
}

export function aspectRatioOf(img: ImageElement): number | null {
  var ratioText = styleTextOf(img, 'aspect-ratio');
  if (ratioText === null) return null;
  var parts = String(ratioText).split('/');
  var numerator = parseFloat(parts[0]!);
  var denominator = parts.length > 1 ? parseFloat(parts[1]!) : 1;
  if (!isFinite(numerator) || !isFinite(denominator) || denominator === 0 || numerator <= 0) {
    return null;
  }
  return numerator / denominator;
}

export function concreteWidth(img: ImageElement | null | undefined): number | null {
  // A layout approximation from the computed style: the width and height in
  // use (including CSS widths, logical sizes, aspect ratios and percentages).
  if (img === null || img === undefined) return null;
  var vertical = false;
  var writingMode = styleTextOf(img, 'writing-mode');
  if (writingMode !== null && /^vertical/i.test(writingMode)) vertical = true;
  var logicalInline = styleTextOf(img, 'inline-size');
  var logicalBlock = styleTextOf(img, 'block-size');
  var minInline = styleTextOf(img, 'min-inline-size');
  var minBlock = styleTextOf(img, 'min-block-size');
  var maxInline = styleTextOf(img, 'max-inline-size');
  var maxBlock = styleTextOf(img, 'max-block-size');
  var widthText = styleTextOf(img, 'width');
  var heightText = styleTextOf(img, 'height');
  var minWidthText = styleTextOf(img, 'min-width');
  var minHeightText = styleTextOf(img, 'min-height');
  var maxWidthText = styleTextOf(img, 'max-width');
  var maxHeightText = styleTextOf(img, 'max-height');
  if (logicalInline !== null) {
    if (vertical) heightText = heightText === null ? logicalInline : heightText;
    else widthText = widthText === null ? logicalInline : widthText;
  }
  if (logicalBlock !== null) {
    if (vertical) widthText = widthText === null ? logicalBlock : widthText;
    else heightText = heightText === null ? logicalBlock : heightText;
  }
  if (minInline !== null) {
    if (vertical) minHeightText = minHeightText === null ? minInline : minHeightText;
    else minWidthText = minWidthText === null ? minInline : minWidthText;
  }
  if (minBlock !== null) {
    if (vertical) minWidthText = minWidthText === null ? minBlock : minWidthText;
    else minHeightText = minHeightText === null ? minBlock : minHeightText;
  }
  if (maxInline !== null) {
    if (vertical) maxHeightText = maxHeightText === null ? maxInline : maxHeightText;
    else maxWidthText = maxWidthText === null ? maxInline : maxWidthText;
  }
  if (maxBlock !== null) {
    if (vertical) maxWidthText = maxWidthText === null ? maxBlock : maxWidthText;
    else maxHeightText = maxHeightText === null ? maxBlock : maxHeightText;
  }
  var width = widthText === null ? null : resolveCssLength(widthText, img, 'x', 0);
  var height = heightText === null ? null : resolveCssLength(heightText, img, 'y', 0);
  var ratio = aspectRatioOf(img);
  if (ratio === null) {
    var attrWidth = img.getAttribute('width');
    var attrHeight = img.getAttribute('height');
    if (attrWidth !== null && attrHeight !== null) {
      var aw = parseFloat(attrWidth);
      var ah = parseFloat(attrHeight);
      if (isFinite(aw) && isFinite(ah) && aw > 0 && ah > 0) ratio = aw / ah;
    }
  }
  if (width === null && ratio !== null) {
    var basis = height;
    if (basis === null && minHeightText !== null) {
      basis = resolveCssLength(minHeightText, img, 'y', 0);
    }
    if (basis !== null) width = basis * ratio;
  }
  if (width === null && img.hasAttribute('width')) {
    var rawWidth = String(img.getAttribute('width')).trim();
    if (/^[0-9]+(?:\.[0-9]*)?%$/.test(rawWidth)) {
      width = resolveCssLength(rawWidth, img, 'x', 0);
    } else {
      var parsedWidth = parseFloat(rawWidth);
      if (isFinite(parsedWidth) && parsedWidth >= 0) width = parsedWidth;
    }
  }
  if (width === null) width = 300;
  var minWidth = minWidthText === null ? null : resolveCssLength(minWidthText, img, 'x', 0);
  var maxWidth = maxWidthText === null ? null : resolveCssLength(maxWidthText, img, 'x', 0);
  if (maxWidth !== null && width > maxWidth) width = maxWidth;
  if (minWidth !== null && width < minWidth) width = minWidth;
  return width;
}

export function viewportSizeGlobal(): Viewport {
  var view: { innerWidth?: number; innerHeight?: number } = globalThis;
  try {
    if (globalThis.document && globalThis.document.defaultView) {
      view = globalThis.document.defaultView;
    }
  } catch (error) {}
  return viewportSize(view);
}
