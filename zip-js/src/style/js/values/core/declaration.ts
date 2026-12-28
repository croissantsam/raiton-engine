import { DECLS, ELEMENTS, RULE_DECLS, RULE_DECL_RULES, SVG_DEFS, SVG_NS } from './state';
import { normalizeSvgSpecified, parseTransformList } from './normalize-svg';
import {
  prepareBackfaceVisibility,
  preparePerspective,
  preparePerspectiveOrigin,
  prepareRotate,
  prepareScale,
  prepareTransformOrigin,
} from './transform-props';
import { canonicalMathValue, mathValueKind } from './math-canonical';
import {
  canonicalProperty,
  isShorthand,
  prepareAlignmentValue,
  prepareFlexBasis,
  prepareGapValue,
  setShorthand,
} from './shorthands';
import {
  cssTrim,
  find,
  hasOutsideBlock,
  normalizeEscapedEof,
  put,
  stripCssComments,
} from './properties';
import { fmtNum, normalizeLength } from './normalize-length';
import { WIDE_KEYWORDS } from './declaration-grammars';
import type { StyleItem } from './computed-values-types';
import { textCombineUprightValue, textOrientationValue, writingModeValue } from './writing-modes';
import { prepareBlockStepDeclaration } from './block-step';
import { prepareTextProperty } from './text-props';
import { prepareFontProperty } from './font-props';
import { prepareOverflowProperty } from './overflow-props';
import { prepareDynamicRangeLimit } from './dynamic-range';
import { preparePageProperty } from './page';
import { prepareContainValue } from './contain-values';
import { prepareDisplayValue } from './display-values';
import { expandMaskShorthand, prepareMaskDeclaration } from './mask-values';
import { prepareScrollSnapDeclaration } from './scroll-snap-values';
import {
  prepareBorderShapeValue,
  prepareClipPathValue,
  prepareClipValue,
  prepareShapeImageThresholdValue,
  prepareShapeOutsideValue,
} from './shapes-values';
import { prepareBorderValue } from './border-values';
import { prepareBackgroundDeclaration } from './background-values';
import { prepareTextBoxEdgeValue, prepareTextBoxTrimValue } from './text-box';
import { prepareTextShadow } from './text-shadow';
import { prepareTextDecorationDeclaration } from './text-decoration';
import { prepareAnchorPositionDeclaration } from './anchor-position';
import { prepareUiDeclaration } from './ui-props';
import { prepareImageDeclaration } from './image-values';
import { prepareGapRuleLonghand } from './gap-values';
import { prepareAspectRatio } from './aspect-ratio';
import { prepareBorderSpacing } from './border-spacing';
import { prepareContainIntrinsic } from './contain-intrinsic';
import { prepareBaselineShiftValue, prepareVerticalAlignValue } from './inline-values';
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
  checkLinkParameters,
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
import { normalizeEasing } from './easing';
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

var ANIMATION_LIST_VALUES: Record<string, string[]> = {
  'animation-fill-mode': ['none', 'forwards', 'backwards', 'both'],
  'animation-play-state': ['running', 'paused'],
  'animation-direction': ['normal', 'reverse', 'alternate', 'alternate-reverse'],
  'transition-behavior': ['normal', 'allow-discrete'],
};

var KEYFRAMES_RESERVED: Record<string, boolean> = {
  initial: true,
  inherit: true,
  unset: true,
  revert: true,
  'revert-layer': true,
  default: true,
};

// Serializes a decoded string as a CSS identifier.
function escapeIdentifier(text: string): string {
  var out = '';
  for (var i = 0; i < text.length; i++) {
    var ch = text.charAt(i);
    if (/[A-Za-z0-9_-]/.test(ch) && !(i === 0 && /[0-9]/.test(ch))) {
      out += ch;
    } else {
      out += '\\' + ch;
    }
  }
  return out;
}

