// Parsing and serialization of the alignment longhands, the gap longhands and
// the `gap`, `place-content`, `place-items` and `place-self` shorthands. The
// legacy `grid-gap`, `grid-row-gap` and `grid-column-gap` names are aliases of
// the modern properties.

import { splitValueTokens } from './env';
import {
  calcExpression,
  fmtNum,
  isLengthUnit,
  lengthFactor,
  normalizeLength,
  numericToken,
} from './normalize-length';
import { canonicalMathFunction, canonicalMathValue, mathValueKind } from './math-canonical';
import type { StyleCtx, SvgDef } from './state';
import type { StyleItem } from './computed-values';
import {
  expandGridShorthand,
  gridShorthandValue,
  isGridLonghand,
  isGridShorthand,
  prepareGridValue,
} from './grid';
import {
  activationRangeShorthand,
  activeRangeShorthand,
  expandTimelineTrigger,
  expandTimelineTriggerActivationRange,
  expandTimelineTriggerActiveRange,
  parseAnimationRange,
  parseInsetList,
  scrollTimelineShorthand,
  timelineTriggerShorthand,
  viewTimelineShorthand,
} from './timeline-props';
import { animationShorthandValue, expandAnimationShorthand } from './animation-shorthand';
import { expandTransitionShorthand, transitionShorthandValue } from './transition-shorthand';
import { expandListStyleShorthand, listStyleShorthandValue } from './list-values';
import { MASK_SHORTHAND_LONGHANDS, expandMaskShorthand, maskShorthandValue } from './mask-values';
import { containerShorthandValue, expandContainerShorthand } from './container-values';
import { blockStepShorthandValue, expandBlockStepShorthand } from './block-step';
import {
  expandTextWrapShorthand,
  expandWhiteSpaceShorthand,
  textWrapShorthandValue,
  whiteSpaceShorthandValue,
} from './text-props';
import { SIZE_PROPERTIES, checkColorToken, checkSizeToken } from './declaration-grammars';
import {
  expandFontShorthand,
  expandFontVariantShorthand,
  fontShorthandValue,
  fontVariantShorthandValue,
} from './font-props';
import { expandScrollSnapShorthand, scrollSnapShorthandValue } from './scroll-snap-values';
import {
  expandOverflowShorthand,
  lineClampShorthandValue,
} from './overflow-props';
import { expandTextBoxShorthand, textBoxShorthandValue } from './text-box';
import {
  expandTextDecoration,
  expandTextEmphasis,
  textDecorationShorthandValue,
  textEmphasisShorthandValue,
} from './text-decoration';
import { expandPositionTryShorthand, positionTryShorthandValue } from './anchor-position';
import { expandOutline, outlineShorthandValue } from './ui-props';
import {
  expandGapDecorationsShorthand,
  gapDecorationsLonghands,
  gapDecorationsShorthandValue,
  isGapDecorationsShorthand,
} from './gap-values';
import {
  expandBorderShorthand,
  borderLonghands,
  borderShorthandValueFor,
  isBorderShorthand,
} from './border-values';
import {
  backgroundLonghands,
  backgroundPositionFromValues,
  backgroundShorthandFromValues,
  expandBackgroundShorthand,
  isBackgroundShorthand,
} from './background-values';
import {
  expandLogicalShorthand,
  isLogicalShorthand,
  logicalLonghands,
  logicalShorthandValue,
} from './logical-values';

var WIDE = /^(?:inherit|initial|unset|revert|revert-layer)$/;

var WEBKIT_ALIASES: Record<string, string> = {
  '-webkit-appearance': 'appearance',
  '-webkit-align-content': 'align-content',
  '-webkit-align-items': 'align-items',
  '-webkit-align-self': 'align-self',
  '-webkit-flex': 'flex',
  '-webkit-flex-basis': 'flex-basis',
  '-webkit-flex-direction': 'flex-direction',
  '-webkit-flex-flow': 'flex-flow',
  '-webkit-flex-grow': 'flex-grow',
  '-webkit-flex-shrink': 'flex-shrink',
  '-webkit-flex-wrap': 'flex-wrap',
  '-webkit-justify-content': 'justify-content',
  '-webkit-order': 'order',
  '-webkit-border-radius': 'border-radius',
  '-webkit-border-top-left-radius': 'border-top-left-radius',
  '-webkit-border-top-right-radius': 'border-top-right-radius',
  '-webkit-border-bottom-right-radius': 'border-bottom-right-radius',
  '-webkit-border-bottom-left-radius': 'border-bottom-left-radius',
};

export function canonicalProperty(name: string): string {
  if (name === 'grid-row-gap') return 'row-gap';
  if (name === 'grid-column-gap') return 'column-gap';
  if (name === 'grid-gap') return 'gap';
  if (name === 'font-stretch') return 'font-width';
  if (name === 'color-adjust') return 'print-color-adjust';
  var alias = WEBKIT_ALIASES[name];
  return alias === undefined ? name : alias;
}

export function isShorthand(name: string): boolean {
  return (
    name === 'gap' ||
    name === 'place-content' ||
    name === 'place-items' ||
    name === 'place-self' ||
    name === 'flex' ||
    name === 'flex-flow' ||
    name === 'margin' ||
    name === 'padding' ||
    name === 'container' ||
    name === 'grid-template' ||
    name === 'inset-block' ||
    name === 'inset-inline' ||
    name === 'scroll-timeline' ||
    name === 'view-timeline' ||
    name === 'overflow' ||
    name === 'line-clamp' ||
    name === '-webkit-line-clamp' ||
    name === 'overscroll-behavior' ||
    name === 'animation-range' ||
    name === 'animation' ||
    name === 'transition' ||
    name === 'font' ||
    name === 'font-variant' ||
    name === 'list-style' ||
    name === 'mask' ||
    name === 'scroll-margin' ||
    name === 'scroll-margin-block' ||
    name === 'scroll-margin-inline' ||
    name === 'scroll-padding' ||
    name === 'scroll-padding-block' ||
    name === 'scroll-padding-inline' ||
    name === 'block-step' ||
    name === 'text-wrap' ||
    name === 'white-space' ||
    name === 'size' ||
    name === 'min-size' ||
    name === 'max-size' ||
    name === 'columns' ||
    name === 'column-rule' ||
    name === 'text-decoration' ||
    name === 'text-emphasis' ||
    name === 'position-try' ||
    name === 'outline' ||
    name === 'text-box' ||
    name === 'timeline-trigger' ||
    name === 'timeline-trigger-activation-range' ||
    name === 'timeline-trigger-active-range' ||
    isBackgroundShorthand(name) ||
    isBorderShorthand(name) ||
    isLogicalShorthand(name) ||
    isGapDecorationsShorthand(name) ||
    isGridShorthand(name)
  );
}

