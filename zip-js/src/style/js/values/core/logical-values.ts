// CSS Logical Properties shorthands, computed values for logical border and
// box properties, and resolved logical sizes.

import { splitValueTokens } from './env';
import { checkInsetOffset } from './declaration-checks';
import { WIDE_KEYWORDS, balanced, checkColorToken } from './declaration-grammars';
import { canonicalMathValue, mathValueKind } from './math-canonical';
import { calcExpression, fmtComputedNumber, normalizeLength } from './normalize-length';
import { namedColorToRgb, normalizeColor } from './normalize-color';
import { computedColorOf } from './computed-values-color';
import { find, put } from './properties';
import { containingBlockWidthForElement, inlineItemsFor, stylesheetItems } from './trees';
import type { StyleCtx } from './state';
import type { StyleItem } from './computed-values-types';

var LOGICAL_WIDE = /^(?:inherit|initial|unset|revert|revert-layer)$/;

var LOGICAL_BORDER_STYLES = [
  'none',
  'hidden',
  'dotted',
  'dashed',
  'solid',
  'double',
  'groove',
  'ridge',
  'inset',
  'outset',
];

var LOGICAL_SHORTHANDS: Record<string, string[]> = {
  inset: ['top', 'right', 'bottom', 'left'],
  'margin-block': ['margin-block-start', 'margin-block-end'],
  'margin-inline': ['margin-inline-start', 'margin-inline-end'],
  'padding-block': ['padding-block-start', 'padding-block-end'],
  'padding-inline': ['padding-inline-start', 'padding-inline-end'],
  'border-block': [
    'border-block-start-width',
    'border-block-start-style',
    'border-block-start-color',
    'border-block-end-width',
    'border-block-end-style',
    'border-block-end-color',
  ],
  'border-inline': [
    'border-inline-start-width',
    'border-inline-start-style',
    'border-inline-start-color',
    'border-inline-end-width',
    'border-inline-end-style',
    'border-inline-end-color',
  ],
  'border-block-start': [
    'border-block-start-width',
    'border-block-start-style',
    'border-block-start-color',
  ],
  'border-block-end': [
    'border-block-end-width',
    'border-block-end-style',
    'border-block-end-color',
  ],
  'border-inline-start': [
    'border-inline-start-width',
    'border-inline-start-style',
    'border-inline-start-color',
  ],
  'border-inline-end': [
    'border-inline-end-width',
    'border-inline-end-style',
    'border-inline-end-color',
  ],
  'border-block-width': ['border-block-start-width', 'border-block-end-width'],
  'border-block-style': ['border-block-start-style', 'border-block-end-style'],
  'border-block-color': ['border-block-start-color', 'border-block-end-color'],
  'border-inline-width': ['border-inline-start-width', 'border-inline-end-width'],
  'border-inline-style': ['border-inline-start-style', 'border-inline-end-style'],
  'border-inline-color': ['border-inline-start-color', 'border-inline-end-color'],
};

export function isLogicalShorthand(name: string): boolean {
  return LOGICAL_SHORTHANDS[name] !== undefined;
}

export function logicalLonghands(name: string): string[] | null {
  var names = LOGICAL_SHORTHANDS[name];
  return names === undefined ? null : names.slice();
}