// Decodes the escapes of one CSS string token, without the quotes.
function decodeCssString(text: string): string {
  var body = text.slice(1, -1);
  var out = '';
  for (var i = 0; i < body.length; i++) {
    var ch = body.charAt(i);
    if (ch !== '\\') {
      out += ch;
      continue;
    }
    i++;
    if (i >= body.length) break;
    var next = body.charAt(i);
    if (/[0-9a-fA-F]/.test(next)) {
      var hex = next;
      while (hex.length < 6 && i + 1 < body.length && /[0-9a-fA-F]/.test(body.charAt(i + 1))) {
        i++;
        hex += body.charAt(i);
      }
      if (i + 1 < body.length && /[ \t\n\r\f]/.test(body.charAt(i + 1))) i++;
      var code = parseInt(hex, 16);
      out += code === 0 || code > 0x10ffff ? '\ufffd' : String.fromCodePoint(code);
      continue;
    }
    out += next;
  }
  return out;
}

// Returns true when a code point is a non-ASCII ident code point from CSS
// Syntax Level 3 (the ranges added for non-ASCII identifiers).
function isNonAsciiIdentCodePoint(cp: number): boolean {
  return (
    cp === 0xb7 ||
    (cp >= 0xc0 && cp <= 0xd6) ||
    (cp >= 0xd8 && cp <= 0xf6) ||
    (cp >= 0xf8 && cp <= 0x37d) ||
    (cp >= 0x37f && cp <= 0x1fff) ||
    (cp >= 0x200c && cp <= 0x200d) ||
    (cp >= 0x203f && cp <= 0x2040) ||
    (cp >= 0x2070 && cp <= 0x218f) ||
    (cp >= 0x2c00 && cp <= 0x2fef) ||
    (cp >= 0x3001 && cp <= 0xd7ff) ||
    (cp >= 0xf900 && cp <= 0xfdcf) ||
    (cp >= 0xfdf0 && cp <= 0xfffd) ||
    (cp >= 0x10000 && cp <= 0x1ffff)
  );
}

// Validates a CSS ident sequence, allowing the non-ASCII ident code points.
function isCssIdent(text: string): boolean {
  if (text === '') return false;
  var cp = text.codePointAt(0)!;
  var index: number;
  if (text.charAt(0) === '-') {
    if (text.length === 1) return false;
    if (text.charAt(1) === '-') {
      index = 2;
      while (index < text.length) {
        var next = text.codePointAt(index)!;
        var size = next > 0xffff ? 2 : 1;
        if (!/[A-Za-z0-9_-]/.test(String.fromCodePoint(next)) && !isNonAsciiIdentCodePoint(next)) {
          return false;
        }
        index += size;
      }
      return true;
    }
    cp = text.codePointAt(1)!;
    index = 1;
    if (!/[A-Za-z_]/.test(String.fromCodePoint(cp)) && !isNonAsciiIdentCodePoint(cp)) {
      return false;
    }
    index += cp > 0xffff ? 2 : 1;
  } else {
    if (!/[A-Za-z_]/.test(String.fromCodePoint(cp)) && !isNonAsciiIdentCodePoint(cp)) {
      return false;
    }
    index = cp > 0xffff ? 2 : 1;
  }
  while (index < text.length) {
    var code = text.codePointAt(index)!;
    var width = code > 0xffff ? 2 : 1;
    if (!/[A-Za-z0-9_-]/.test(String.fromCodePoint(code)) && !isNonAsciiIdentCodePoint(code)) {
      return false;
    }
    index += width;
  }
  return true;
}

function prepareKeyframesNamePart(part: string): string | null {
  if (part === '') return null;
  var first = part.charAt(0);
  if (first === '"' || first === "'") {
    if (part.length < 2 || part.charAt(part.length - 1) !== first) return null;
    var value = decodeCssString(part);
    if (value === '') return null;
    var valueLower = value.toLowerCase();
    if (valueLower === 'none' || KEYFRAMES_RESERVED[valueLower] === true) return part;
    return escapeIdentifier(value);
  }
  if (part.indexOf('\\') !== -1) {
    var unescaped = decodeCssString('"' + part + '"');
    if (unescaped === '') return null;
    var unescapedLower = unescaped.toLowerCase();
    if (unescapedLower === 'none') return 'none';
    if (KEYFRAMES_RESERVED[unescapedLower] === true) return null;
    return escapeIdentifier(unescaped);
  }
  if (!isCssIdent(part)) return null;
  var lower = part.toLowerCase();
  if (lower === 'none') return 'none';
  if (KEYFRAMES_RESERVED[lower] === true) return null;
  return part;
}