export function shorthandLonghands(name: string): string[] | null {
  if (isBackgroundShorthand(name)) return backgroundLonghands(name);
  if (isBorderShorthand(name)) return borderLonghands(name);
  var logicalLonghandNames = logicalLonghands(name);
  if (logicalLonghandNames !== null) return logicalLonghandNames;
  var gapLonghands = gapDecorationsLonghands(name);
  if (gapLonghands !== null) return gapLonghands;
  if (name === 'gap') return ['row-gap', 'column-gap'];
  if (name === 'columns') return ['column-width', 'column-count', 'column-height'];
  if (name === 'column-rule')
    return ['column-rule-width', 'column-rule-style', 'column-rule-color'];
  if (name === 'font') {
    return [
      'font-style',
      'font-variant-caps',
      'font-variant-ligatures',
      'font-variant-numeric',
      'font-variant-east-asian',
      'font-variant-alternates',
      'font-variant-position',
      'font-weight',
      'font-width',
      'font-size',
      'line-height',
      'font-family',
      'font-feature-settings',
      'font-variation-settings',
      'font-language-override',
      'font-kerning',
      'font-optical-sizing',
      'font-size-adjust',
      'font-palette',
      'font-synthesis',
      'font-synthesis-position',
      'font-synthesis-small-caps',
      'font-synthesis-style',
      'font-synthesis-weight',
    ];
  }
  if (name === 'font-variant') {
    return [
      'font-variant-caps',
      'font-variant-ligatures',
      'font-variant-numeric',
      'font-variant-east-asian',
      'font-variant-alternates',
      'font-variant-position',
    ];
  }
  if (name === 'text-decoration') {
    return [
      'text-decoration-line',
      'text-decoration-thickness',
      'text-decoration-style',
      'text-decoration-color',
    ];
  }
  if (name === 'text-emphasis') return ['text-emphasis-style', 'text-emphasis-color'];
  if (name === 'position-try') return ['position-try-order', 'position-try-fallbacks'];
  if (name === 'outline') return ['outline-color', 'outline-style', 'outline-width'];
  if (name === 'inset-block') return ['inset-block-start', 'inset-block-end'];
  if (name === 'inset-inline') return ['inset-inline-start', 'inset-inline-end'];
  if (name === 'place-content') return ['align-content', 'justify-content'];
  if (name === 'place-items') return ['align-items', 'justify-items'];
  if (name === 'place-self') return ['align-self', 'justify-self'];
  if (name === 'flex') return ['flex-grow', 'flex-shrink', 'flex-basis'];
  if (name === 'flex-flow') return ['flex-direction', 'flex-wrap'];
  if (name === 'margin' || name === 'padding') {
    return [name + '-top', name + '-right', name + '-bottom', name + '-left'];
  }
  if (name === 'container') return ['container-name', 'container-type'];
  if (name === 'list-style') return ['list-style-position', 'list-style-image', 'list-style-type'];
  if (name === 'mask') return MASK_SHORTHAND_LONGHANDS.slice();
  if (name === 'scroll-margin') {
    return [
      'scroll-margin-top',
      'scroll-margin-right',
      'scroll-margin-bottom',
      'scroll-margin-left',
    ];
  }
  if (name === 'scroll-padding') {
    return [
      'scroll-padding-top',
      'scroll-padding-right',
      'scroll-padding-bottom',
      'scroll-padding-left',
    ];
  }
  if (name === 'scroll-margin-block')
    return ['scroll-margin-block-start', 'scroll-margin-block-end'];
  if (name === 'scroll-margin-inline')
    return ['scroll-margin-inline-start', 'scroll-margin-inline-end'];
  if (name === 'scroll-padding-block')
    return ['scroll-padding-block-start', 'scroll-padding-block-end'];
  if (name === 'scroll-padding-inline')
    return ['scroll-padding-inline-start', 'scroll-padding-inline-end'];
  if (name === 'block-step') {
    return ['block-step-size', 'block-step-insert', 'block-step-align', 'block-step-round'];
  }
  if (name === 'text-wrap') return ['text-wrap-mode', 'text-wrap-style'];
  if (name === 'white-space') {
    return ['white-space-collapse', 'text-wrap-mode', 'white-space-trim'];
  }
  if (name === 'text-box') return ['text-box-trim', 'text-box-edge'];
  if (name === 'size') return ['width', 'height'];
  if (name === 'min-size') return ['min-width', 'min-height'];
  if (name === 'max-size') return ['max-width', 'max-height'];
  if (name === 'grid-row') return ['grid-row-start', 'grid-row-end'];
  if (name === 'grid-column') return ['grid-column-start', 'grid-column-end'];
  if (name === 'grid-area') {
    return ['grid-row-start', 'grid-column-start', 'grid-row-end', 'grid-column-end'];
  }
  if (name === 'grid-template') {
    return ['grid-template-rows', 'grid-template-columns', 'grid-template-areas'];
  }
  if (name === 'grid-lanes') {
    return [
      'grid-template-rows',
      'grid-template-columns',
      'grid-template-areas',
      'grid-lanes-direction',
    ];
  }
  if (name === 'scroll-timeline') return ['scroll-timeline-name', 'scroll-timeline-axis'];
  if (name === 'view-timeline') {
    return ['view-timeline-name', 'view-timeline-axis', 'view-timeline-inset'];
  }
  if (name === 'overflow') return ['overflow-x', 'overflow-y'];
  if (name === 'line-clamp' || name === '-webkit-line-clamp') {
    return ['max-lines', 'block-ellipsis', 'continue'];
  }
  if (name === 'overscroll-behavior') {
    return ['overscroll-behavior-x', 'overscroll-behavior-y'];
  }
  if (name === 'animation-range') return ['animation-range-start', 'animation-range-end'];
  if (name === 'transition') {
    return [
      'transition-property',
      'transition-duration',
      'transition-timing-function',
      'transition-delay',
      'transition-behavior',
    ];
  }
  if (name === 'animation') {
    return [
      'animation-duration',
      'animation-timing-function',
      'animation-delay',
      'animation-iteration-count',
      'animation-direction',
      'animation-fill-mode',
      'animation-play-state',
      'animation-name',
      'animation-timeline',
      'animation-range-start',
      'animation-range-end',
    ];
  }
  if (name === 'timeline-trigger') {
    return [
      'timeline-trigger-name',
      'timeline-trigger-source',
      'timeline-trigger-activation-range-start',
      'timeline-trigger-activation-range-end',
      'timeline-trigger-active-range-start',
      'timeline-trigger-active-range-end',
    ];
  }
  if (name === 'timeline-trigger-activation-range') {
    return ['timeline-trigger-activation-range-start', 'timeline-trigger-activation-range-end'];
  }
  if (name === 'timeline-trigger-active-range') {
    return ['timeline-trigger-active-range-start', 'timeline-trigger-active-range-end'];
  }
  if (name === 'grid') {
    return [
      'grid-template-rows',
      'grid-template-columns',
      'grid-template-areas',
      'grid-auto-rows',
      'grid-auto-columns',
      'grid-auto-flow',
    ];
  }
  return null;
}

export function gapShorthandValue(row: string, column: string): string {
  if (row === '' || column === '') return '';
  if (row === column) return row;
  if (WIDE.test(row.toLowerCase()) || WIDE.test(column.toLowerCase())) return '';
  return row + ' ' + column;
}

var COLUMN_RULE_STYLE_KEYWORDS: Record<string, boolean> = {
  none: true,
  hidden: true,
  dotted: true,
  dashed: true,
  solid: true,
  double: true,
  groove: true,
  ridge: true,
  inset: true,
  outset: true,
};

function prepareColumnLength(text: string, allowAuto: boolean): string | null {
  var lower = text.toLowerCase();
  if (allowAuto && lower === 'auto') return 'auto';
  if (lower === 'thin' || lower === 'medium' || lower === 'thick') {
    return allowAuto ? null : lower;
  }
  return normalizeLength(
    {
      kind: 'length',
      initial: allowAuto ? 'auto' : 'medium',
      allowPercent: false,
      allowUnitlessZero: true,
      nonneg: true,
    },
    text,
    'specified',
  );
}

function expandColumnRule(text: string): Array<[string, string]> | null {
  var lower = text.toLowerCase();
  if (WIDE.test(lower)) {
    return [
      ['column-rule-width', lower],
      ['column-rule-style', lower],
      ['column-rule-color', lower],
    ];
  }
  var tokens = splitValueTokens(text);
  if (tokens.length === 0 || tokens.length > 3) return null;
  var width = 'medium';
  var style = 'none';
  var color = 'currentcolor';
  var seenWidth = false;
  var seenStyle = false;
  var seenColor = false;
  for (var i = 0; i < tokens.length; i++) {
    var token = tokens[i]!;
    var tokenLower = token.toLowerCase();
    if (WIDE.test(tokenLower)) return null;
    var matched = false;
    if (!seenWidth) {
      var parsedWidth = prepareColumnLength(token, false);
      if (parsedWidth !== null) {
        width = parsedWidth;
        seenWidth = true;
        matched = true;
      }
    }
    if (!matched && !seenStyle && COLUMN_RULE_STYLE_KEYWORDS[tokenLower] === true) {
      style = tokenLower;
      seenStyle = true;
      matched = true;
    }
    if (!matched && !seenColor) {
      var parsedColor = checkColorToken(token);
      if (parsedColor !== null) {
        color = parsedColor;
        seenColor = true;
        matched = true;
      }
    }
    if (!matched) return null;
  }
  return [
    ['column-rule-width', width],
    ['column-rule-style', style],
    ['column-rule-color', color],
  ];
}

