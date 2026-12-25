import { DECLS, ELEMENTS, RULE_DECLS, RULE_DECL_RULES, SVG_DEFS, SVG_NS } from './state';
import { normalizeSvgSpecified } from './normalize-svg';
import { canonicalMathValue, mathValueKind } from './math-canonical';
import {
  canonicalProperty,
  isShorthand,
  prepareAlignmentValue,
  prepareFlexBasis,
  prepareGapValue,
  setShorthand,
} from './shorthands';
import { find, put } from './properties';
import type { StyleItem } from './computed-values-types';
import { textCombineUprightValue, textOrientationValue, writingModeValue } from './writing-modes';
import { isGridLonghand, prepareGridValue } from './grid';
import { CSSStyleDeclaration, handler } from './declaration-proxy';
import {
  LENGTH_MATH_PROPERTIES,
  MATH_FUNCTION,
  balanced,
  checkColor,
  checkKeyword,
  checkNumber,
  checkSize,
  checkSizeToken,
  colorTokens,
} from './declaration-grammars';
import {
  checkInsetOffset,
  checkLetterSpacing,
  checkOpacity,
  checkOutlineOffset,
  checkScale,
  checkTabSize,
  checkTimeMath,
  checkTranslate,
  checkZoom,
  prepareBackgroundImage,
} from './declaration-checks';