function prepareAnimationName(text: string): string | null {
  var lower = text.toLowerCase();
  if (WIDE_KEYWORDS[lower] === true) return lower;
  var parts = text.split(',');
  var out: string[] = [];
  for (var i = 0; i < parts.length; i++) {
    var token = parts[i]!.trim();
    var parsed = prepareKeyframesNamePart(token);
    if (parsed === null) return null;
    out.push(parsed);
  }
  return out.join(', ');
}

// Parses a comma-separated list of times, with an optional `auto` entry.
function prepareTimeList(
  text: string,
  allowNegative: boolean,
  allowAuto: boolean,
  allowWide: boolean,
): string | null {
  var lower = text.toLowerCase();
  if (WIDE_KEYWORDS[lower] === true) return allowWide ? lower : null;
  var parts = text.split(',');
  var out: string[] = [];
  for (var i = 0; i < parts.length; i++) {
    var token = parts[i]!.trim();
    if (token === '') return null;
    var tokenLower = token.toLowerCase();
    if (tokenLower === 'auto') {
      if (!allowAuto) return null;
      out.push('auto');
      continue;
    }
    if (/(?:calc|min|max|clamp)\(/i.test(token)) {
      if (!depthBalanced(token)) return null;
      var math = checkTimeMath(token);
      if (math === null) return null;
      out.push(math);
      continue;
    }
    if (!/^[+-]?(?:\d+(?:\.\d+)?|\.\d+)(?:ms|s)$/i.test(token)) return null;
    var number = parseFloat(token);
    if (!isFinite(number) || (!allowNegative && number < 0)) return null;
    out.push(token);
  }
  return out.join(', ');
}

function prepareAnimationList(name: string, text: string): string | null {
  var lower = text.toLowerCase();
  if (WIDE_KEYWORDS[lower] === true) return lower;
  var parts: string[] = [];
  var current = '';
  var depth = 0;
  for (var i = 0; i < text.length; i++) {
    var ch = text.charAt(i);
    if (ch === '(') depth++;
    else if (ch === ')' && depth > 0) depth--;
    if (ch === ',' && depth === 0) {
      parts.push(current.trim());
      current = '';
      continue;
    }
    current += ch;
  }
  parts.push(current.trim());
  var out: string[] = [];
  for (var p = 0; p < parts.length; p++) {
    var token = parts[p]!;
    if (token === '') return null;
    var tokenLower = token.toLowerCase();
    if (name === 'animation-iteration-count') {
      if (tokenLower === 'infinite') {
        out.push('infinite');
        continue;
      }
      if (
        /^(?:calc|min|max|clamp|progress|round|mod|rem|abs|sign|pow|sqrt|hypot|log|exp|sin|cos|tan|asin|acos|atan|atan2)\(/i.test(
          token,
        )
      ) {
        if (!depthBalanced(token)) return null;
        if (mathValueKind(token) !== 'number') return null;
        out.push(canonicalMathValue(token) || token);
        continue;
      }
      if (!/^[+]?(?:\d+(?:\.\d+)?|\.\d+)$/.test(token)) return null;
      var count = Number(token);
      if (!isFinite(count) || count < 0) return null;
      out.push(token);
      continue;
    }
    if (name === 'animation-timing-function' || name === 'transition-timing-function') {
      var easing = normalizeEasing(token);
      if (easing === null) return null;
      out.push(easing);
      continue;
    }
    var allowed = ANIMATION_LIST_VALUES[name];
    if (allowed === undefined || allowed.indexOf(tokenLower) === -1) return null;
    out.push(tokenLower);
  }
  return out.join(', ');
}

function depthBalanced(text: string): boolean {
  var depth = 0;
  for (var i = 0; i < text.length; i++) {
    var ch = text.charAt(i);
    if (ch === '(') depth++;
    else if (ch === ')') {
      depth--;
      if (depth < 0) return false;
    }
  }
  return depth === 0;
}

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
  if (
    /^(?:calc|min|max|clamp|progress|round|mod|rem|abs|sign|pow|sqrt|hypot|log|exp|sin|cos|tan|asin|acos|atan|atan2)\(/i.test(
      lower,
    )
  ) {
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
  var text = cssTrim(stripCssComments(String(raw)));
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
  if (name === 'cursor') {
    var cursorValue = prepareUiDeclaration('cursor', text);
    if (cursorValue !== null) return cursorValue;
  }
  if (hasOutsideBlock(text)) return null;
  if (name === 'content') return checkContent(text);
  if (name === 'quotes') return checkQuotes(text);
  if (name === 'bookmark-level') return checkBookmarkLevel(text);
  if (name === 'bookmark-state') return checkBookmarkState(text);
  if (/var\(|env\(|attr\(/i.test(text)) {
    if (/env\(/i.test(text) && !envSyntaxValid(text)) return null;
    return text;
  }
  var gapPrepared = prepareGapRuleLonghand(name, text);
  if (gapPrepared !== undefined) return gapPrepared;
  if (name === 'counter-reset') return checkCounterReset(text);
  if (name === 'counter-increment') return checkCounterIncrement(text);
  if (name === 'counter-set') return checkCounterSet(text);
  if (name === 'list-style-type') return checkListStyleType(text);
  if (name === 'list-style-image') return checkListStyleImage(text);
  if (name === 'line-height') return checkLineHeight(text);
  if (
    name === 'animation-fill-mode' ||
    name === 'animation-play-state' ||
    name === 'animation-direction' ||
    name === 'animation-iteration-count' ||
    name === 'animation-timing-function' ||
    name === 'transition-timing-function' ||
    name === 'transition-behavior'
  ) {
    return prepareAnimationList(name, text);
  }
  if (name === 'transition-property') {
    var propertyLower = text.toLowerCase();
    if (WIDE_KEYWORDS[propertyLower] === true) return propertyLower;
    var propertyParts = text.split(',');
    var propertyOut: string[] = [];
    if (propertyParts.length === 1 && propertyParts[0]!.trim().toLowerCase() === 'none') {
      return 'none';
    }
    for (var pi = 0; pi < propertyParts.length; pi++) {
      var propertyToken = propertyParts[pi]!.trim();
      if (!/^(?:--|-?[A-Za-z_])[A-Za-z0-9_-]*$/.test(propertyToken)) return null;
      var propertyTokenLower = propertyToken.toLowerCase();
      if (propertyTokenLower === 'none' || KEYFRAMES_RESERVED[propertyTokenLower] === true) {
        return null;
      }
      propertyOut.push(propertyTokenLower === 'all' ? 'all' : propertyToken);
    }
    return propertyOut.join(', ');
  }
  if (name === 'animation-composition') {
    var compositionLower = text.toLowerCase();
    if (WIDE_KEYWORDS[compositionLower] === true) return compositionLower;
    var compositionParts = text.split(',');
    var compositionOut: string[] = [];
    for (var ci = 0; ci < compositionParts.length; ci++) {
      var compositionToken = compositionParts[ci]!.trim().toLowerCase();
      if (
        compositionToken !== 'replace' &&
        compositionToken !== 'add' &&
        compositionToken !== 'accumulate'
      ) {
        return null;
      }
      compositionOut.push(compositionToken);
    }
    return compositionOut.join(', ');
  }
  if (name === 'animation-name') return prepareAnimationName(text);
  if (isTimelineProperty(name)) return prepareTimelineDeclaration(name, text);
  if (name === 'row-gap' || name === 'column-gap') return prepareGapValue(text);
  if (name === 'flex-basis') return prepareFlexBasis(text);
  if (name === 'fit-tolerance') {
    var fitLower = text.toLowerCase();
    if (WIDE_KEYWORDS[fitLower] === true) return fitLower;
    if (fitLower === 'normal' || fitLower === 'infinite') return fitLower;
    if (MATH_FUNCTION.test(fitLower)) {
      if (!balanced(text)) return null;
      var fitKind = mathValueKind(text);
      if (fitKind !== 'length' && fitKind !== 'percentage' && fitKind !== 'mixed') return null;
      return canonicalMathValue(text);
    }
    return normalizeLength(
      {
        kind: 'length',
        initial: '0px',
        allowPercent: true,
        allowUnitlessZero: true,
        nonneg: true,
      },
      text,
      'specified',
    );
  }
  if (isGridLonghand(name)) return prepareGridValue(name, text);
  if (name === 'writing-mode') return writingModeValue(text);
  var textPropertyValue = prepareTextProperty(name, text);
  if (textPropertyValue !== undefined) return textPropertyValue;
  var fontPropertyValue = prepareFontProperty(name, text);
  if (fontPropertyValue !== undefined) return fontPropertyValue;
  var overflowPropertyValue = prepareOverflowProperty(name, text);
  if (overflowPropertyValue !== undefined) return overflowPropertyValue;
  var blockStepValue = prepareBlockStepDeclaration(name, text);
  if (blockStepValue !== undefined) return blockStepValue;
  if (name === 'dynamic-range-limit') return prepareDynamicRangeLimit(text);
  if (name === 'content-visibility') {
    var contentVisibility = text.toLowerCase();
    if (
      contentVisibility === 'visible' ||
      contentVisibility === 'auto' ||
      contentVisibility === 'hidden'
    ) {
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
  if (name === 'border-shape') return prepareBorderShapeValue(text);
  if (name === 'aspect-ratio') return prepareAspectRatio(text);
  if (name === 'border-spacing') return prepareBorderSpacing(text);
  if (name.indexOf('contain-intrinsic-') === 0) return prepareContainIntrinsic(name, text);
  if (name === 'text-shadow') return prepareTextShadow(text);
  var textDecorationPrepared = prepareTextDecorationDeclaration(name, text);
  if (textDecorationPrepared !== undefined) return textDecorationPrepared;
  var anchorPositionPrepared = prepareAnchorPositionDeclaration(name, text);
  if (anchorPositionPrepared !== undefined) return anchorPositionPrepared;
  var uiPrepared = prepareUiDeclaration(name, text);
  if (uiPrepared !== undefined) return uiPrepared;
  var imagePrepared = prepareImageDeclaration(name, text);
  if (imagePrepared !== undefined) return imagePrepared;
  if (name === 'text-box-edge') return prepareTextBoxEdgeValue(text);
  if (name === 'text-box-trim') return prepareTextBoxTrimValue(text);
  var backgroundValue = prepareBackgroundDeclaration(name, text);
  if (backgroundValue !== undefined) return backgroundValue;
  var borderValue = prepareBorderValue(name, text);
  if (borderValue !== undefined) return borderValue;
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
    if (
      trimLower === 'none' ||
      trimLower === 'block' ||
      trimLower === 'block-start' ||
      trimLower === 'block-end'
    ) {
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
  if (name === 'animation-duration') return prepareTimeList(text, false, true, true);
  if (name === 'animation-delay') return prepareTimeList(text, true, false, true);
  if (name === 'transition-duration') return prepareTimeList(text, false, false, true);
  if (name === 'transition-delay') return prepareTimeList(text, true, false, true);
  if (name === 'transform' || name === '-webkit-transform') {
    var transformWide = text.toLowerCase();
    if (WIDE_KEYWORDS[transformWide] === true) return transformWide;
    return parseTransformList(text, 'specified', name === '-webkit-transform');
  }
  if (name === 'backface-visibility') return prepareBackfaceVisibility(text);
  if (name === 'perspective') return preparePerspective(text, false);
  if (name === '-webkit-perspective') return preparePerspective(text, true);
  if (name === 'perspective-origin') return preparePerspectiveOrigin(text);
  if (name === 'transform-origin') return prepareTransformOrigin(text);
  if (name === 'rotate') return prepareRotate(text);
  if (name === 'scale') return prepareScale(text);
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
  if (
    name === 'left' ||
    name === 'right' ||
    name === 'top' ||
    name === 'bottom' ||
    name === 'inset-block-start' ||
    name === 'inset-block-end' ||
    name === 'inset-inline-start' ||
    name === 'inset-inline-end'
  ) {
    return checkInsetOffset(text);
  }
  if (name === 'translate') return checkTranslate(text);
  if (name === 'outline-offset') return checkOutlineOffset(text);
  if (name === 'zoom') return checkZoom(text);
  if (name === 'opacity') return checkOpacity(text);
  if (name === 'text-size-adjust') return checkTextSizeAdjust(text);
  if (name === 'link-parameters') return checkLinkParameters(text);
  if (name === 'will-change') return checkWillChange(text);
  if (name === 'color-scheme') return checkColorScheme(text);
  if (name === 'tab-size') return checkTabSize(text);
  if (name === 'letter-spacing') return checkLetterSpacing(text);
  if (name === 'column-width' || name === 'column-height' || name === 'column-rule-width') {
    var columnLower = text.toLowerCase();
    if (WIDE_KEYWORDS[columnLower] === true) return columnLower;
    if (name === 'column-rule-width') {
      if (columnLower === 'thin' || columnLower === 'medium' || columnLower === 'thick') {
        return columnLower;
      }
      return normalizeLength(
        {
          kind: 'length',
          initial: 'medium',
          allowPercent: false,
          allowUnitlessZero: true,
          nonneg: true,
        },
        text,
        'specified',
      );
    }
    if (columnLower === 'auto') return 'auto';
    return normalizeLength(
      {
        kind: 'length',
        initial: 'auto',
        allowPercent: false,
        allowUnitlessZero: true,
        nonneg: true,
      },
      text,
      'specified',
    );
  }
  if (LENGTH_MATH_PROPERTIES[name] !== undefined && MATH_FUNCTION.test(text.toLowerCase())) {
    var lengthMathText = text;
    var lengthOpen = 0;
    for (var lengthIndex = 0; lengthIndex < lengthMathText.length; lengthIndex++) {
      if (lengthMathText.charAt(lengthIndex) === '(') lengthOpen++;
      else if (lengthMathText.charAt(lengthIndex) === ')') lengthOpen--;
    }
    while (lengthOpen-- > 0) lengthMathText += ')';
    if (!balanced(lengthMathText)) return null;
    var lengthKind = mathValueKind(lengthMathText);
    var lengthRule = LENGTH_MATH_PROPERTIES[name]!;
    if (
      lengthKind !== 'length' &&
      !(lengthRule.allowPercent && (lengthKind === 'percentage' || lengthKind === 'mixed'))
    ) {
      return null;
    }
    return canonicalMathValue(lengthMathText);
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
        allowUnitlessZero: true,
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
  if (name === 'background-blend-mode') {
    var blendLower = text.toLowerCase();
    if (WIDE_KEYWORDS[blendLower] === true) return blendLower;
    var blendModes = [
      'normal',
      'multiply',
      'screen',
      'overlay',
      'darken',
      'lighten',
      'color-dodge',
      'color-burn',
      'hard-light',
      'soft-light',
      'difference',
      'exclusion',
      'hue',
      'saturation',
      'color',
      'luminosity',
      'plus-darker',
      'plus-lighter',
    ];
    var blendParts = text.split(',');
    var blendOut: string[] = [];
    for (var bi = 0; bi < blendParts.length; bi++) {
      var blendToken = blendParts[bi]!.trim().toLowerCase();
      if (blendToken === '' || blendModes.indexOf(blendToken) === -1) return null;
      blendOut.push(blendToken);
    }
    return blendOut.join(', ');
  }
  var keywordValue = checkKeyword(name, text);
  if (keywordValue !== undefined) return keywordValue;
  var numeric = checkNumber(name, text);
  if (numeric !== undefined) return numeric;
  var color = checkColor(name, text);
  // Keep the authored color syntax so computed values can preserve precision
  // and relative-color origin spaces. CSSOM serialization normalizes on read.
  if (name === 'color' && typeof color === 'string') return text;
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
  var rawProperty = String(rawName);
  var property = rawProperty.startsWith('--')
    ? rawProperty
    : canonicalProperty(rawProperty.toLowerCase());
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