function classifyColumnsToken(token: string): { kind: string; value: string } | null {
  var lower = token.toLowerCase();
  if (lower === 'auto') return { kind: 'auto', value: 'auto' };
  if (/^\+?\d+$/.test(lower) && Number(lower) >= 1) {
    return { kind: 'count', value: String(Number(lower)) };
  }
  var length = prepareColumnLength(token, false);
  if (length !== null) return { kind: 'width', value: length };
  return null;
}

function expandColumns(text: string): Array<[string, string]> | null {
  var lower = text.toLowerCase();
  if (WIDE.test(lower)) {
    return [
      ['column-width', lower],
      ['column-count', lower],
      ['column-height', lower],
    ];
  }
  var slashParts = text.split('/');
  if (slashParts.length > 2) return null;
  var leftText = slashParts[0]!.trim();
  if (leftText === '') return null;
  var tokens = splitValueTokens(leftText);
  if (tokens.length === 0 || tokens.length > 2) return null;
  var width = 'auto';
  var count = 'auto';
  if (tokens.length === 1) {
    var singleClass = classifyColumnsToken(tokens[0]!);
    if (singleClass === null) return null;
    if (singleClass.kind === 'width') width = singleClass.value;
    else if (singleClass.kind === 'count') count = singleClass.value;
  } else {
    var firstClass = classifyColumnsToken(tokens[0]!);
    var secondClass = classifyColumnsToken(tokens[1]!);
    if (firstClass === null || secondClass === null) return null;
    if (firstClass.kind === 'auto' && secondClass.kind === 'auto') {
      width = 'auto';
      count = 'auto';
    } else if (firstClass.kind === 'count' && secondClass.kind === 'width') {
      count = firstClass.value;
      width = secondClass.value;
    } else if (firstClass.kind === 'width' && secondClass.kind === 'count') {
      width = firstClass.value;
      count = secondClass.value;
    } else if (firstClass.kind === 'auto' && secondClass.kind === 'count') {
      count = secondClass.value;
    } else if (firstClass.kind === 'auto' && secondClass.kind === 'width') {
      width = secondClass.value;
    } else if (firstClass.kind === 'count' && secondClass.kind === 'auto') {
      count = firstClass.value;
    } else if (firstClass.kind === 'width' && secondClass.kind === 'auto') {
      width = firstClass.value;
    } else {
      return null;
    }
  }
  var height = 'auto';
  if (slashParts.length === 2) {
    var rightText = slashParts[1]!.trim();
    if (rightText === '') return null;
    var heightTokens = splitValueTokens(rightText);
    if (heightTokens.length !== 1) return null;
    var parsedHeight = prepareColumnLength(heightTokens[0]!, true);
    if (parsedHeight === null) return null;
    height = parsedHeight;
  }
  return [
    ['column-width', width],
    ['column-count', count],
    ['column-height', height],
  ];
}

export function columnRuleShorthandValue(
  get: (longhand: string) => string,
  computed?: boolean,
): string {
  var width = get('column-rule-width');
  var style = get('column-rule-style');
  var color = get('column-rule-color');
  if (width === '' || style === '' || color === '') return '';
  var widthLower = width.toLowerCase();
  var styleLower = style.toLowerCase();
  var colorLower = color.toLowerCase();
  if (WIDE.test(widthLower) || WIDE.test(styleLower) || WIDE.test(colorLower)) {
    return widthLower === styleLower && styleLower === colorLower ? width : '';
  }
  var parts: string[] = [];
  if (computed === true) {
    if (!(widthLower === 'medium' && styleLower === 'none')) parts.push(width);
    if (styleLower !== 'none') parts.push(style);
    if (colorLower !== 'currentcolor') parts.push(color);
  } else {
    if (widthLower !== 'medium') parts.push(width);
    if (styleLower !== 'none') parts.push(style);
    if (colorLower !== 'currentcolor') parts.push(color);
  }
  return parts.length === 0 ? 'medium' : parts.join(' ');
}

function columnsShorthandValue(get: (longhand: string) => string): string {
  var width = get('column-width');
  var count = get('column-count');
  var height = get('column-height');
  if (width === '' || count === '' || height === '') return '';
  var widthLower = width.toLowerCase();
  var countLower = count.toLowerCase();
  var heightLower = height.toLowerCase();
  if (WIDE.test(widthLower) || WIDE.test(countLower) || WIDE.test(heightLower)) {
    return widthLower === countLower && countLower === heightLower ? width : '';
  }
  var base = 'auto';
  if (widthLower !== 'auto' && countLower !== 'auto') base = width + ' ' + count;
  else if (widthLower !== 'auto') base = width;
  else if (countLower !== 'auto') base = count;
  if (heightLower !== 'auto') base += ' / ' + height;
  return base;
}