function logicalBoxValue(kind: string, token: string): string | null {
  var lower = token.toLowerCase();
  if (LOGICAL_WIDE.test(lower)) return lower;
  if (/var\(|env\(|attr\(/i.test(lower)) return token;
  if (kind !== 'padding') return checkInsetOffset(token);
  if (lower.slice(0, 5) === 'calc(' || /^(?:min|max|clamp|progress)\(/i.test(lower)) {
    if (!balanced(token) || token.charAt(token.length - 1) !== ')') return null;
    var mathKind = mathValueKind(token);
    if (mathKind !== 'length' && mathKind !== 'percentage' && mathKind !== 'mixed') return null;
    return canonicalMathValue(token);
  }
  return normalizeLength(
    {
      kind: 'length',
      initial: '0px',
      allowUnitlessZero: true,
      allowPercent: true,
      nonneg: true,
    },
    token,
    'specified',
  );
}

function logicalBorderWidthValue(token: string): string | null {
  var lower = token.toLowerCase();
  if (LOGICAL_WIDE.test(lower)) return lower;
  if (/var\(|env\(|attr\(/i.test(lower)) return token;
  if (lower === 'thin' || lower === 'medium' || lower === 'thick') return lower;
  if (lower.slice(0, 5) === 'calc(' || /^(?:min|max|clamp|progress)\(/i.test(lower)) {
    if (!balanced(token) || token.charAt(token.length - 1) !== ')') return null;
    if (mathValueKind(token) !== 'length') return null;
    return canonicalMathValue(token);
  }
  return normalizeLength(
    {
      kind: 'length',
      initial: '0px',
      allowUnitlessZero: true,
      allowPercent: false,
      nonneg: true,
    },
    token,
    'specified',
  );
}

function logicalBorderStyleValue(token: string): string | null {
  var lower = token.toLowerCase();
  if (LOGICAL_WIDE.test(lower)) return lower;
  return LOGICAL_BORDER_STYLES.indexOf(lower) === -1 ? null : lower;
}

function logicalColorValue(token: string): string | null {
  var lower = token.toLowerCase();
  if (LOGICAL_WIDE.test(lower)) return lower;
  return checkColorToken(token);
}

function logicalExpandBox(
  kind: string,
  names: string[],
  trimmed: string,
  lower: string,
): Array<[string, string]> | null {
  if (LOGICAL_WIDE.test(lower)) {
    if (names.length !== 2 && names.length !== 4) return null;
    return names.map(function (longhand): [string, string] {
      return [longhand, lower];
    });
  }
  if (/var\(|env\(|attr\(/i.test(trimmed)) return null;
  var tokens = splitValueTokens(trimmed);
  if (tokens.length === 0 || tokens.length > names.length) return null;
  var values: string[] = [];
  for (var index = 0; index < tokens.length; index++) {
    var value = logicalBoxValue(kind, tokens[index]!);
    if (value === null || LOGICAL_WIDE.test(value)) return null;
    values.push(value);
  }
  if (names.length === 2) {
    return [
      [names[0]!, values[0]!],
      [names[1]!, values.length > 1 ? values[1]! : values[0]!],
    ];
  }
  var top = values[0]!;
  var right = values.length > 1 ? values[1]! : top;
  var bottom = values.length > 2 ? values[2]! : top;
  var left = values.length > 3 ? values[3]! : right;
  return [
    [names[0]!, top],
    [names[1]!, right],
    [names[2]!, bottom],
    [names[3]!, left],
  ];
}

function logicalExpandPair(
  names: string[],
  prepare: (token: string) => string | null,
  trimmed: string,
  lower: string,
): Array<[string, string]> | null {
  if (LOGICAL_WIDE.test(lower)) {
    return [
      [names[0]!, lower],
      [names[1]!, lower],
    ];
  }
  if (/var\(|env\(|attr\(/i.test(trimmed)) return null;
  var tokens = splitValueTokens(trimmed);
  if (tokens.length === 0 || tokens.length > 2) return null;
  var first = prepare(tokens[0]!);
  if (first === null || LOGICAL_WIDE.test(first)) return null;
  var second = tokens.length === 1 ? first : prepare(tokens[1]!);
  if (second === null || LOGICAL_WIDE.test(second)) return null;
  return [
    [names[0]!, first],
    [names[1]!, second],
  ];
}

function parseLogicalBorderSide(
  trimmed: string,
  lower: string,
): { keyword?: string; width: string; style: string; color: string } | null {
  if (LOGICAL_WIDE.test(lower)) return { keyword: lower, width: lower, style: lower, color: lower };
  if (/var\(|env\(|attr\(/i.test(trimmed)) return null;
  var tokens = splitValueTokens(trimmed);
  if (tokens.length === 0 || tokens.length > 3) return null;
  var width: string | null = null;
  var style: string | null = null;
  var color: string | null = null;
  for (var index = 0; index < tokens.length; index++) {
    var token = tokens[index]!;
    if (LOGICAL_WIDE.test(token.toLowerCase())) return null;
    if (width === null) {
      var parsedWidth = logicalBorderWidthValue(token);
      if (parsedWidth !== null) {
        width = parsedWidth;
        continue;
      }
    }
    if (style === null) {
      var parsedStyle = logicalBorderStyleValue(token);
      if (parsedStyle !== null) {
        style = parsedStyle;
        continue;
      }
    }
    if (color === null) {
      var parsedColor = logicalColorValue(token);
      if (parsedColor !== null) {
        color = parsedColor;
        continue;
      }
    }
    return null;
  }
  return {
    width: width === null ? 'medium' : width,
    style: style === null ? 'none' : style,
    color: color === null ? 'currentcolor' : color,
  };
}

function expandLogicalBorderSide(
  name: string,
  trimmed: string,
  lower: string,
): Array<[string, string]> | null {
  var parsed = parseLogicalBorderSide(trimmed, lower);
  if (parsed === null) return null;
  var names = LOGICAL_SHORTHANDS[name]!;
  if (names.length === 3) {
    return [
      [names[0]!, parsed.width],
      [names[1]!, parsed.style],
      [names[2]!, parsed.color],
    ];
  }
  var sideNames = [
    'border-block-start',
    'border-block-end',
    'border-inline-start',
    'border-inline-end',
  ];
  var axis = name === 'border-block' ? 'border-block' : 'border-inline';
  var rows: Array<[string, string]> = [];
  for (var side = 0; side < sideNames.length; side++) {
    if (sideNames[side]!.indexOf(axis) !== 0) continue;
    rows.push([sideNames[side]! + '-width', parsed.width]);
    rows.push([sideNames[side]! + '-style', parsed.style]);
    rows.push([sideNames[side]! + '-color', parsed.color]);
  }
  return rows;
}

export function expandLogicalShorthand(
  name: string,
  trimmed: string,
): Array<[string, string]> | null | undefined {
  var names = LOGICAL_SHORTHANDS[name];
  if (names === undefined) return undefined;
  var lower = trimmed.toLowerCase();
  if (name === 'inset') return logicalExpandBox('inset', names, trimmed, lower);
  if (name === 'margin-block' || name === 'margin-inline') {
    return logicalExpandBox('margin', names, trimmed, lower);
  }
  if (name === 'padding-block' || name === 'padding-inline') {
    return logicalExpandBox('padding', names, trimmed, lower);
  }
  if (name === 'border-block-width' || name === 'border-inline-width') {
    return logicalExpandPair(names, logicalBorderWidthValue, trimmed, lower);
  }
  if (name === 'border-block-style' || name === 'border-inline-style') {
    return logicalExpandPair(names, logicalBorderStyleValue, trimmed, lower);
  }
  if (name === 'border-block-color' || name === 'border-inline-color') {
    return logicalExpandPair(names, logicalColorValue, trimmed, lower);
  }
  return expandLogicalBorderSide(name, trimmed, lower);
}

function logicalSerializeBox(values: string[]): string {
  if (values.length === 4) {
    if (values[0] === values[1] && values[1] === values[2] && values[2] === values[3]) {
      return values[0]!;
    }
    if (values[0] === values[2] && values[1] === values[3]) {
      return values[0]! + ' ' + values[1]!;
    }
    if (values[1] === values[3]) {
      return values[0]! + ' ' + values[1]! + ' ' + values[2]!;
    }
    return values.join(' ');
  }
  return values[0] === values[1] ? values[0]! : values[0]! + ' ' + values[1]!;
}

function logicalAxisSerialization(name: string, get: (longhand: string) => string): string {
  var names = LOGICAL_SHORTHANDS[name]!;
  if (names.length === 4) {
    var boxValues: string[] = [];
    for (var boxIndex = 0; boxIndex < names.length; boxIndex++) {
      var boxValue = get(names[boxIndex]!);
      if (boxValue === '') return '';
      boxValues.push(boxValue);
    }
    return logicalSerializeBox(boxValues);
  }
  var first = get(names[0]!);
  var second = get(names[1]!);
  if (first === '' || second === '') return '';
  if (first === second) return first;
  if (LOGICAL_WIDE.test(first.toLowerCase()) || LOGICAL_WIDE.test(second.toLowerCase())) return '';
  return first + ' ' + second;
}

function logicalBorderSideSerialization(
  sideName: string,
  get: (longhand: string) => string,
  computed: boolean,
): string {
  var width = get(sideName + '-width');
  var style = get(sideName + '-style');
  var color = get(sideName + '-color');
  if (width === '' || style === '' || color === '') return '';
  var widthLower = width.toLowerCase();
  var styleLower = style.toLowerCase();
  var colorLower = color.toLowerCase();
  if (
    LOGICAL_WIDE.test(widthLower) ||
    LOGICAL_WIDE.test(styleLower) ||
    LOGICAL_WIDE.test(colorLower)
  ) {
    return widthLower === styleLower && styleLower === colorLower ? width : '';
  }
  var parts: string[] = [];
  if (computed) {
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

export function logicalShorthandValue(
  name: string,
  get: (longhand: string) => string,
  computed?: boolean,
): string | null {
  if (LOGICAL_SHORTHANDS[name] === undefined) return null;
  if (
    name === 'border-block-start' ||
    name === 'border-block-end' ||
    name === 'border-inline-start' ||
    name === 'border-inline-end'
  ) {
    return logicalBorderSideSerialization(name, get, computed === true);
  }
  if (name === 'border-block' || name === 'border-inline') {
    var startSide = name + '-start';
    var endSide = name + '-end';
    var startValue = logicalBorderSideSerialization(startSide, get, computed === true);
    var endValue = logicalBorderSideSerialization(endSide, get, computed === true);
    if (startValue === '' || endValue === '') return '';
    if (startValue === endValue) return startValue;
    return startValue + ' ' + endValue;
  }
  return logicalAxisSerialization(name, get);
}

function logicalSpecifiedValue(element: Element | null | undefined, name: string): string {
  if (element === null || element === undefined) return '';
  var value = '';
  var sheets = stylesheetItems(element as Element);
  for (var index = 0; index < sheets.length; index++) {
    if (sheets[index]!.name === name) value = String(sheets[index]!.value);
  }
  var inline = inlineItemsFor(element as Element);
  for (var inlineIndex = 0; inlineIndex < inline.length; inlineIndex++) {
    if (inline[inlineIndex]!.name === name) value = String(inline[inlineIndex]!.value);
  }
  return value.trim();
}

function logicalParentElement(element: Element): Element | null {
  var parent = element.parentElement;
  if (parent !== null && parent !== undefined) return parent;
  var parentNode = element.parentNode;
  if (parentNode !== null && parentNode !== undefined && parentNode.nodeType === 11) {
    var host = (parentNode as ShadowRoot).host;
    if (host !== null && host !== undefined) return host;
  }
  return null;
}

function logicalContainingBlockHeight(element: Element, ctx: StyleCtx): number {
  var node = logicalParentElement(element);
  var depth = 0;
  while (node !== null && node !== undefined && depth < 32) {
    var raw = logicalSpecifiedValue(node, 'height').toLowerCase();
    if (raw !== '' && !/^(?:auto|initial|inherit|unset|revert|revert-layer)$/.test(raw)) {
      var px = logicalPixelLength(raw, ctx, 0, 0);
      if (px !== null) return px;
    }
    node = logicalParentElement(node);
    depth++;
  }
  var view = element.ownerDocument?.defaultView ?? globalThis;
  return Number((view as any).innerHeight) || globalThis.innerHeight || 768;
}

function logicalPixelLength(
  raw: string,
  ctx: StyleCtx,
  percentBase: number,
  depth: number,
): number | null {
  var text = raw.trim();
  if (text === '') return null;
  var lower = text.toLowerCase();
  if (lower === '0') return 0;
  var inner =
    lower.slice(0, 5) === 'calc(' && text.charAt(text.length - 1) === ')'
      ? text.slice(5, -1)
      : text;
  var calc = calcExpression(inner, true, ctx);
  if (calc !== null && calc.length) {
    var px = calc.px! + (calc.pct! * percentBase) / 100;
    return isFinite(px) ? px : null;
  }
  return null;
}

function logicalContentSize(
  element: Element,
  axis: 'width' | 'height',
  ctx: StyleCtx,
  depth: number,
): number {
  if (depth > 10) return 0;
  var total = 0;
  var children = element.children;
  if (children === null || children === undefined) return 0;
  for (var index = 0; index < children.length; index++) {
    var child = children[index] as Element;
    var raw = logicalSpecifiedValue(child, axis).toLowerCase();
    if (raw === '' || raw === 'auto' || raw === 'initial' || raw === 'unset') {
      total += logicalContentSize(child, axis, ctx, depth + 1);
      continue;
    }
    if (raw === 'min-content' || raw === 'max-content' || raw === 'fit-content') {
      total += logicalContentSize(child, axis, ctx, depth + 1);
      continue;
    }
    var base = 0;
    if (raw.indexOf('%') !== -1) {
      var parent = logicalParentElement(child);
      base =
        axis === 'width'
          ? containingBlockWidthForElement(parent)
          : logicalContainingBlockHeight(child, ctx);
    }
    var px = logicalPixelLength(raw, ctx, base, depth);
    if (px !== null) total += Math.max(0, px);
  }
  return total;
}

function logicalResolveBorderWidth(raw: string, ctx: StyleCtx): string {
  var lower = raw.trim().toLowerCase();
  if (lower === 'thin') return '1px';
  if (lower === 'medium') return '3px';
  if (lower === 'thick') return '5px';
  var px = logicalPixelLength(raw, ctx, 0, 0);
  if (px === null) return raw;
  if (px < 0) px = 0;
  return fmtComputedNumber(px) + 'px';
}

function logicalEffectiveBorderStyle(items: StyleItem[], side: string): string {
  var stylePosition = find(items, 'border-' + side + '-style');
  if (stylePosition !== -1) {
    return String(items[stylePosition]!.value).trim().toLowerCase();
  }
  var shorthandPosition = find(items, 'border-style');
  if (shorthandPosition === -1) return 'none';
  var tokens = splitValueTokens(String(items[shorthandPosition]!.value).trim().toLowerCase());
  if (tokens.length === 0) return 'none';
  var index = side === 'top' ? 0 : side === 'right' ? 1 : side === 'bottom' ? 2 : 3;
  if (tokens.length === 1) return tokens[0]!;
  if (tokens.length === 2) return index % 2 === 0 ? tokens[0]! : tokens[1]!;
  if (tokens.length === 3) {
    if (index === 0) return tokens[0]!;
    if (index === 2) return tokens[2]!;
    return tokens[1]!;
  }
  return tokens[index] || tokens[0]!;
}

type LogicalSideMap = {
  blockStart: string;
  blockEnd: string;
  inlineStart: string;
  inlineEnd: string;
};

function logicalSideMap(items: StyleItem[]): LogicalSideMap {
  var wmPosition = find(items, 'writing-mode');
  var wm =
    wmPosition === -1 ? 'horizontal-tb' : String(items[wmPosition]!.value).trim().toLowerCase();
  var vertical =
    wm === 'vertical-rl' || wm === 'vertical-lr' || wm === 'sideways-rl' || wm === 'sideways-lr';
  var dirPosition = find(items, 'direction');
  var rtl =
    dirPosition === -1 ? false : String(items[dirPosition]!.value).trim().toLowerCase() === 'rtl';
  var blockStart: string;
  var blockEnd: string;
  var inlineStart: string;
  var inlineEnd: string;
  if (!vertical) {
    var blockBottom = wm === 'horizontal-bt';
    blockStart = blockBottom ? 'bottom' : 'top';
    blockEnd = blockBottom ? 'top' : 'bottom';
    inlineStart = rtl ? 'right' : 'left';
    inlineEnd = rtl ? 'left' : 'right';
  } else {
    var blockFlowLeft = wm === 'vertical-lr' || wm === 'sideways-lr';
    blockStart = blockFlowLeft ? 'left' : 'right';
    blockEnd = blockFlowLeft ? 'right' : 'left';
    if (wm === 'sideways-lr') {
      inlineStart = rtl ? 'top' : 'bottom';
    } else {
      inlineStart = rtl ? 'bottom' : 'top';
    }
    inlineEnd = inlineStart === 'top' ? 'bottom' : 'top';
  }
  return {
    blockStart: blockStart,
    blockEnd: blockEnd,
    inlineStart: inlineStart,
    inlineEnd: inlineEnd,
  };
}

function logicalCascadeStyle(
  items: StyleItem[],
  logicalStyleName: string,
  physicalStyleName: string,
  physicalSide: string,
): string {
  var logicalPosition = find(items, logicalStyleName);
  var physicalPosition = find(items, physicalStyleName);
  if (logicalPosition !== -1 && physicalPosition !== -1) {
    var logicalItem = items[logicalPosition]!;
    var physicalItem = items[physicalPosition]!;
    var useLogical = physicalItem.value === '';
    if (logicalItem.important && !physicalItem.important) useLogical = true;
    else if (logicalItem.important === physicalItem.important && logicalPosition > physicalPosition)
      useLogical = true;
    return String(useLogical ? logicalItem.value : physicalItem.value)
      .trim()
      .toLowerCase();
  }
  if (physicalPosition !== -1) {
    return String(items[physicalPosition]!.value).trim().toLowerCase();
  }
  if (logicalPosition !== -1) {
    return String(items[logicalPosition]!.value).trim().toLowerCase();
  }
  return logicalEffectiveBorderStyle(items, physicalSide);
}

function finalizeLogicalBorderWidths(items: StyleItem[], ctx: StyleCtx, element: Element): void {
  var sides = logicalSideMap(items);
  var logicalNames: Array<[string, string, string]> = [
    ['border-block-start', 'blockStart', 'block-start'],
    ['border-block-end', 'blockEnd', 'block-end'],
    ['border-inline-start', 'inlineStart', 'inline-start'],
    ['border-inline-end', 'inlineEnd', 'inline-end'],
  ];
  var physical = [
    'border-top-width',
    'border-right-width',
    'border-bottom-width',
    'border-left-width',
  ];
  var physicalSides = ['top', 'right', 'bottom', 'left'];
  for (var index = 0; index < physical.length; index++) {
    var position = find(items, physical[index]!);
    if (position === -1) continue;
    var raw = String(items[position]!.value).trim();
    if (LOGICAL_WIDE.test(raw.toLowerCase())) continue;
    var physicalSide = physicalSides[index]!;
    var logicalStyleName = 'border-inline-end-style';
    if (sides.blockStart === physicalSide) logicalStyleName = 'border-block-start-style';
    else if (sides.blockEnd === physicalSide) logicalStyleName = 'border-block-end-style';
    else if (sides.inlineStart === physicalSide) logicalStyleName = 'border-inline-start-style';
    var style = logicalCascadeStyle(
      items,
      logicalStyleName,
      'border-' + physicalSide + '-style',
      physicalSide,
    );
    if (style === 'none' || style === 'hidden') {
      items[position]!.value = '0px';
      continue;
    }
    items[position]!.value = logicalResolveBorderWidth(raw, ctx);
  }
  for (var logicalIndex = 0; logicalIndex < logicalNames.length; logicalIndex++) {
    var entry = logicalNames[logicalIndex]!;
    var logicalName = entry[0] + '-width';
    var logicalPosition = find(items, logicalName);
    if (logicalPosition === -1) continue;
    var logicalRaw = String(items[logicalPosition]!.value).trim();
    if (LOGICAL_WIDE.test(logicalRaw.toLowerCase())) continue;
    var mappedSide = String((sides as unknown as Record<string, string>)[entry[1]!]!);
    var logicalStyle = logicalCascadeStyle(
      items,
      entry[0] + '-style',
      'border-' + mappedSide + '-style',
      mappedSide,
    );
    if (logicalStyle === 'none' || logicalStyle === 'hidden') {
      items[logicalPosition]!.value = '0px';
      continue;
    }
    items[logicalPosition]!.value = logicalResolveBorderWidth(logicalRaw, ctx);
  }
  void element;
}

function logicalComputedColor(raw: string, element: Element): string | null {
  var lower = raw.trim().toLowerCase();
  if (lower === 'currentcolor') return computedColorOf(element, 0);
  if (lower === 'transparent') return 'rgba(0, 0, 0, 0)';
  var normalized = normalizeColor(raw);
  if (normalized === null) return null;
  if (normalized === 'transparent') return 'rgba(0, 0, 0, 0)';
  if (normalized === 'currentcolor') return computedColorOf(element, 0);
  var named = namedColorToRgb(normalized);
  return named === null ? normalized : named;
}

function finalizeLogicalBorderColors(items: StyleItem[], element: Element): void {
  var names = [
    'border-block-start-color',
    'border-block-end-color',
    'border-inline-start-color',
    'border-inline-end-color',
  ];
  for (var index = 0; index < names.length; index++) {
    var position = find(items, names[index]!);
    if (position === -1) continue;
    var raw = String(items[position]!.value).trim();
    if (LOGICAL_WIDE.test(raw.toLowerCase())) continue;
    var computed = logicalComputedColor(raw, element);
    if (computed !== null) items[position]!.value = computed;
  }
}

type LogicalSizeKind = 'size' | 'min' | 'max';

function logicalSizeValue(
  raw: string,
  lower: string,
  axis: 'width' | 'height',
  kind: LogicalSizeKind,
  element: Element,
  ctx: StyleCtx,
): string | null {
  if (lower === 'auto') {
    if (kind === 'min') {
      var parent = logicalParentElement(element);
      var display = parent === null ? '' : logicalSpecifiedValue(parent, 'display').toLowerCase();
      if (/(?:^|\s)(?:inline-)?(?:flex|grid)(?:\s|$)/.test(display)) return null;
      return '0px';
    }
    if (kind === 'max') return null;
    if (axis === 'width') return null;
    return fmtComputedNumber(logicalContentSize(element, 'height', ctx, 0)) + 'px';
  }
  if (lower === 'min-content' || lower === 'max-content') {
    if (kind !== 'size') return null;
    return fmtComputedNumber(logicalContentSize(element, axis, ctx, 0)) + 'px';
  }
  if (lower === 'none') return null;
  if (kind !== 'size' && raw.indexOf('%') !== -1) return null;
  var percentBase =
    axis === 'width'
      ? containingBlockWidthForElement(element)
      : logicalContainingBlockHeight(element, ctx);
  var px = logicalPixelLength(raw, ctx, percentBase, 0);
  if (px === null) return null;
  if (px < 0) px = 0;
  return fmtComputedNumber(px) + 'px';
}

function finalizeLogicalSizes(items: StyleItem[], element: Element, ctx: StyleCtx): void {
  var wmPosition = find(items, 'writing-mode');
  var wm =
    wmPosition === -1 ? 'horizontal-tb' : String(items[wmPosition]!.value).trim().toLowerCase();
  var vertical =
    wm === 'vertical-rl' || wm === 'vertical-lr' || wm === 'sideways-rl' || wm === 'sideways-lr';
  var inlineAxis: 'width' | 'height' = vertical ? 'height' : 'width';
  var blockAxis: 'width' | 'height' = vertical ? 'width' : 'height';
  var specs: Array<[string, 'width' | 'height', LogicalSizeKind]> = [
    ['inline-size', inlineAxis, 'size'],
    ['block-size', blockAxis, 'size'],
    ['min-inline-size', inlineAxis, 'min'],
    ['min-block-size', blockAxis, 'min'],
    ['max-inline-size', inlineAxis, 'max'],
    ['max-block-size', blockAxis, 'max'],
  ];
  for (var index = 0; index < specs.length; index++) {
    var spec = specs[index]!;
    var logicalName = spec[0];
    var physicalPrefix = spec[2] === 'min' ? 'min-' : spec[2] === 'max' ? 'max-' : '';
    var physicalName = physicalPrefix + spec[1];
    var position = find(items, logicalName);
    var physicalPosition = find(items, physicalName);
    if (position === -1 && physicalPosition === -1) continue;
    if (position !== -1 && physicalPosition !== -1) {
      var logicalItem = items[position]!;
      var physicalItem = items[physicalPosition]!;
      var logicalWins = physicalItem.important ? logicalItem.important : true;
      if (logicalItem.important === physicalItem.important && physicalPosition > position) {
        logicalWins = false;
      }
      if (!logicalWins) {
        var physicalRaw = String(physicalItem.value).trim();
        if (physicalRaw !== String(logicalItem.value).trim()) {
          logicalItem.value = physicalItem.value;
          continue;
        }
        logicalItem.value = physicalItem.value;
      }
      var bothRaw = String(logicalItem.value).trim();
      var bothLower = bothRaw.toLowerCase();
      if (LOGICAL_WIDE.test(bothLower)) continue;
      var bothComputed = logicalSizeValue(bothRaw, bothLower, spec[1], spec[2], element, ctx);
      if (bothComputed !== null) {
        logicalItem.value = bothComputed;
        physicalItem.value = bothComputed;
      }
      continue;
    }
    if (position === -1) {
      var onlyPhysical = items[physicalPosition]!;
      put(items, logicalName, onlyPhysical.value, onlyPhysical.important);
      continue;
    }
    var raw = String(items[position]!.value).trim();
    var lower = raw.toLowerCase();
    if (LOGICAL_WIDE.test(lower)) continue;
    var computed = logicalSizeValue(raw, lower, spec[1], spec[2], element, ctx);
    if (computed !== null) {
      items[position]!.value = computed;
      put(items, physicalName, computed, items[position]!.important);
    }
  }
}

function finalizeLogicalPhysicalMapping(items: StyleItem[], element: Element): void {
  var wmPosition = find(items, 'writing-mode');
  var wm =
    wmPosition === -1 ? 'horizontal-tb' : String(items[wmPosition]!.value).trim().toLowerCase();
  var vertical =
    wm === 'vertical-rl' || wm === 'vertical-lr' || wm === 'sideways-rl' || wm === 'sideways-lr';
  var sides = logicalSideMap(items);
  var blockStart = sides.blockStart;
  var blockEnd = sides.blockEnd;
  var inlineStart = sides.inlineStart;
  var inlineEnd = sides.inlineEnd;
  var pairs: Array<[string, string]> = [];
  var boxPrefixes = ['margin-', 'padding-'];
  for (var boxIndex = 0; boxIndex < boxPrefixes.length; boxIndex++) {
    var prefix = boxPrefixes[boxIndex]!;
    pairs.push([prefix + 'block-start', prefix + blockStart]);
    pairs.push([prefix + 'block-end', prefix + blockEnd]);
    pairs.push([prefix + 'inline-start', prefix + inlineStart]);
    pairs.push([prefix + 'inline-end', prefix + inlineEnd]);
  }
  pairs.push(['inset-block-start', blockStart]);
  pairs.push(['inset-block-end', blockEnd]);
  pairs.push(['inset-inline-start', inlineStart]);
  pairs.push(['inset-inline-end', inlineEnd]);
  var borderSuffixes = ['width', 'style', 'color'];
  for (var sideIndex = 0; sideIndex < borderSuffixes.length; sideIndex++) {
    var suffix = borderSuffixes[sideIndex]!;
    pairs.push(['border-block-start-' + suffix, 'border-' + blockStart + '-' + suffix]);
    pairs.push(['border-block-end-' + suffix, 'border-' + blockEnd + '-' + suffix]);
    pairs.push(['border-inline-start-' + suffix, 'border-' + inlineStart + '-' + suffix]);
    pairs.push(['border-inline-end-' + suffix, 'border-' + inlineEnd + '-' + suffix]);
  }
  if (!vertical) {
    pairs.push([
      'border-start-start-radius',
      'border-' + blockStart + '-' + inlineStart + '-radius',
    ]);
    pairs.push(['border-start-end-radius', 'border-' + blockStart + '-' + inlineEnd + '-radius']);
    pairs.push(['border-end-start-radius', 'border-' + blockEnd + '-' + inlineStart + '-radius']);
    pairs.push(['border-end-end-radius', 'border-' + blockEnd + '-' + inlineEnd + '-radius']);
  } else {
    pairs.push([
      'border-start-start-radius',
      'border-' + inlineStart + '-' + blockStart + '-radius',
    ]);
    pairs.push(['border-start-end-radius', 'border-' + inlineEnd + '-' + blockStart + '-radius']);
    pairs.push(['border-end-start-radius', 'border-' + inlineStart + '-' + blockEnd + '-radius']);
    pairs.push(['border-end-end-radius', 'border-' + inlineEnd + '-' + blockEnd + '-radius']);
  }
  for (var pairIndex = 0; pairIndex < pairs.length; pairIndex++) {
    var logicalName = pairs[pairIndex]![0]!;
    var physicalName = pairs[pairIndex]![1]!;
    var logicalPosition = find(items, logicalName);
    var physicalPosition = find(items, physicalName);
    if (logicalPosition === -1 && physicalPosition === -1) continue;
    if (logicalPosition !== -1 && physicalPosition !== -1) {
      var logicalItem = items[logicalPosition]!;
      var physicalItem = items[physicalPosition]!;
      var winner = physicalItem;
      if (logicalItem.important && !physicalItem.important) {
        winner = logicalItem;
      } else if (
        logicalItem.important === physicalItem.important &&
        logicalPosition > physicalPosition
      ) {
        winner = logicalItem;
      }
      var winnerValue = String(winner.value).trim();
      if (LOGICAL_WIDE.test(winnerValue.toLowerCase())) continue;
      logicalItem.value = winner.value;
      physicalItem.value = winner.value;
      continue;
    }
    var sourceName = logicalPosition !== -1 ? logicalName : physicalName;
    var targetName = logicalPosition !== -1 ? physicalName : logicalName;
    var sourcePosition = logicalPosition !== -1 ? logicalPosition : physicalPosition;
    var sourceItem = items[sourcePosition]!;
    var sourceValue = String(sourceItem.value).trim();
    if (LOGICAL_WIDE.test(sourceValue.toLowerCase())) continue;
    put(items, targetName, sourceItem.value, sourceItem.important);
  }
  void element;
}

export function finalizeLogicalValues(items: StyleItem[], ctx: StyleCtx, element: Element): void {
  finalizeLogicalBorderWidths(items, ctx, element);
  finalizeLogicalBorderColors(items, element);
  finalizeLogicalSizes(items, element, ctx);
  finalizeLogicalPhysicalMapping(items, element);
}
