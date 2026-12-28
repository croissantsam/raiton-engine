import { MATHML_NS } from './state';
import { canvasDimension, defaultDisplay, find, hiddenUntilFound, put } from './properties';
import {
  backgroundShorthandImage,
  canvasColor,
  computedBackgroundColor,
  computedColorOf,
  computedFontSizeFor,
} from './computed-values';
import { evaluateCalcNumber, evaluateMathNumberText } from './zoom-value';
import { fmtNum } from './normalize-length';
import { backgroundShorthandColor, normalizeFlexBasisComputed } from './computed-items-helpers';
import type { StyleItem } from './computed-values-types';

export function applyAppearanceValues(
  element: Element,
  items: StyleItem[],
  dialogElement: boolean,
): {
  flexCtx: {
    fontSize: number;
    rootFontSize: number;
    lineHeight: number;
    rootLineHeight: number;
    viewport: { width: number; height: number };
  };
  preFontSize: number;
  preRootFontSize: number;
  computedColor: string;
} {
  if (find(items, 'color-scheme') === -1) {
    put(items, 'color-scheme', 'normal', false);
  }
  var computedColor = computedColorOf(element, 0);
  var existingColorPosition = find(items, 'color');
  if (existingColorPosition !== -1) {
    var existingColorValue = String(items[existingColorPosition]!.value).trim();
    if (/^(?:rgb|rgba|hsl|hsla)\(/i.test(existingColorValue)) {
      computedColor = existingColorValue;
    }
  }
  put(items, 'color', computedColor, false);
  var colorPosition = find(items, 'color');
  if (colorPosition !== -1) {
    var colorMatch =
      /^rgba\(\s*([0-9]+)\s*,\s*([0-9]+)\s*,\s*([0-9]+)\s*(?:,\s*1(?:\.0+)?\s*)?\)$/i.exec(
        items[colorPosition]!.value,
      );
    if (colorMatch !== null) {
      items[colorPosition]!.value =
        'rgb(' + colorMatch[1] + ', ' + colorMatch[2] + ', ' + colorMatch[3] + ')';
    }
  }
  if (find(items, 'background-color') === -1 && find(items, 'background') === -1) {
    var defaultBackground = 'rgba(0, 0, 0, 0)';
    if (
      element.namespaceURI === MATHML_NS &&
      String(element.localName || '').toLowerCase() === 'merror'
    ) {
      defaultBackground = 'rgb(255, 255, 224)';
    }
    put(items, 'background-color', dialogElement ? 'Canvas' : defaultBackground, false);
  }
  var bgColorPosition = find(items, 'background-color');
  var bgPosition = find(items, 'background');
  if (bgPosition !== -1 && (bgColorPosition === -1 || bgPosition > bgColorPosition)) {
    var bgColor = backgroundShorthandColor(items[bgPosition]!.value);
    if (bgColor !== null) {
      put(items, 'background-color', bgColor, false);
      bgColorPosition = find(items, 'background-color');
    }
  }
  if (bgColorPosition !== -1) {
    var rawBg = String(items[bgColorPosition]!.value).trim().toLowerCase();
    if (rawBg === 'canvas') {
      items[bgColorPosition]!.value = canvasColor(element);
    } else {
      var normalizedBg = computedBackgroundColor(items[bgColorPosition]!.value);
      if (normalizedBg !== null) items[bgColorPosition]!.value = normalizedBg;
    }
  }
  if (find(items, 'background-image') === -1) {
    var shorthandPos = find(items, 'background');
    var shorthandImage =
      shorthandPos !== -1 ? backgroundShorthandImage(items[shorthandPos]!.value) : 'none';
    put(items, 'background-image', shorthandImage, false);
  }
  if (find(items, 'content-visibility') === -1) {
    put(items, 'content-visibility', hiddenUntilFound(element) ? 'hidden' : 'visible', false);
  }
  if (element.namespaceURI === 'http://www.w3.org/1999/xhtml' && element.localName === 'canvas') {
    if (find(items, 'width') === -1) {
      put(items, 'width', canvasDimension(element, 'width', 300) + 'px', false);
    }
    if (find(items, 'height') === -1) {
      put(items, 'height', canvasDimension(element, 'height', 150) + 'px', false);
    }
  }
  var preFontSize = computedFontSizeFor(element);
  var rootElement = element.ownerDocument && element.ownerDocument.documentElement;
  var preRootFontSize = rootElement ? computedFontSizeFor(rootElement) : 16;
  put(items, 'font-size', fmtNum(preFontSize) + 'px', false);
  var flexCtx = {
    fontSize: preFontSize,
    rootFontSize: preRootFontSize,
    lineHeight: preFontSize * 1.2,
    rootLineHeight: preRootFontSize * 1.2,
    viewport: { width: globalThis.innerWidth || 1024, height: globalThis.innerHeight || 768 },
  };
  var flexBasisPosition = find(items, 'flex-basis');
  if (flexBasisPosition !== -1) {
    var computedFlexBasis = normalizeFlexBasisComputed(
      String(items[flexBasisPosition]!.value),
      flexCtx,
      element,
    );
    if (computedFlexBasis !== null) items[flexBasisPosition]!.value = computedFlexBasis;
  }
  var zIndexPosition = find(items, 'z-index');
  if (zIndexPosition !== -1) {
    var zIndexRaw = String(items[zIndexPosition]!.value).trim();
    if (/^[a-z-]+\(/i.test(zIndexRaw) && zIndexRaw.charAt(zIndexRaw.length - 1) === ')') {
      var zIndexValue = evaluateMathNumberText(zIndexRaw, flexCtx, element);
      if (zIndexValue !== null && isFinite(zIndexValue)) {
        items[zIndexPosition]!.value = String(Math.round(zIndexValue));
      }
    }
  }
  var orderPosition = find(items, 'order');
  if (orderPosition !== -1) {
    var orderRaw = String(items[orderPosition]!.value).trim();
    if (/^[a-z-]+\(/i.test(orderRaw) && orderRaw.charAt(orderRaw.length - 1) === ')') {
      var orderValue = evaluateMathNumberText(orderRaw, flexCtx, element);
      if (orderValue !== null && isFinite(orderValue)) {
        items[orderPosition]!.value = String(Math.round(orderValue));
      }
    }
  }
  var integerMinOneNames = ['column-count', 'orphans', 'widows'];
  for (var integerIndex = 0; integerIndex < integerMinOneNames.length; integerIndex++) {
    var integerName = integerMinOneNames[integerIndex]!;
    var integerPosition = find(items, integerName);
    if (integerPosition === -1) continue;
    var integerRaw = String(items[integerPosition]!.value).trim();
    if (!/^calc\(/i.test(integerRaw)) continue;
    var integerValue = evaluateCalcNumber(integerRaw, flexCtx, element);
    if (integerValue !== null) {
      items[integerPosition]!.value = String(Math.max(1, Math.round(integerValue)));
    }
  }
  var flexNumberNames = ['flex-grow', 'flex-shrink'];
  for (var flexNumberIndex = 0; flexNumberIndex < flexNumberNames.length; flexNumberIndex++) {
    var flexNumberName = flexNumberNames[flexNumberIndex]!;
    var flexNumberPosition = find(items, flexNumberName);
    if (flexNumberPosition === -1) continue;
    var flexNumberRaw = String(items[flexNumberPosition]!.value).trim();
    if (!/^calc\(/i.test(flexNumberRaw)) continue;
    var flexNumberValue = evaluateCalcNumber(flexNumberRaw, flexCtx, element);
    if (flexNumberValue !== null) {
      items[flexNumberPosition]!.value = fmtNum(Math.max(0, flexNumberValue));
    }
  }
  applyBaseAppearanceDefaults(element, items);
  return {
    flexCtx: flexCtx,
    preFontSize: preFontSize,
    preRootFontSize: preRootFontSize,
    computedColor: computedColor,
  };
}

export function controlTag(element: Element): string {
  if (element.namespaceURI !== 'http://www.w3.org/1999/xhtml') return '';
  return String(element.localName || '').toLowerCase();
}

export function controlType(element: Element): string {
  if (controlTag(element) !== 'input') return '';
  var raw = typeof element.getAttribute === 'function' ? element.getAttribute('type') : null;
  var lower = raw === null || raw === undefined ? '' : String(raw).trim().toLowerCase();
  return lower === '' ? 'text' : lower;
}

export function controlDisabled(element: Element): boolean {
  return typeof element.hasAttribute === 'function' && element.hasAttribute('disabled');
}

export function putDefault(
  items: StyleItem[],
  name: string,
  value: string,
): void {
  if (find(items, name) === -1) put(items, name, value, false);
}

// The control cursor of the CSS Forms base appearance: text-entry controls
// use `text`, other controls use `default` and disabled controls `not-allowed`.
export function controlCursor(element: Element, tag: string, type: string): string {
  if (controlDisabled(element)) return 'not-allowed';
  if (tag === 'textarea') return 'text';
  if (tag === 'input') {
    if (
      type === 'text' ||
      type === 'search' ||
      type === 'tel' ||
      type === 'url' ||
      type === 'email' ||
      type === 'password' ||
      type === 'number'
    ) {
      return 'text';
    }
  }
  return 'default';
}

function applyBaseAppearanceDefaults(element: Element, items: StyleItem[]): void {
  var tag = controlTag(element);
  if (tag === '') return;
  var type = controlType(element);
  if (tag === 'label') putDefault(items, 'cursor', 'default');
  if (tag === 'input' && type === 'range') putDefault(items, 'cursor', 'default');
  var appearancePosition = find(items, 'appearance');
  if (
    appearancePosition === -1 ||
    String(items[appearancePosition]!.value).trim().toLowerCase() !== 'base'
  ) {
    return;
  }
  var isControl =
    tag === 'input' ||
    tag === 'button' ||
    tag === 'select' ||
    tag === 'textarea' ||
    tag === 'meter' ||
    tag === 'progress';
  if (!isControl) return;
  putDefault(items, 'box-sizing', 'border-box');
  if (tag === 'input' && type === 'hidden') return;
  var baseDisplayPosition = find(items, 'display');
  if (baseDisplayPosition === -1) {
    put(items, 'display', 'inline-block', false);
  } else if (
    String(items[baseDisplayPosition]!.value).trim().toLowerCase() ===
    defaultDisplay(element).toLowerCase()
  ) {
    items[baseDisplayPosition]!.value = 'inline-block';
  }
  putDefault(items, 'user-select', 'auto');
  putDefault(items, 'cursor', controlCursor(element, tag, type));
  var textEntry =
    tag === 'textarea' ||
    (tag === 'input' && controlCursor(element, tag, type) === 'text');
  if (!textEntry) return;
  var sides = ['top', 'right', 'bottom', 'left'];
  for (var sideIndex = 0; sideIndex < sides.length; sideIndex++) {
    var side = sides[sideIndex]!;
    putDefault(items, 'border-' + side + '-width', '1px');
    putDefault(items, 'border-' + side + '-style', 'solid');
    putDefault(items, 'border-' + side + '-color', 'currentcolor');
  }
  putDefault(items, 'text-indent', '0px');
  putDefault(items, 'text-transform', 'none');
  putDefault(items, 'text-align', 'start');
}