export function shorthandFromValues(
  name: string,
  get: (longhand: string) => string,
  computed?: boolean,
): string {
  if (computed !== true) {
    var rawGet = get;
    get = function (longhand: string): string {
      var value = rawGet(longhand);
      return /var\(|env\(|attr\(/i.test(value) ? '' : value;
    };
  }
  if (name === 'background') return backgroundShorthandFromValues(get);
  if (name === 'background-position') return backgroundPositionFromValues(get);
  if (isBorderShorthand(name)) {
    var borderValue = borderShorthandValueFor(name, get);
    if (borderValue !== null) return borderValue;
  }
  var logicalValue = logicalShorthandValue(name, get, computed);
  if (logicalValue !== null) return logicalValue;
  var gapValue = gapDecorationsShorthandValue(name, get, computed === true);
  if (gapValue !== null) return gapValue;
  if (name === 'column-rule') return columnRuleShorthandValue(get);
  if (name === 'font') return fontShorthandValue(get);
  if (name === 'font-variant') return fontVariantShorthandValue(get);
  if (name === 'columns') return columnsShorthandValue(get);
  if (name === 'text-decoration') return textDecorationShorthandValue(get);
  if (name === 'text-emphasis') return textEmphasisShorthandValue(get);
  if (name === 'position-try') return positionTryShorthandValue(get);
  if (name === 'outline') return outlineShorthandValue(get);
  if (name === 'container') return containerShorthandValue(get);
  if (name === 'text-box') return textBoxShorthandValue(get);
  if (name === 'line-clamp' || name === '-webkit-line-clamp') {
    return lineClampShorthandValue(name, get);
  }
  if (isGridShorthand(name)) return gridShorthandValue(name, get);
  if (name === 'scroll-timeline') return scrollTimelineShorthand(get);
  if (name === 'view-timeline') return viewTimelineShorthand(get);
  if (name === 'animation') return animationShorthandValue(get);
  if (name === 'transition') return transitionShorthandValue(get);
  if (name === 'animation-range') return animationRangeShorthandValue(get);
  if (name === 'list-style') return listStyleShorthandValue(get);
  if (name === 'mask') return maskShorthandValue(get);
  if (
    name === 'scroll-margin' ||
    name === 'scroll-padding' ||
    name === 'scroll-margin-block' ||
    name === 'scroll-margin-inline' ||
    name === 'scroll-padding-block' ||
    name === 'scroll-padding-inline'
  ) {
    return scrollSnapShorthandValue(name, get);
  }
  if (name === 'block-step') return blockStepShorthandValue(get);
  if (name === 'text-wrap') return textWrapShorthandValue(get);
  if (name === 'white-space') return whiteSpaceShorthandValue(get);
  if (name === 'timeline-trigger') return timelineTriggerShorthand(get);
  if (name === 'timeline-trigger-activation-range') return activationRangeShorthand(get);
  if (name === 'timeline-trigger-active-range') return activeRangeShorthand(get);
  if (name === 'size' || name === 'min-size' || name === 'max-size') {
    var sizeNames = shorthandLonghands(name)!;
    var sizeFirst = get(sizeNames[0]!);
    var sizeSecond = get(sizeNames[1]!);
    if (sizeFirst === '' || sizeSecond === '') return '';
    if (sizeFirst === sizeSecond) return sizeFirst;
    if (WIDE.test(sizeFirst.toLowerCase()) || WIDE.test(sizeSecond.toLowerCase())) return '';
    return sizeFirst + ' ' + sizeSecond;
  }
  if (name === 'flex') {
    var grow = get('flex-grow');
    var shrink = get('flex-shrink');
    var basis = get('flex-basis');
    if (grow === '' || shrink === '' || basis === '') return '';
    if (WIDE.test(grow.toLowerCase()) && grow === shrink && grow === basis) return grow;
    return grow + ' ' + shrink + ' ' + basis;
  }
  if (name === 'flex-flow') {
    var direction = get('flex-direction');
    var wrap = get('flex-wrap');
    if (direction === '' || wrap === '') return '';
    var directionLower = direction.toLowerCase();
    var wrapLower = wrap.toLowerCase();
    if (WIDE.test(directionLower) && directionLower === wrapLower) return direction;
    if (WIDE.test(directionLower) || WIDE.test(wrapLower)) return '';
    var flowParts: string[] = [];
    if (directionLower !== 'row') flowParts.push(direction);
    if (wrapLower !== 'nowrap') flowParts.push(wrap);
    return flowParts.length === 0 ? 'row' : flowParts.join(' ');
  }
  if (name === 'margin' || name === 'padding') {
    var boxTop = get(name + '-top');
    var boxRight = get(name + '-right');
    var boxBottom = get(name + '-bottom');
    var boxLeft = get(name + '-left');
    if (boxTop === '' || boxRight === '' || boxBottom === '' || boxLeft === '') return '';
    if (boxTop === boxRight && boxRight === boxBottom && boxBottom === boxLeft) return boxTop;
    if (boxTop === boxBottom && boxRight === boxLeft) return boxTop + ' ' + boxRight;
    if (boxRight === boxLeft) return boxTop + ' ' + boxRight + ' ' + boxBottom;
    return boxTop + ' ' + boxRight + ' ' + boxBottom + ' ' + boxLeft;
  }
  var names = shorthandLonghands(name);
  if (names === null) return '';
  var first = get(names[0]!);
  var second = get(names[1]!);
  if (first === '' || second === '') return '';
  if (name === 'gap') return gapShorthandValue(first, second);
  if (first === second) return first;
  if (WIDE.test(first.toLowerCase()) || WIDE.test(second.toLowerCase())) return '';
  return first + ' ' + second;
}

function findItem(items: StyleItem[], name: string): number {
  for (var index = 0; index < items.length; index++) {
    if (items[index]!.name === name) return index;
  }
  return -1;
}

function putItem(items: StyleItem[], name: string, value: string, important: boolean): void {
  var position = findItem(items, name);
  if (position !== -1) {
    items[position]!.value = value;
    items[position]!.important = important;
    return;
  }
  items.push({ name: name, value: value, important: important });
}

function removeItem(items: StyleItem[], name: string): void {
  var position = findItem(items, name);
  if (position !== -1) items.splice(position, 1);
}

// `normal` or a non-negative `<length-percentage>`. A unitless zero becomes
// `0px`; the specified form of a `calc()` keeps its written order and its
// negative terms are clamped when the value computes.
export function prepareGapValue(text: string): string | null {
  var trimmed = text.trim();
  var lower = trimmed.toLowerCase();
  if (lower === '') return null;
  if (WIDE.test(lower)) return lower;
  if (lower === 'normal') return 'normal';
  if (/var\(|env\(|attr\(/.test(lower)) return trimmed;
  if (lower.slice(0, 5) === 'calc(') {
    if (lower.charAt(lower.length - 1) !== ')' || !balanced(lower)) return null;
    var calc = calcExpression(lower.slice(5, -1), true, { fontSize: 16 });
    return calc === null ? null : trimmed;
  }
  var match = numericToken(trimmed);
  if (match === null) return null;
  var number = Number(match[1]!);
  var unit = match[2]!.toLowerCase();
  if (!isFinite(number) || number < 0) return null;
  if (unit === '') {
    if (number !== 0) return null;
    return '0px';
  }
  if (unit !== '%' && lengthFactor(unit, { fontSize: 16 }) === null) return null;
  return fmtNum(number) + unit;
}

function balanced(text: string): boolean {
  var depth = 0;
  for (var index = 0; index < text.length; index++) {
    var ch = text.charAt(index);
    if (ch === '(') depth++;
    else if (ch === ')') {
      depth--;
      if (depth < 0) return false;
    }
  }
  return depth === 0;
}

export function prepareAlignmentValue(name: string, text: string): string | null {
  var lower = text.trim().toLowerCase().replace(/\s+/g, ' ');
  if (WIDE.test(lower)) return lower;
  var parts = lower.split(' ');
  var isItems = name === 'justify-items';
  var isSelf = name === 'justify-self';
  var selfPositions = [
    'center',
    'start',
    'end',
    'self-start',
    'self-end',
    'flex-start',
    'flex-end',
    'flow-start',
    'flow-end',
  ];
  var contentPositions = [
    'center',
    'start',
    'end',
    'flex-start',
    'flex-end',
    'flow-start',
    'flow-end',
  ];
  var mainPositions =
    name === 'justify-items' || name === 'justify-self'
      ? selfPositions.concat(['left', 'right'])
      : selfPositions;
  var baselineAllowed = name !== 'justify-content';
  var legacyAllowed = isItems;
  var autoAllowed = isSelf || name === 'align-self';
  var singleKeyword = function (word: string): boolean {
    if (word === 'normal' || word === 'stretch') return true;
    if (word === 'baseline' && baselineAllowed) return true;
    if (autoAllowed && word === 'auto') return true;
    if (legacyAllowed && word === 'legacy') return true;
    if (name === 'align-content' || name === 'justify-content') {
      if (word === 'space-between' || word === 'space-around' || word === 'space-evenly') {
        return true;
      }
      return (
        contentPositions.indexOf(word) !== -1 ||
        (name === 'justify-content' && (word === 'left' || word === 'right'))
      );
    }
    return mainPositions.indexOf(word) !== -1;
  };
  var overflowPosition = function (position: string): boolean {
    if (name === 'align-content' || name === 'justify-content') {
      return (
        contentPositions.indexOf(position) !== -1 ||
        (name === 'justify-content' && (position === 'left' || position === 'right'))
      );
    }
    if (position === 'normal') return true;
    if (name === 'justify-items' || name === 'justify-self') {
      if (position === 'left' || position === 'right') return true;
    }
    return selfPositions.indexOf(position) !== -1;
  };
  if (parts.length === 1) {
    return singleKeyword(parts[0]!) ? parts[0]! : null;
  }
  var first = parts[0]!;
  var second = parts[1]!;
  if (parts.length === 2) {
    if (first === 'first' && second === 'baseline' && baselineAllowed) return 'baseline';
    if (first === 'last' && second === 'baseline' && baselineAllowed) return 'last baseline';
    if ((first === 'safe' || first === 'unsafe') && overflowPosition(second)) {
      return first + ' ' + second;
    }
    if (legacyAllowed) {
      if (first === 'legacy' && (second === 'left' || second === 'right' || second === 'center')) {
        return 'legacy ' + second;
      }
      if (second === 'legacy' && (first === 'left' || first === 'right' || first === 'center')) {
        return 'legacy ' + first;
      }
    }
  }
  return null;
}

// The type of one CSS math function or expression: `number`, `length`,
// `percentage` or `mixed` for a length-percentage sum. `null` is invalid.
function combineSum(left: string | null, right: string | null): string | null {
  if (left === null || right === null) return null;
  if (left === 'number' && right === 'number') return 'number';
  if (left === right) return left;
  if (
    (left === 'length' && right === 'percentage') ||
    (left === 'percentage' && right === 'length') ||
    (left === 'mixed' && (right === 'length' || right === 'percentage')) ||
    (right === 'mixed' && (left === 'length' || left === 'percentage'))
  ) {
    return 'mixed';
  }
  return null;
}

function combineProduct(left: string | null, right: string | null): string | null {
  if (left === null || right === null) return null;
  if (left === 'number') return right;
  if (right === 'number') return left;
  return null;
}

function splitTopLevel(text: string, operators: string): string[] {
  var parts: string[] = [];
  var current = '';
  var depth = 0;
  for (var index = 0; index < text.length; index++) {
    var ch = text.charAt(index);
    if (ch === '(') depth++;
    else if (ch === ')' && depth > 0) depth--;
    if (depth === 0 && operators.indexOf(ch) !== -1) {
      var trimmedCurrent = current.trim();
      var unarySign = false;
      if (ch === '+' || ch === '-') {
        var previous = index - 1;
        while (previous >= 0 && /\s/.test(text.charAt(previous))) previous--;
        if (previous < 0 || '+-*/(,'.indexOf(text.charAt(previous)) !== -1) {
          unarySign = true;
        }
      }
      if (trimmedCurrent !== '' && !unarySign) {
        parts.push(current);
        current = ch === ',' ? '' : ch;
        continue;
      }
    }
    current += ch;
  }
  if (current !== '') parts.push(current);
  return parts;
}

var ANGLE_UNITS = /^(?:deg|rad|grad|turn)$/;
var TIME_UNITS = /^(?:s|ms)$/;
var RESOLUTION_UNITS = /^(?:x|dppx|dpi|dpcm)$/;

function dimensionType(unit: string): string | null {
  if (unit === '') return 'number';
  if (unit === '%') return 'percentage';
  if (isLengthUnit(unit)) return 'length';
  if (ANGLE_UNITS.test(unit)) return 'angle';
  if (TIME_UNITS.test(unit)) return 'time';
  if (RESOLUTION_UNITS.test(unit)) return 'resolution';
  return null;
}

function expressionType(inner: string): string | null {
  var terms = splitTopLevel(inner, '+-');
  var sum: string | null = null;
  for (var index = 0; index < terms.length; index++) {
    var term = terms[index]!.trim();
    while (term.charAt(0) === '+' || term.charAt(0) === '-') {
      term = term.slice(1).trim();
    }
    if (term === '') return null;
    var factors = splitTopLevel(term, '*/');
    var product: string | null = 'number';
    for (var factorIndex = 0; factorIndex < factors.length; factorIndex++) {
      var factor = factors[factorIndex]!.trim();
      while (factor.charAt(0) === '*' || factor.charAt(0) === '/') {
        factor = factor.slice(1).trim();
      }
      while (factor.charAt(0) === '+' || factor.charAt(0) === '-') {
        factor = factor.slice(1).trim();
      }
      var factorType: string | null;
      var numeric = numericToken(factor);
      if (numeric !== null) {
        factorType = dimensionType(numeric[2]!.toLowerCase());
      } else if (/^(?:nan|infinity)$/i.test(factor)) {
        factorType = 'number';
      } else if (factor.charAt(0) === '(' && factor.charAt(factor.length - 1) === ')') {
        factorType = expressionType(factor.slice(1, -1));
      } else {
        factorType = mathType(factor);
      }
      product = combineProduct(product, factorType);
      if (product === null) return null;
    }
    sum = sum === null ? product : combineSum(sum, product);
    if (sum === null) return null;
  }
  return sum;
}

export function mathType(token: string): string | null {
  var trimmed = token.trim();
  var lower = trimmed.toLowerCase();
  var open = lower.indexOf('(');
  if (open === -1 || trimmed.charAt(trimmed.length - 1) !== ')') return null;
  var fn = lower.slice(0, open).trim();
  if (!balanced(lower)) return null;
  var inner = trimmed.slice(open + 1, -1);
  if (fn === 'calc') return expressionType(inner);
  if (fn === 'sign') return 'number';
  if (
    fn === 'sin' ||
    fn === 'cos' ||
    fn === 'tan' ||
    fn === 'atan' ||
    fn === 'atan2' ||
    fn === 'pow' ||
    fn === 'sqrt' ||
    fn === 'log' ||
    fn === 'exp'
  ) {
    return 'number';
  }
  if (fn === 'asin' || fn === 'acos') return 'angle';
  if (fn === 'abs' || fn === 'min' || fn === 'max' || fn === 'clamp' || fn === 'hypot') {
    var args = splitTopLevel(inner, ',');
    var common: string | null = null;
    for (var argIndex = 0; argIndex < args.length; argIndex++) {
      var arg = args[argIndex]!.trim();
      var argType = expressionType(arg);
      if (common === null) common = argType;
      else common = combineSum(common, argType);
      if (common === null) return null;
    }
    return common;
  }
  return null;
}

function flexNumber(token: string): string | null {
  var trimmed = token.trim();
  var lower = trimmed.toLowerCase();
  if (/^(?:calc|min|max|clamp)\(/.test(lower)) {
    if (mathType(trimmed) !== 'number') return null;
    if (lower.slice(0, 5) === 'calc(') {
      var canonicalNumberCalc = canonicalMathFunction(trimmed);
      if (canonicalNumberCalc === null) return null;
      trimmed = canonicalNumberCalc;
    }
    return trimmed;
  }
  var match = numericToken(trimmed);
  if (match === null || match[2] !== '') return null;
  var number = Number(match[1]);
  if (!isFinite(number) || number < 0) return null;
  return fmtNum(number);
}

function prepareBasisLength(text: string): string | null {
  var trimmed = text.trim();
  var lower = trimmed.toLowerCase();
  if (trimmed === '') return null;
  if (/var\(|env\(|attr\(/i.test(lower)) return trimmed;
  if (/^(?:calc|min|max|clamp)\(/.test(lower)) {
    if (!balanced(lower)) return null;
    var type = mathType(trimmed);
    if (type !== 'length' && type !== 'percentage' && type !== 'mixed') return null;
    if (lower.slice(0, 5) === 'calc(') {
      var canonicalLengthCalc = canonicalMathFunction(trimmed);
      return canonicalLengthCalc === null ? trimmed : canonicalLengthCalc;
    }
    return trimmed;
  }
  var match = numericToken(trimmed);
  if (match === null) return null;
  var number = Number(match[1]);
  var unit = match[2]!.toLowerCase();
  if (!isFinite(number) || number < 0) return null;
  if (unit === '') {
    if (number !== 0) return null;
    return '0px';
  }
  if (unit !== '%' && lengthFactor(unit, { fontSize: 16 }) === null) return null;
  return fmtNum(number) + unit;
}

export function prepareFlexBasis(text: string): string | null {
  var trimmed = text.trim();
  var lower = trimmed.toLowerCase();
  if (trimmed === '') return null;
  if (WIDE.test(lower)) return lower;
  if (/var\(|env\(|attr\(/i.test(lower)) return trimmed;
  if (
    lower === 'auto' ||
    lower === 'content' ||
    lower === 'min-content' ||
    lower === 'max-content' ||
    lower === 'fit-content' ||
    lower === 'stretch'
  ) {
    return lower;
  }
  var fn = /^(fit-content|stretch)\(([\s\S]*)\)$/i.exec(trimmed);
  if (fn !== null && balanced(trimmed)) {
    var inner = fn[2]!.trim();
    if (inner === '') return null;
    var prepared = prepareBasisLength(inner);
    if (prepared === null) return null;
    return fn[1]!.toLowerCase() + '(' + prepared + ')';
  }
  return prepareBasisLength(trimmed);
}

function expandFlexValue(text: string, lower: string): Array<[string, string]> | null {
  if (/var\(|env\(|attr\(/i.test(text)) return null;
  if (WIDE.test(lower)) {
    return [
      ['flex-grow', lower],
      ['flex-shrink', lower],
      ['flex-basis', lower],
    ];
  }
  if (lower === 'none') {
    return [
      ['flex-grow', '0'],
      ['flex-shrink', '0'],
      ['flex-basis', 'auto'],
    ];
  }
  var tokens = splitValueTokens(text);
  if (tokens.length === 0 || tokens.length > 3) return null;
  var nums = tokens.map(function (token) {
    return flexNumber(token);
  });
  var bases = tokens.map(function (token) {
    return prepareFlexBasis(token);
  });
  function assemble(grow: string | null, shrink: string | null, basis: string | null) {
    if (grow === null || shrink === null || basis === null) return null;
    return [
      ['flex-grow', grow],
      ['flex-shrink', shrink],
      ['flex-basis', basis],
    ] as Array<[string, string]>;
  }
  function roles(pattern: string): Array<[string, string]> | null {
    var grow: string | null = null;
    var shrink: string | null = null;
    var basis: string | null = null;
    for (var index = 0; index < tokens.length; index++) {
      var role = pattern.charAt(index);
      if (role === 'n') {
        var number = nums[index];
        if (number === undefined || number === null) return null;
        if (grow === null) grow = number;
        else shrink = number;
      } else {
        var value = bases[index];
        if (value === undefined || value === null) return null;
        basis = value;
      }
    }
    return assemble(grow, shrink, basis);
  }
  if (tokens.length === 1) {
    if (nums[0] !== null && nums[0] !== undefined) {
      return assemble(nums[0], '1', '0%');
    }
    if (bases[0] !== null && bases[0] !== undefined) {
      return assemble('1', '1', bases[0]);
    }
    return null;
  }
  if (tokens.length === 2) {
    if (nums[0] !== null && nums[0] !== undefined && nums[1] !== null && nums[1] !== undefined) {
      return assemble(nums[0], nums[1], '0%');
    }
    if (nums[0] !== null && nums[0] !== undefined && bases[1] !== null && bases[1] !== undefined) {
      return assemble(nums[0], '1', bases[1]);
    }
    if (bases[0] !== null && bases[0] !== undefined && nums[1] !== null && nums[1] !== undefined) {
      return assemble(nums[1], '1', bases[0]);
    }
    return null;
  }
  var ordered = roles('nnb');
  if (ordered !== null) return ordered;
  if (nums[0] === null || nums[0] === undefined) return roles('bnn');
  return null;
}

function expandFlexFlowValue(text: string, lower: string): Array<[string, string]> | null {
  if (/var\(|env\(|attr\(/i.test(text)) return null;
  if (WIDE.test(lower)) {
    return [
      ['flex-direction', lower],
      ['flex-wrap', lower],
    ];
  }
  var tokens = splitValueTokens(text);
  if (tokens.length === 0 || tokens.length > 2) return null;
  var directions = ['row', 'row-reverse', 'column', 'column-reverse'];
  var wraps = ['nowrap', 'wrap', 'wrap-reverse'];
  var direction: string | null = null;
  var wrap: string | null = null;
  for (var index = 0; index < tokens.length; index++) {
    var token = tokens[index]!.toLowerCase();
    if (directions.indexOf(token) !== -1) {
      if (direction !== null) return null;
      direction = token;
    } else if (wraps.indexOf(token) !== -1) {
      if (wrap !== null) return null;
      wrap = token;
    } else {
      return null;
    }
  }
  return [
    ['flex-direction', direction === null ? 'row' : direction],
    ['flex-wrap', wrap === null ? 'nowrap' : wrap],
  ];
}

function expandSizeShorthand(
  name: string,
  trimmed: string,
  lower: string,
): Array<[string, string]> | null {
  var names = shorthandLonghands(name)!;
  if (WIDE.test(lower)) {
    return [
      [names[0]!, lower],
      [names[1]!, lower],
    ];
  }
  if (/var\(|env\(|attr\(/i.test(trimmed)) return null;
  var grammarName = name === 'size' ? 'width' : name === 'min-size' ? 'min-width' : 'max-width';
  var grammar = SIZE_PROPERTIES[grammarName]!;
  if (name === 'max-size') {
    // The shorthand grammar has no obsolete `available` or box keyword.
    grammar = { ...grammar, allowBox: false, allowAvailable: false };
  }
  var tokens = splitValueTokens(trimmed);
  if (tokens.length === 0 || tokens.length > 2) return null;
  var first = checkSizeToken(tokens[0]!.toLowerCase(), grammar);
  if (first === null) return null;
  var second = tokens.length === 1 ? first : checkSizeToken(tokens[1]!.toLowerCase(), grammar);
  if (second === null) return null;
  return [
    [names[0]!, first],
    [names[1]!, second],
  ];
}

function prepareInsetComponent(text: string): string | null {
  var lower = text.toLowerCase();
  if (WIDE.test(lower)) return lower;
  if (/var\(|env\(|attr\(/.test(lower)) return text;
  if (lower === 'auto') return 'auto';
  if (/^(?:calc|min|max|clamp|progress)\(/i.test(text)) {
    if (!balanced(text) || text.charAt(text.length - 1) !== ')') return null;
    var kind = mathValueKind(text);
    if (kind !== 'length' && kind !== 'percentage' && kind !== 'mixed') return null;
    var canonical = canonicalMathValue(text);
    return canonical === null ? text : canonical;
  }
  var match = numericToken(text);
  if (match === null) return null;
  var number = Number(match[1]);
  if (!isFinite(number)) return null;
  var unit = match[2]!.toLowerCase();
  if (unit === '') return number === 0 ? '0px' : null;
  if (unit !== '%' && !isLengthUnit(unit)) return null;
  return fmtNum(number) + unit;
}

export function expandShorthand(name: string, text: string): Array<[string, string]> | null {
  var trimmed = text.trim();
  var lower = trimmed.toLowerCase();
  if (lower === '') return null;
  if (isBackgroundShorthand(name)) {
    var backgroundExpansion = expandBackgroundShorthand(name, trimmed);
    if (backgroundExpansion !== null) return backgroundExpansion;
    return null;
  }
  if (isBorderShorthand(name)) return expandBorderShorthand(name, trimmed);
  var logicalExpansion = expandLogicalShorthand(name, trimmed);
  if (logicalExpansion !== undefined) return logicalExpansion;
  var gapExpansion = expandGapDecorationsShorthand(name, trimmed);
  if (gapExpansion !== undefined) return gapExpansion;
  if (name === 'size' || name === 'min-size' || name === 'max-size') {
    return expandSizeShorthand(name, trimmed, lower);
  }
  if (isGridShorthand(name)) return expandGridShorthand(name, trimmed);
  if (name === 'column-rule') return expandColumnRule(trimmed);
  if (name === 'columns') return expandColumns(trimmed);
  if (name === 'font') return expandFontShorthand(trimmed);
  if (name === 'font-variant') return expandFontVariantShorthand(trimmed);
  if (name === 'text-decoration') return expandTextDecoration(trimmed);
  if (name === 'text-emphasis') return expandTextEmphasis(trimmed);
  if (name === 'position-try') return expandPositionTryShorthand(trimmed);
  if (name === 'outline') return expandOutline(trimmed);
  if (name === 'line-clamp' || name === '-webkit-line-clamp') {
    return expandOverflowShorthand(name, trimmed);
  }
  if (name === 'container') return expandContainerShorthand(trimmed);
  if (name === 'text-box') return expandTextBoxShorthand(trimmed);
  if (name === 'flex') return expandFlexValue(trimmed, lower);
  if (name === 'flex-flow') return expandFlexFlowValue(trimmed, lower);
  if (name === 'scroll-timeline' || name === 'view-timeline') {
    return expandTimelineShorthand(name, trimmed);
  }
  if (name === 'animation-range') {
    return expandAnimationRangeShorthand(trimmed);
  }
  if (name === 'animation') return expandAnimationShorthand(trimmed);
  if (name === 'transition') return expandTransitionShorthand(trimmed);
  if (name === 'list-style') return expandListStyleShorthand(trimmed);
  if (name === 'mask') return expandMaskShorthand(trimmed);
  if (
    name === 'scroll-margin' ||
    name === 'scroll-padding' ||
    name === 'scroll-margin-block' ||
    name === 'scroll-margin-inline' ||
    name === 'scroll-padding-block' ||
    name === 'scroll-padding-inline'
  ) {
    return expandScrollSnapShorthand(name, trimmed);
  }
  if (name === 'block-step') return expandBlockStepShorthand(trimmed);
  if (name === 'text-wrap') return expandTextWrapShorthand(trimmed);
  if (name === 'white-space') return expandWhiteSpaceShorthand(trimmed);
  if (name === 'timeline-trigger') return expandTimelineTrigger(trimmed);
  if (name === 'timeline-trigger-activation-range') {
    return expandTimelineTriggerActivationRange(trimmed);
  }
  if (name === 'timeline-trigger-active-range') {
    return expandTimelineTriggerActiveRange(trimmed);
  }
  if (name === 'inset-block' || name === 'inset-inline') {
    var insetNames = shorthandLonghands(name)!;
    if (WIDE.test(lower)) {
      return [
        [insetNames[0]!, lower],
        [insetNames[1]!, lower],
      ];
    }
    var insetTokens = splitValueTokens(trimmed);
    if (insetTokens.length === 0 || insetTokens.length > 2) return null;
    var insetValues: string[] = [];
    for (var ii = 0; ii < insetTokens.length; ii++) {
      if (WIDE.test(insetTokens[ii]!.toLowerCase())) return null;
      var preparedInset = prepareInsetComponent(insetTokens[ii]!);
      if (preparedInset === null) return null;
      insetValues.push(preparedInset);
    }
    return [
      [insetNames[0]!, insetValues[0]!],
      [insetNames[1]!, insetValues.length > 1 ? insetValues[1]! : insetValues[0]!],
    ];
  }
  if (name === 'margin' || name === 'padding') {
    if (WIDE.test(lower)) {
      return [
        [name + '-top', lower],
        [name + '-right', lower],
        [name + '-bottom', lower],
        [name + '-left', lower],
      ];
    }
    var boxTokens = splitValueTokens(trimmed);
    var logicalBox = boxTokens.length > 0 && boxTokens[0]!.toLowerCase() === 'logical';
    if (logicalBox) boxTokens = boxTokens.slice(1);
    if (boxTokens.length === 0 || boxTokens.length > 4) return null;
    var boxDef = {
      kind: 'length',
      allowUnitlessZero: true,
      allowPercent: true,
      allowAuto: name === 'margin',
      nonneg: name === 'padding',
      initial: '0px',
    } as unknown as SvgDef;
    var boxValues: string[] = [];
    for (var boxIndex = 0; boxIndex < boxTokens.length; boxIndex++) {
      var boxValue = normalizeLength(boxDef, boxTokens[boxIndex]!, 'specified');
      if (boxValue === null) return null;
      boxValues.push(boxValue);
    }
    var boxTopValue = boxValues[0]!;
    var boxRightValue = boxValues.length > 1 ? boxValues[1]! : boxTopValue;
    var boxBottomValue = boxValues.length > 2 ? boxValues[2]! : boxTopValue;
    var boxLeftValue = boxValues.length > 3 ? boxValues[3]! : boxRightValue;
    if (logicalBox) {
      return [
        [name + '-block-start', boxTopValue],
        [name + '-inline-start', boxRightValue],
        [name + '-block-end', boxBottomValue],
        [name + '-inline-end', boxLeftValue],
      ];
    }
    return [
      [name + '-top', boxTopValue],
      [name + '-right', boxRightValue],
      [name + '-bottom', boxBottomValue],
      [name + '-left', boxLeftValue],
    ];
  }
  if (lower === 'overflow') return null;
  if (name === 'overflow') {
    var overflowTokens = splitValueTokens(trimmed);
    if (overflowTokens.length === 0 || overflowTokens.length > 2) return null;
    var allowedOverflow = ['visible', 'hidden', 'clip', 'scroll', 'auto', 'overlay'];
    for (var ofIndex = 0; ofIndex < overflowTokens.length; ofIndex++) {
      if (allowedOverflow.indexOf(overflowTokens[ofIndex]!.toLowerCase()) === -1) return null;
    }
    var ox = overflowTokens[0]!.toLowerCase();
    var oy = overflowTokens.length > 1 ? overflowTokens[1]!.toLowerCase() : ox;
    return [
      ['overflow-x', ox],
      ['overflow-y', oy],
    ];
  }
  if (name === 'overscroll-behavior') {
    var overscrollTokens = splitValueTokens(trimmed);
    if (overscrollTokens.length === 0 || overscrollTokens.length > 2) return null;
    var allowedOverscroll = ['contain', 'none', 'auto', 'chain'];
    for (var osIndex = 0; osIndex < overscrollTokens.length; osIndex++) {
      if (allowedOverscroll.indexOf(overscrollTokens[osIndex]!.toLowerCase()) === -1) return null;
    }
    var osx = overscrollTokens[0]!.toLowerCase();
    var osy = overscrollTokens.length > 1 ? overscrollTokens[1]!.toLowerCase() : osx;
    return [
      ['overscroll-behavior-x', osx],
      ['overscroll-behavior-y', osy],
    ];
  }
  var names = shorthandLonghands(name);
  if (names === null) return null;
  if (WIDE.test(lower)) {
    return [
      [names[0]!, lower],
      [names[1]!, lower],
    ];
  }
  if (name === 'gap') {
    var tokens = splitValueTokens(trimmed);
    if (tokens.length === 0 || tokens.length > 2) return null;
    var row = prepareGapValue(tokens[0]!);
    if (row === null) return null;
    var column = tokens.length === 1 ? row : prepareGapValue(tokens[1]!);
    if (column === null) return null;
    return [
      ['row-gap', row],
      ['column-gap', column],
    ];
  }
  var alignName = names[0]!;
  var justifyName = names[1]!;
  var placeTokens = splitValueTokens(trimmed);
  if (placeTokens.length === 0) return null;
  for (var count = 1; count <= placeTokens.length && count <= 4; count++) {
    var alignText = placeTokens.slice(0, count).join(' ');
    var align = prepareAlignmentValue(alignName, alignText);
    if (align === null) continue;
    var rest = placeTokens.slice(count).join(' ');
    var justify: string | null;
    if (rest === '') {
      if (name === 'place-content' && /^(?:baseline|last baseline)$/.test(align)) {
        justify = 'start';
      } else {
        justify = align;
      }
    } else {
      justify = prepareAlignmentValue(justifyName, rest);
      if (justify === null) continue;
    }
    return [
      [alignName, align],
      [justifyName, justify],
    ];
  }
  return null;
}

// Sets or clears a shorthand in a declaration list. Returns false when the
// value is invalid and must leave the list unchanged.
export function setShorthand(
  items: StyleItem[],
  name: string,
  text: string,
  important: boolean,
): boolean {
  var names = shorthandLonghands(name);
  if (names === null) return true;
  if (text.trim() === '') {
    removeItem(items, name);
    for (var clear = 0; clear < names.length; clear++) removeItem(items, names[clear]!);
    return true;
  }
  if (/var\(|env\(|attr\(/i.test(text)) {
    removeItem(items, name);
    for (var pending = 0; pending < names.length; pending++) removeItem(items, names[pending]!);
    putItem(items, name, text.trim(), important);
    return true;
  }
  var expansion = expandShorthand(name, text);
  if (expansion === null) return false;
  removeItem(items, name);
  for (var put = 0; put < expansion.length; put++) {
    putItem(items, expansion[put]![0], expansion[put]![1], important);
  }
  return true;
}

var GAP_DEF = {
  kind: 'length',
  allowUnitlessZero: true,
  allowPercent: true,
  nonneg: true,
  initial: 'normal',
} as unknown as SvgDef;

// Computes the gap lengths against the element font size and clamps a negative
// calc() result to zero.
export function computeGapLengths(items: StyleItem[], ctx: StyleCtx): void {
  var names = ['row-gap', 'column-gap'];
  for (var index = 0; index < names.length; index++) {
    var position = findItem(items, names[index]!);
    if (position === -1) continue;
    var raw = String(items[position]!.value).trim();
    var lower = raw.toLowerCase();
    if (lower === 'normal' || /var\(|env\(|attr\(/.test(lower)) continue;
    var computed = normalizeLength(GAP_DEF, raw, 'computed', ctx);
    if (computed === null) {
      items.splice(position, 1);
      continue;
    }
    items[position]!.value = computed;
  }
}

// Expands the shorthands and legacy aliases that arrive from a stylesheet or a
// style attribute into their longhands. An invalid shorthand is dropped.
export function expandShorthandItems(items: StyleItem[], keepPageSize?: boolean): void {
  for (var index = 0; index < items.length;) {
    var item = items[index]!;
    var canonical = canonicalProperty(item.name);
    if (keepPageSize === true && canonical === 'size') {
      index++;
      continue;
    }
    if (isShorthand(canonical)) {
      var expansion = expandShorthand(canonical, item.value);
      if (expansion === null && /var\(|env\(|attr\(/i.test(item.value)) {
        item.name = canonical;
        index++;
        continue;
      }
      items.splice(index, 1);
      if (expansion === null) continue;
      var inserted: StyleItem[] = [];
      for (var expanded = 0; expanded < expansion.length; expanded++) {
        inserted.push({
          name: expansion[expanded]![0],
          value: expansion[expanded]![1],
          important: item.important,
        });
      }
      items.splice(index, 0, ...inserted);
      index += inserted.length;
      continue;
    }
    if (canonical !== item.name) {
      item.name = canonical;
    }
    if (isGridLonghand(canonical)) {
      var gridPrepared = prepareGridValue(canonical, item.value);
      if (gridPrepared === null) {
        items.splice(index, 1);
        continue;
      }
      item.value = gridPrepared;
    }
    index++;
  }
  var seenGrid: Record<string, boolean> = {};
  for (var reverse = items.length - 1; reverse >= 0; reverse--) {
    var reverseName = items[reverse]!.name;
    if (!isGridLonghand(reverseName)) continue;
    if (seenGrid[reverseName]) {
      items.splice(reverse, 1);
      continue;
    }
    seenGrid[reverseName] = true;
  }
}

// Expands `scroll-timeline` and `view-timeline` into their longhand lists.
function expandTimelineShorthand(name: string, trimmed: string): Array<[string, string]> | null {
  var lower = trimmed.toLowerCase();
  var names: string[];
  var axes: string[];
  var insets: string[] = [];
  if (WIDE.test(lower)) {
    if (name === 'scroll-timeline') {
      return [
        ['scroll-timeline-name', lower],
        ['scroll-timeline-axis', lower],
      ];
    }
    return [
      ['view-timeline-name', lower],
      ['view-timeline-axis', lower],
      ['view-timeline-inset', lower],
    ];
  }
  names = [];
  axes = [];
  var items = splitValueTokens(trimmed.replace(/,/g, ' , '));
  var groups: string[][] = [[]];
  for (var i = 0; i < items.length; i++) {
    if (items[i] === ',') {
      if (groups[groups.length - 1]!.length === 0) return null;
      groups.push([]);
    } else {
      groups[groups.length - 1]!.push(items[i]!);
    }
  }
  if (groups[groups.length - 1]!.length === 0) return null;
  for (var g = 0; g < groups.length; g++) {
    var tokens = groups[g]!;
    var itemName = tokens[0]!;
    if (itemName.toLowerCase() !== 'none' && !/^--[A-Za-z0-9_-]+$/.test(itemName)) return null;
    var axis: string | null = null;
    var insetTokens: string[] = [];
    for (var t = 1; t < tokens.length; t++) {
      var token = tokens[t]!;
      var tokenLower = token.toLowerCase();
      var axisKeyword =
        tokenLower === 'block' ||
        tokenLower === 'inline' ||
        tokenLower === 'x' ||
        tokenLower === 'y';
      if (axisKeyword) {
        if (axis !== null) return null;
        axis = tokenLower;
      } else if (name === 'view-timeline') {
        insetTokens.push(token);
      } else {
        return null;
      }
    }
    axis = axis === null ? 'block' : axis;
    names.push(itemName);
    axes.push(axis);
    if (name === 'view-timeline') {
      var inset =
        insetTokens.length === 0 ? 'auto' : parseInsetList(insetTokens.join(' '), false, null);
      if (inset === null) return null;
      insets.push(inset);
    }
  }
  if (name === 'scroll-timeline') {
    return [
      ['scroll-timeline-name', names.join(', ')],
      ['scroll-timeline-axis', axes.join(', ')],
    ];
  }
  return [
    ['view-timeline-name', names.join(', ')],
    ['view-timeline-axis', axes.join(', ')],
    ['view-timeline-inset', insets.join(', ')],
  ];
}

function splitTopLevelCommas(text: string): string[] {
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
  return parts;
}

var ANIMATION_RANGE_NAMES = [
  'cover',
  'contain',
  'entry',
  'exit',
  'entry-crossing',
  'exit-crossing',
  'scroll',
];

function expandAnimationRangeShorthand(trimmed: string): Array<[string, string]> | null {
  var lower = trimmed.toLowerCase();
  if (WIDE.test(lower)) {
    return [
      ['animation-range-start', lower],
      ['animation-range-end', lower],
    ];
  }
  var parts = splitTopLevelCommas(trimmed);
  var starts: string[] = [];
  var ends: string[] = [];
  for (var i = 0; i < parts.length; i++) {
    if (parts[i] === '') return null;
    var tokens = splitValueTokens(parts[i]!);
    if (tokens.length === 0 || tokens.length > 4) return null;
    var firstLower = tokens[0]!.toLowerCase();
    var startLength = 1;
    if (ANIMATION_RANGE_NAMES.indexOf(firstLower) !== -1 && tokens.length >= 2) {
      var secondLower = tokens[1]!.toLowerCase();
      if (
        secondLower !== 'normal' &&
        secondLower !== 'auto' &&
        ANIMATION_RANGE_NAMES.indexOf(secondLower) === -1
      ) {
        startLength = 2;
      }
    }
    var startText = tokens.slice(0, startLength).join(' ');
    var endTokens = tokens.slice(startLength);
    var start = parseAnimationRange(startText, false, null, false);
    if (start === null) return null;
    var end: string | null;
    if (endTokens.length === 0) {
      if (ANIMATION_RANGE_NAMES.indexOf(firstLower) !== -1) {
        end = parseAnimationRange(firstLower, false, null, true);
      } else {
        end = 'normal';
      }
    } else {
      end = parseAnimationRange(endTokens.join(' '), false, null, true);
    }
    if (end === null) return null;
    starts.push(start);
    ends.push(end);
  }
  return [
    ['animation-range-start', starts.join(', ')],
    ['animation-range-end', ends.join(', ')],
  ];
}

var ANIMATION_RANGE_NAME_SET = ANIMATION_RANGE_NAMES;

function isPlainRangeOffset(value: string): boolean {
  var lower = value.toLowerCase();
  if (lower === 'normal') return false;
  for (var i = 0; i < ANIMATION_RANGE_NAME_SET.length; i++) {
    var name = ANIMATION_RANGE_NAME_SET[i]!;
    if (lower === name || lower.indexOf(name + ' ') === 0) return false;
  }
  return true;
}

function animationRangeShorthandValue(get: (name: string) => string): string {
  var start = get('animation-range-start');
  var end = get('animation-range-end');
  if (start === '' || end === '') return '';
  var startLower = start.toLowerCase();
  var endLower = end.toLowerCase();
  if (WIDE.test(startLower) || WIDE.test(endLower)) {
    return startLower === endLower ? startLower : '';
  }
  var startItems = splitTopLevelCommas(start);
  var endItems = splitTopLevelCommas(end);
  if (startItems.length !== endItems.length) return '';
  var out: string[] = [];
  for (var i = 0; i < startItems.length; i++) {
    var s = startItems[i]!;
    var e = endItems[i]!;
    if (s === '') return '';
    if (e === '' || s === e) {
      out.push(s);
      continue;
    }
    var eLower = e.toLowerCase();
    if ((eLower === 'normal' || eLower === '100%') && isPlainRangeOffset(s)) {
      out.push(s);
      continue;
    }
    var sLower = s.toLowerCase();
    if (eLower.indexOf(' ') === -1 && sLower.indexOf(eLower + ' ') === 0) {
      out.push(s);
      continue;
    }
    out.push(s + ' ' + e);
  }
  return out.join(', ');
}
