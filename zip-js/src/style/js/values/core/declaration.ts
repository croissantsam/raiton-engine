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
import { cssTrim, find, hasOutsideBlock, normalizeEscapedEof, put } from './properties';
import { fmtNum, normalizeLength } from './normalize-length';
import { WIDE_KEYWORDS } from './declaration-grammars';
import type { StyleItem } from './computed-values-types';
import { textCombineUprightValue, textOrientationValue, writingModeValue } from './writing-modes';
import { prepareBlockStepDeclaration } from './block-step';
import { prepareDynamicRangeLimit } from './dynamic-range';
import { preparePageProperty } from './page';
import { prepareContainValue } from './contain-values';
import { prepareDisplayValue } from './display-values';
import { expandMaskShorthand, prepareMaskDeclaration } from './mask-values';
import { prepareScrollSnapDeclaration } from './scroll-snap-values';
import {
  prepareClipPathValue,
  prepareClipValue,
  prepareShapeImageThresholdValue,
  prepareShapeOutsideValue,
} from './shapes-values';
import {
  prepareBaselineShiftValue,
  prepareVerticalAlignValue,
} from './inline-values';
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
  checkColorScheme,
  checkInsetOffset,
  checkLetterSpacing,
  checkOpacity,
  checkOutlineOffset,
  checkScale,
  checkTabSize,
  checkTextSizeAdjust,
  checkTimeMath,
  checkWillChange,
  checkTranslate,
  checkZoom,
  prepareBackgroundImage,
} from './declaration-checks';
import { isTimelineProperty, prepareTimelineDeclaration } from './timeline-props';
import { envSyntaxValid } from './env';
import { prepareContainerDeclaration } from './container-values';
import {
  checkBookmarkLevel,
  checkBookmarkState,
  checkContent,
  checkQuotes,
} from './content-values';
import {
  checkCounterIncrement,
  checkCounterReset,
  checkCounterSet,
  checkListStyleImage,
  checkListStyleType,
} from './list-values';