export function prepareDeclaration(
  name: string,
  raw: unknown,
  element: Element | null,
): string | null {
  var text = String(raw)
    .replace(/\/\*[\s\S]*?\*\//g, ' ')
    .trim();
  if (text === '') return text;
  name = canonicalProperty(name);
  if (/var\(|env\(|attr\(/i.test(text)) return text;
  if (name === 'row-gap' || name === 'column-gap') return prepareGapValue(text);
  if (name === 'flex-basis') return prepareFlexBasis(text);
  if (isGridLonghand(name)) return prepareGridValue(name, text);
  if (name === 'writing-mode') return writingModeValue(text);
  if (name === 'text-orientation') return textOrientationValue(text);
  if (name === 'text-combine-upright') return textCombineUprightValue(text);
  if (
    name === 'align-content' ||
    name === 'justify-content' ||
    name === 'align-items' ||
    name === 'justify-items' ||
    name === 'align-self' ||
    name === 'justify-self'
  ) {
    return prepareAlignmentValue(name, text);
  }
  if (name === 'glyph-orientation-horizontal') return null;
  if (name === 'baseline-source') return 'auto';
  if (name === 'math-style' || name === 'math-shift') {
    var mathKeyword = text.toLowerCase();
    return mathKeyword === 'normal' || mathKeyword === 'compact' ? mathKeyword : null;
  }
  if (
    name === 'animation-duration' ||
    name === 'animation-delay' ||
    name === 'transition-duration' ||
    name === 'transition-delay'
  ) {
    return checkTimeMath(text);
  }
  if (name === 'background-image') return prepareBackgroundImage(text);
  if (name === 'border') {
    var borderTokens = colorTokens(text);
    var borderChanged = false;
    for (var borderIndex = 0; borderIndex < borderTokens.length; borderIndex++) {
      var borderToken = borderTokens[borderIndex]!;
      if (/^(?:calc|min|max|clamp)\(/i.test(borderToken)) {
        var canonicalBorderWidth = checkSizeToken(borderToken, {
          allowAuto: false,
          allowNone: false,
          allowBox: false,
          allowAvailable: false,
        });
        if (canonicalBorderWidth !== null) {
          borderTokens[borderIndex] = canonicalBorderWidth;
          borderChanged = true;
        }
      }
    }
    return borderChanged ? borderTokens.join(' ') : text;
  }
  if (name === 'left' || name === 'right' || name === 'top' || name === 'bottom') {
    return checkInsetOffset(text);
  }
  if (name === 'translate') return checkTranslate(text);
  if (name === 'outline-offset') return checkOutlineOffset(text);
  if (name === 'scale') return checkScale(text);
  if (name === 'zoom') return checkZoom(text);
  if (name === 'opacity') return checkOpacity(text);
  if (name === 'tab-size') return checkTabSize(text);
  if (name === 'letter-spacing') return checkLetterSpacing(text);
  if (LENGTH_MATH_PROPERTIES[name] !== undefined && MATH_FUNCTION.test(text.toLowerCase())) {
    if (!balanced(text)) return null;
    var lengthKind = mathValueKind(text);
    var lengthRule = LENGTH_MATH_PROPERTIES[name]!;
    if (
      lengthKind !== 'length' &&
      !(lengthRule.allowPercent && (lengthKind === 'percentage' || lengthKind === 'mixed'))
    ) {
      return null;
    }
    return canonicalMathValue(text);
  }
  if (name === 'math-depth') {
    var depthText = text.toLowerCase();
    if (depthText === 'auto-add') return depthText;
    var addValue = /^add\((\d+)\)$/.exec(depthText);
    if (addValue !== null) return 'add(' + String(parseInt(addValue[1]!, 10)) + ')';
    if (/^\d+$/.test(depthText)) return String(parseInt(depthText, 10));
    return null;
  }
  var keywordValue = checkKeyword(name, text);
  if (keywordValue !== undefined) return keywordValue;
  var numeric = checkNumber(name, text);
  if (numeric !== undefined) return numeric;
  var color = checkColor(name, text);
  if (color !== undefined) return color;
  var size = checkSize(name, text);
  if (size !== undefined) return size;
  // CSS filter functions on an SVG element are not the SVG marker keywords.
  if (name === 'filter' && /^[a-z-]+\(/i.test(text) && balanced(text)) return text;
  // On an HTML element, `clip-path` takes a URL or a basic shape; on an SVG
  // element it is the SVG paint form.
  if (
    name === 'clip-path' &&
    (element === null || element === undefined || element.namespaceURI !== SVG_NS)
  ) {
    var clip = text.trim();
    if (
      clip.toLowerCase() === 'none' ||
      /^(?:url|inset|circle|ellipse|polygon|path|rect|xywh)\(/i.test(clip)
    ) {
      return clip;
    }
    return null;
  }
  var def = SVG_DEFS[name];
  if (def === undefined) return text;
  var isSvg = element !== null && element !== undefined && element.namespaceURI === SVG_NS;
  if ((name === 'width' || name === 'height' || name === 'x' || name === 'y') && !isSvg) {
    return text;
  }
  var normalized = normalizeSvgSpecified(name, text, 'specified');
  return normalized === null ? null : normalized;
}

// Validates and stores one written value. A shorthand is expanded into its
// longhands and an empty value clears them. Returns false when the value is
// invalid and leaves the list unchanged.
export function assignDeclaration(
  items: StyleItem[],
  rawName: string,
  rawText: string,
  important: boolean,
  element: Element | null,
): boolean {
  var property = canonicalProperty(String(rawName).toLowerCase());
  var text = String(rawText).trim();
  if (isShorthand(property)) {
    return setShorthand(items, property, text, important);
  }
  var prepared = prepareDeclaration(property, text, element);
  if (prepared === null) return false;
  var position = find(items, property);
  if (prepared === '') {
    if (property === 'marker') setMarkerShorthand(items, '');
    else if (position !== -1) items.splice(position, 1);
    return true;
  }
  if (property === 'marker') setMarkerShorthand(items, prepared);
  else put(items, property, prepared, important);
  return true;
}

export function markerFromItems(items: StyleItem[]): string {
  var names = ['marker-start', 'marker-mid', 'marker-end'];
  var first = null;
  for (var index = 0; index < names.length; index++) {
    var position = find(items, names[index]!);
    if (position === -1) return '';
    if (first === null) first = items[position]!.value;
    else if (items[position]!.value !== first) return '';
  }
  return first === null ? '' : first;
}

export function setMarkerShorthand(items: StyleItem[], text: string): void {
  var names = ['marker-start', 'marker-mid', 'marker-end'];
  var markerPosition = find(items, 'marker');
  if (markerPosition !== -1) items.splice(markerPosition, 1);
  if (text === '') {
    for (var remove = 0; remove < names.length; remove++) {
      var removePosition = find(items, names[remove]!);
      if (removePosition !== -1) items.splice(removePosition, 1);
    }
    return;
  }
  for (var index = 0; index < names.length; index++) {
    put(items, names[index]!, text, false);
  }
}

export function ruleDeclaration(rule: object, items: StyleItem[]): CSSStyleDeclaration {
  var target = Object.create(CSSStyleDeclaration.prototype);
  var proxy = new Proxy(target, handler);
  RULE_DECLS.set(proxy, items);
  RULE_DECLS.set(target, items);
  RULE_DECL_RULES.set(proxy, rule);
  RULE_DECL_RULES.set(target, rule);
  return proxy;
}

export function declarationFor(element: Element): CSSStyleDeclaration {
  var existing = DECLS.get(element);
  if (existing !== undefined) {
    return existing;
  }
  var target = Object.create(CSSStyleDeclaration.prototype);
  var proxy = new Proxy(target, handler);
  ELEMENTS.set(proxy, element);
  ELEMENTS.set(target, element);
  DECLS.set(element, proxy);
  return proxy;
}

export { CSSStyleDeclaration, accessor, method, handler } from './declaration-proxy';
export { isSizeProperty } from './declaration-grammars';