// Parses a CSS <urange> descriptor value. Comments may separate tokens, but
// other CSS whitespace is not allowed. Returns the canonical uppercase form.
function parseUnicodeRange(raw: string): string | null {
  var text = cssTrim(String(raw).replace(/\/\*[\s\S]*?\*\//g, ''));
  if (/[ \t\n\r\f]/.test(text)) return null;
  var lower = text.toLowerCase();
  if (lower.charAt(0) !== 'u' || lower.charAt(1) !== '+') return null;
  var body = lower.slice(2);
  if (body.indexOf('-') !== -1) {
    var parts = body.split('-');
    if (parts.length !== 2) return null;
    var startHex = parts[0]!;
    var endHex = parts[1]!;
    if (!/^[0-9a-f]{1,6}$/.test(startHex) || !/^[0-9a-f]{1,6}$/.test(endHex)) return null;
    var start = parseInt(startHex, 16);
    var end = parseInt(endHex, 16);
    if (start > 0x10ffff || end > 0x10ffff || start > end) return null;
    if (start === end) return 'U+' + start.toString(16).toUpperCase();
    return 'U+' + start.toString(16).toUpperCase() + '-' + end.toString(16).toUpperCase();
  }
  if (!/^[0-9a-f?]+$/.test(body)) return null;
  if (body.indexOf('?') !== -1) {
    if (!/^[0-9a-f]*\?+$/.test(body) || body.length > 6) return null;
    var qIndex = body.indexOf('?');
    var fixed = body.slice(0, qIndex);
    var qCount = body.length - qIndex;
    var qStart = parseInt(fixed + '0'.repeat(qCount), 16);
    var qEnd = parseInt(fixed + 'f'.repeat(qCount), 16);
    if (qEnd > 0x10ffff) return null;
    return 'U+' + qStart.toString(16).toUpperCase() + '-' + qEnd.toString(16).toUpperCase();
  }
  if (body.length > 6) return null;
  var value = parseInt(body, 16);
  if (value > 0x10ffff) return null;
  return 'U+' + value.toString(16).toUpperCase();
}

function checkLineHeight(text: string): string | null {
  var lower = text.toLowerCase();
  if (WIDE_KEYWORDS[lower] === true) return lower;
  if (/var\(|env\(|attr\(/i.test(lower)) return text;
  if (lower === 'normal') return 'normal';
  if (/^[+-]?(?:\d+(?:\.\d+)?|\.\d+)(?:e[+-]?\d+)?$/i.test(text)) {
    var number = Number(text);
    if (!isFinite(number) || number < 0) return null;
    return fmtNum(number);
  }
  if (/^(?:calc|min|max|clamp|progress|round|mod|rem|abs|sign|pow|sqrt|hypot|log|exp|sin|cos|tan|asin|acos|atan|atan2)\(/i.test(lower)) {
    var mathKind = mathValueKind(text);
    if (
      mathKind === 'number' ||
      mathKind === 'length' ||
      mathKind === 'percentage' ||
      mathKind === 'mixed'
    ) {
      return text;
    }
    return null;
  }
  return normalizeLength(
    { kind: 'length', initial: 'normal', allowPercent: true, nonneg: true },
    text,
    'specified',
  );
}

export function normalizeDeclarationValue(name: string, value: string): string {
  if (
    value.indexOf('var(') !== -1 ||
    value.indexOf('env(') !== -1 ||
    value.indexOf('attr(') !== -1
  ) {
    return value;
  }
  var color = checkColor(name, value);
  return typeof color === 'string' ? color : value;
}

export function prepareDeclaration(
  name: string,
  raw: unknown,
  element: Element | null,
): string | null {
  name = canonicalProperty(String(name).toLowerCase());
  if (name.startsWith('--')) return normalizeEscapedEof(cssTrim(String(raw)));
  if (name === 'unicode-range') return parseUnicodeRange(String(raw));
  var text = cssTrim(String(raw).replace(/\/\*[\s\S]*?\*\//g, ' '));
  if (name === 'all') {
    var allLower = text.toLowerCase();
    if (
      allLower === 'initial' ||
      allLower === 'inherit' ||
      allLower === 'unset' ||
      allLower === 'revert' ||
      allLower === 'revert-layer'
    ) {
      return allLower;
    }
    return null;
  }
  if (text === '') return text;
  var containerValue = prepareContainerDeclaration(name, text);
  if (containerValue !== undefined) return containerValue;
  // U+000B is a delimiter token, not CSS whitespace, and no standard property
  // value grammar accepts it inside a numeric or keyword value.
  if (text.indexOf('\u000b') !== -1) return null;
  if (hasOutsideBlock(text)) return null;
  if (name === 'content') return checkContent(text);
  if (name === 'quotes') return checkQuotes(text);
  if (name === 'bookmark-level') return checkBookmarkLevel(text);
  if (name === 'bookmark-state') return checkBookmarkState(text);
  if (/var\(|env\(|attr\(/i.test(text)) {
    if (/env\(/i.test(text) && !envSyntaxValid(text)) return null;
    return text;
  }
  if (name === 'counter-reset') return checkCounterReset(text);
  if (name === 'counter-increment') return checkCounterIncrement(text);
  if (name === 'counter-set') return checkCounterSet(text);
  if (name === 'list-style-type') return checkListStyleType(text);
  if (name === 'list-style-image') return checkListStyleImage(text);
  if (name === 'line-height') return checkLineHeight(text);
  if (isTimelineProperty(name)) return prepareTimelineDeclaration(name, text);
  if (name === 'row-gap' || name === 'column-gap') return prepareGapValue(text);
  if (name === 'flex-basis') return prepareFlexBasis(text);
  if (isGridLonghand(name)) return prepareGridValue(name, text);
  if (name === 'writing-mode') return writingModeValue(text);
  var blockStepValue = prepareBlockStepDeclaration(name, text);
  if (blockStepValue !== undefined) return blockStepValue;
  if (name === 'dynamic-range-limit') return prepareDynamicRangeLimit(text);
  if (name === 'content-visibility') {
    var contentVisibility = text.toLowerCase();
    if (contentVisibility === 'visible' || contentVisibility === 'auto' || contentVisibility === 'hidden') {
      return contentVisibility;
    }
    if (WIDE_KEYWORDS[contentVisibility] === true) return contentVisibility;
    return null;
  }
  if (name === 'page') return preparePageProperty(text);
  if (name === 'page-orientation') return null;
  if (name === 'contain') return prepareContainValue(text);
  if (name === 'display') return prepareDisplayValue(text);
  if (name === 'mask') return expandMaskShorthand(text) === null ? null : text.trim();
  var maskPrepared = prepareMaskDeclaration(name, text);
  if (maskPrepared !== undefined) return maskPrepared;
  var scrollSnapPrepared = prepareScrollSnapDeclaration(name, text);
  if (scrollSnapPrepared !== undefined) return scrollSnapPrepared;
  if (name === 'shape-outside') return prepareShapeOutsideValue(text);
  if (name === 'clip') return prepareClipValue(text);
  if (name === 'clip-path') return prepareClipPathValue(text);
  if (name === 'shape-image-threshold') return prepareShapeImageThresholdValue(text);
  if (name === 'baseline-shift') return prepareBaselineShiftValue(text);
  if (name === 'vertical-align') return prepareVerticalAlignValue(text);
  if (name === 'ruby-overhang') {
    var rubyOverhang = text.toLowerCase();
    if (rubyOverhang === 'none') return 'spaces';
    if (rubyOverhang === 'auto' || rubyOverhang === 'spaces') return rubyOverhang;
    if (WIDE_KEYWORDS[rubyOverhang] === true) return rubyOverhang;
    return null;
  }
  if (name === 'margin-trim') {
    var trimLower = text.toLowerCase();
    if (trimLower === 'none' || trimLower === 'block' || trimLower === 'block-start' || trimLower === 'block-end') {
      return trimLower;
    }
    var trimTokens = text.trim().split(/\s+/);
    if (trimTokens.length === 2) {
      var trimFirst = trimTokens[0]!.toLowerCase();
      var trimSecond = trimTokens[1]!.toLowerCase();
      if (
        (trimFirst === 'block-start' && trimSecond === 'block-end') ||
        (trimFirst === 'block-end' && trimSecond === 'block-start')
      ) {
        return 'block';
      }
    }
    return null;
  }
  if (/^(?:margin|padding)-(?:top|right|bottom|left)-(?:top|right|bottom|left)$/.test(name)) {
    return null;
  }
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
  if (name === 'transform' && /\d+\.(?![0-9])/.test(text)) return null;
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
  if (name === 'text-size-adjust') return checkTextSizeAdjust(text);
  if (name === 'will-change') return checkWillChange(text);
  if (name === 'color-scheme') return checkColorScheme(text);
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
  if (LENGTH_MATH_PROPERTIES[name] !== undefined) {
    var lengthRule = LENGTH_MATH_PROPERTIES[name]!;
    var lengthLower = text.toLowerCase();
    if (name.indexOf('border-') === 0 && name.slice(-6) === '-width') {
      if (lengthLower === 'thin' || lengthLower === 'medium' || lengthLower === 'thick') {
        return lengthLower;
      }
    }
    if (name === 'word-spacing' && lengthLower === 'normal') return 'normal';
    return normalizeLength(
      {
        kind: 'length',
        initial: '0px',
        allowPercent: lengthRule.allowPercent,
        allowAuto: name.indexOf('margin-') === 0,
        nonneg: name.indexOf('padding-') === 0 || name.slice(-6) === '-width',
      },
      text,
      'specified',
    );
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
  var text = cssTrim(String(rawText));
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
