// CSS Gap Decorations: gap rule longhands, gap rule shorthands and the
// `rule-inset` family of shorthands.

import { splitValueTokens } from './env';
import { normalizeLength } from './normalize-length';
import { canonicalMathValue, mathValueKind } from './math-canonical';
import { MATH_FUNCTION, balanced, checkColorToken } from './declaration-grammars';
import { namedColorToRgb, normalizeColor, parseRelativeRgbColor } from './normalize-color';
import { computedColorOf } from './computed-values-color';
import { computeColorMix } from './gradient-values';
import { evaluateMathNumberText } from './zoom-value';
import type { StyleCtx } from './state';
import type { StyleItem } from './computed-values-types';

var WIDE = /^(?:inherit|initial|unset|revert|revert-layer)$/;

var GAP_STYLES: Record<string, boolean> = {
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

var WIDTH_LONGHANDS: Record<string, boolean> = {
  'column-rule-width': true,
  'row-rule-width': true,
};

var STYLE_LONGHANDS: Record<string, boolean> = {
  'column-rule-style': true,
  'row-rule-style': true,
};

var COLOR_LONGHANDS: Record<string, boolean> = {
  'column-rule-color': true,
  'row-rule-color': true,
};

var INSET_LONGHANDS = [
  'column-rule-inset-cap-start',
  'column-rule-inset-cap-end',
  'column-rule-inset-junction-start',
  'column-rule-inset-junction-end',
  'row-rule-inset-cap-start',
  'row-rule-inset-cap-end',
  'row-rule-inset-junction-start',
  'row-rule-inset-junction-end',
];

function isInsetLonghand(name: string): boolean {
  return INSET_LONGHANDS.indexOf(name) !== -1;
}

interface GapListEntry {
  repeat: string | null;
  items: string[];
}

interface GapRule {
  width: string;
  style: string;
  color: string;
}

interface GapRuleEntry {
  repeat: string | null;
  rules: GapRule[];
}

function splitTopLevel(text: string, delimiter: string): string[] | null {
  var parts: string[] = [];
  var current = '';
  var depth = 0;
  var quote = '';
  for (var index = 0; index < text.length; index++) {
    var ch = text.charAt(index);
    if (quote !== '') {
      if (ch === '\\') {
        current += ch;
        index++;
        if (index < text.length) current += text.charAt(index);
        continue;
      }
      if (ch === quote) quote = '';
      current += ch;
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      current += ch;
      continue;
    }
    if (ch === '(') depth++;
    else if (ch === ')') {
      depth--;
      if (depth < 0) return null;
    }
    if (ch === delimiter && depth === 0) {
      parts.push(current.trim());
      current = '';
      continue;
    }
    current += ch;
  }
  if (depth !== 0 || quote !== '') return null;
  parts.push(current.trim());
  return parts;
}

function isWide(text: string): boolean {
  return WIDE.test(text.toLowerCase());
}

function prepareRepeatCount(token: string): string | null {
  var trimmed = token.trim();
  var lower = trimmed.toLowerCase();
  if (lower === 'auto') return 'auto';
  if (/^\+?\d+$/.test(trimmed)) {
    var whole = Number(trimmed);
    if (!isFinite(whole) || whole < 1) return null;
    return String(whole);
  }
  if (MATH_FUNCTION.test(lower)) {
    if (!balanced(trimmed)) return null;
    if (mathValueKind(trimmed) !== 'number') return null;
    return canonicalMathValue(trimmed) ?? trimmed;
  }
  return null;
}

function prepareWidthPrimitive(token: string): string | null {
  var trimmed = token.trim();
  var lower = trimmed.toLowerCase();
  if (lower === '') return null;
  if (WIDE.test(lower)) return null;
  if (lower === 'thin' || lower === 'medium' || lower === 'thick') return lower;
  if (/var\(|env\(|attr\(/i.test(lower)) return trimmed;
  return normalizeLength(
    {
      kind: 'length',
      initial: 'medium',
      allowPercent: false,
      allowUnitlessZero: true,
      nonneg: true,
    },
    trimmed,
    'specified',
  );
}

function prepareStylePrimitive(token: string): string | null {
  var lower = token.trim().toLowerCase();
  if (WIDE.test(lower)) return null;
  return GAP_STYLES[lower] === true ? lower : null;
}

function prepareColorPrimitive(token: string): string | null {
  var trimmed = token.trim();
  var lower = trimmed.toLowerCase();
  if (lower === '' || WIDE.test(lower)) return null;
  if (/var\(|env\(|attr\(/i.test(lower)) return trimmed;
  return checkColorToken(trimmed);
}

function preparePrimitive(kind: string, token: string): string | null {
  if (kind === 'width') return prepareWidthPrimitive(token);
  if (kind === 'style') return prepareStylePrimitive(token);
  return prepareColorPrimitive(token);
}

function serializeList(entries: GapListEntry[]): string {
  var out: string[] = [];
  for (var index = 0; index < entries.length; index++) {
    var entry = entries[index]!;
    if (entry.repeat === null) {
      out.push(entry.items[0]!);
    } else {
      out.push('repeat(' + entry.repeat + ', ' + entry.items.join(', ') + ')');
    }
  }
  return out.join(', ');
}

function parseGapList(text: string, kind: string): GapListEntry[] | null {
  var parts = splitTopLevel(text, ',');
  if (parts === null || parts.length === 0) return null;
  var entries: GapListEntry[] = [];
  var autoCount = 0;
  for (var index = 0; index < parts.length; index++) {
    var part = parts[index]!;
    if (part === '') return null;
    if (/^repeat\s*\(/i.test(part)) {
      if (part.charAt(part.length - 1) !== ')') return null;
      var open = part.indexOf('(');
      var args = splitTopLevel(part.slice(open + 1, -1), ',');
      if (args === null || args.length < 2) return null;
      var count = prepareRepeatCount(args[0]!);
      if (count === null) return null;
      if (count === 'auto') {
        autoCount++;
        if (autoCount > 1) return null;
      }
      var items: string[] = [];
      for (var argIndex = 1; argIndex < args.length; argIndex++) {
        var item = preparePrimitive(kind, args[argIndex]!);
        if (item === null) return null;
        items.push(item);
      }
      entries.push({ repeat: count, items: items });
    } else {
      var single = preparePrimitive(kind, part);
      if (single === null) return null;
      entries.push({ repeat: null, items: [single] });
    }
  }
  return entries.length === 0 ? null : entries;
}

function parseGapRule(text: string): GapRule | null {
  var tokens = splitValueTokens(text);
  if (tokens.length === 0 || tokens.length > 3) return null;
  var width = 'medium';
  var style = 'none';
  var color = 'currentcolor';
  var seenWidth = false;
  var seenStyle = false;
  var seenColor = false;
  for (var index = 0; index < tokens.length; index++) {
    var token = tokens[index]!;
    var matched = false;
    if (!seenWidth) {
      var preparedWidth = prepareWidthPrimitive(token);
      if (preparedWidth !== null) {
        width = preparedWidth;
        seenWidth = true;
        matched = true;
      }
    }
    if (!matched && !seenStyle) {
      var preparedStyle = prepareStylePrimitive(token);
      if (preparedStyle !== null) {
        style = preparedStyle;
        seenStyle = true;
        matched = true;
      }
    }
    if (!matched && !seenColor) {
      var preparedColor = prepareColorPrimitive(token);
      if (preparedColor !== null) {
        color = preparedColor;
        seenColor = true;
        matched = true;
      }
    }
    if (!matched) return null;
  }
  return { width: width, style: style, color: color };
}

function parseGapRuleList(text: string): GapRuleEntry[] | null {
  var parts = splitTopLevel(text, ',');
  if (parts === null || parts.length === 0) return null;
  var entries: GapRuleEntry[] = [];
  var autoCount = 0;
  for (var index = 0; index < parts.length; index++) {
    var part = parts[index]!;
    if (part === '') return null;
    if (/^repeat\s*\(/i.test(part)) {
      if (part.charAt(part.length - 1) !== ')') return null;
      var open = part.indexOf('(');
      var args = splitTopLevel(part.slice(open + 1, -1), ',');
      if (args === null || args.length < 2) return null;
      var count = prepareRepeatCount(args[0]!);
      if (count === null) return null;
      if (count === 'auto') {
        autoCount++;
        if (autoCount > 1) return null;
      }
      var rules: GapRule[] = [];
      for (var argIndex = 1; argIndex < args.length; argIndex++) {
        var rule = parseGapRule(args[argIndex]!);
        if (rule === null) return null;
        rules.push(rule);
      }
      entries.push({ repeat: count, rules: rules });
    } else {
      var singleRule = parseGapRule(part);
      if (singleRule === null) return null;
      entries.push({ repeat: null, rules: [singleRule] });
    }
  }
  return entries.length === 0 ? null : entries;
}

function prepareInsetComponent(token: string): string | null {
  var trimmed = token.trim();
  var lower = trimmed.toLowerCase();
  if (trimmed === '') return null;
  if (WIDE.test(lower)) return null;
  if (lower === 'overlap-join') return 'overlap-join';
  if (/var\(|env\(|attr\(/i.test(lower)) return trimmed;
  return normalizeLength(
    {
      kind: 'length',
      initial: '0px',
      allowPercent: true,
      allowUnitlessZero: true,
      nonneg: false,
    },
    trimmed,
    'specified',
  );
}

function parseInsetPair(text: string): [string, string] | null {
  var tokens = splitValueTokens(text);
  if (tokens.length === 0 || tokens.length > 2) return null;
  var first = prepareInsetComponent(tokens[0]!);
  if (first === null) return null;
  if (tokens.length === 1) return [first, first];
  var second = prepareInsetComponent(tokens[1]!);
  if (second === null) return null;
  return [first, second];
}

function parseRuleInset(text: string): [string, string, string, string] | null {
  var parts = splitTopLevel(text, '/');
  if (parts === null || parts.length === 0 || parts.length > 2) return null;
  if (parts[0] === '') return null;
  var cap = parseInsetPair(parts[0]!);
  if (cap === null) return null;
  var junction = cap;
  if (parts.length === 2) {
    if (parts[1] === '') return null;
    var parsedJunction = parseInsetPair(parts[1]!);
    if (parsedJunction === null) return null;
    junction = parsedJunction;
  }
  return [cap[0], cap[1], junction[0], junction[1]];
}

function keywordValue(text: string, allowed: string[]): string | null {
  var lower = text.trim().toLowerCase();
  if (WIDE.test(lower)) return lower;
  return allowed.indexOf(lower) === -1 ? null : lower;
}

// Prepares one gap rule longhand declaration. Returns undefined when the name
// is not a gap rule longhand.
export function prepareGapRuleLonghand(name: string, text: string): string | null | undefined {
  if (WIDTH_LONGHANDS[name] === true) {
    if (isWide(text)) return text.toLowerCase();
    var widthList = parseGapList(text, 'width');
    return widthList === null ? null : serializeList(widthList);
  }
  if (STYLE_LONGHANDS[name] === true) {
    if (isWide(text)) return text.toLowerCase();
    var styleList = parseGapList(text, 'style');
    return styleList === null ? null : serializeList(styleList);
  }
  if (COLOR_LONGHANDS[name] === true) {
    if (isWide(text)) return text.toLowerCase();
    var colorList = parseGapList(text, 'color');
    return colorList === null ? null : serializeList(colorList);
  }
  if (name === 'rule-break' || name === 'column-rule-break' || name === 'row-rule-break') {
    return keywordValue(text, ['none', 'normal', 'intersection']);
  }
  if (name === 'rule-overlap') {
    return keywordValue(text, ['row-over-column', 'column-over-row']);
  }
  if (
    name === 'rule-visibility-items' ||
    name === 'column-rule-visibility-items' ||
    name === 'row-rule-visibility-items'
  ) {
    return keywordValue(text, ['all', 'around', 'between', 'normal']);
  }
  if (isInsetLonghand(name)) {
    if (isWide(text)) return text.toLowerCase();
    return prepareInsetComponent(text);
  }
  return undefined;
}

var GAP_SHORTHANDS: Record<string, boolean> = {
  rule: true,
  'row-rule': true,
  'column-rule': true,
  'rule-width': true,
  'rule-style': true,
  'rule-color': true,
  'rule-break': true,
  'rule-visibility-items': true,
  'rule-inset': true,
  'rule-inset-cap': true,
  'rule-inset-junction': true,
  'column-rule-inset': true,
  'row-rule-inset': true,
  'column-rule-inset-cap': true,
  'row-rule-inset-cap': true,
  'column-rule-inset-junction': true,
  'row-rule-inset-junction': true,
  'rule-inset-start': true,
  'rule-inset-end': true,
  'column-rule-inset-start': true,
  'column-rule-inset-end': true,
  'row-rule-inset-start': true,
  'row-rule-inset-end': true,
};

export function isGapDecorationsShorthand(name: string): boolean {
  return GAP_SHORTHANDS[name] === true;
}

export function gapDecorationsLonghands(name: string): string[] | null {
  if (name === 'column-rule') {
    return ['column-rule-width', 'column-rule-style', 'column-rule-color'];
  }
  if (name === 'row-rule') {
    return ['row-rule-width', 'row-rule-style', 'row-rule-color'];
  }
  if (name === 'rule') {
    return [
      'column-rule-width',
      'column-rule-style',
      'column-rule-color',
      'row-rule-width',
      'row-rule-style',
      'row-rule-color',
    ];
  }
  if (name === 'rule-width') return ['column-rule-width', 'row-rule-width'];
  if (name === 'rule-style') return ['column-rule-style', 'row-rule-style'];
  if (name === 'rule-color') return ['column-rule-color', 'row-rule-color'];
  if (name === 'rule-break') return ['column-rule-break', 'row-rule-break'];
  if (name === 'rule-visibility-items') {
    return ['column-rule-visibility-items', 'row-rule-visibility-items'];
  }
  if (name === 'rule-inset-start') {
    return [
      'column-rule-inset-cap-start',
      'column-rule-inset-junction-start',
      'row-rule-inset-cap-start',
      'row-rule-inset-junction-start',
    ];
  }
  if (name === 'rule-inset-end') {
    return [
      'column-rule-inset-cap-end',
      'column-rule-inset-junction-end',
      'row-rule-inset-cap-end',
      'row-rule-inset-junction-end',
    ];
  }
  if (name === 'column-rule-inset-start') {
    return ['column-rule-inset-cap-start', 'column-rule-inset-junction-start'];
  }
  if (name === 'column-rule-inset-end') {
    return ['column-rule-inset-cap-end', 'column-rule-inset-junction-end'];
  }
  if (name === 'row-rule-inset-start') {
    return ['row-rule-inset-cap-start', 'row-rule-inset-junction-start'];
  }
  if (name === 'row-rule-inset-end') {
    return ['row-rule-inset-cap-end', 'row-rule-inset-junction-end'];
  }
  if (name === 'rule-inset-cap') {
    return [
      'column-rule-inset-cap-start',
      'column-rule-inset-cap-end',
      'row-rule-inset-cap-start',
      'row-rule-inset-cap-end',
    ];
  }
  if (name === 'rule-inset-junction') {
    return [
      'column-rule-inset-junction-start',
      'column-rule-inset-junction-end',
      'row-rule-inset-junction-start',
      'row-rule-inset-junction-end',
    ];
  }
  if (name === 'column-rule-inset-cap') {
    return ['column-rule-inset-cap-start', 'column-rule-inset-cap-end'];
  }
  if (name === 'row-rule-inset-cap') {
    return ['row-rule-inset-cap-start', 'row-rule-inset-cap-end'];
  }
  if (name === 'column-rule-inset-junction') {
    return ['column-rule-inset-junction-start', 'column-rule-inset-junction-end'];
  }
  if (name === 'row-rule-inset-junction') {
    return ['row-rule-inset-junction-start', 'row-rule-inset-junction-end'];
  }
  if (name === 'column-rule-inset') {
    return [
      'column-rule-inset-cap-start',
      'column-rule-inset-cap-end',
      'column-rule-inset-junction-start',
      'column-rule-inset-junction-end',
    ];
  }
  if (name === 'row-rule-inset') {
    return [
      'row-rule-inset-cap-start',
      'row-rule-inset-cap-end',
      'row-rule-inset-junction-start',
      'row-rule-inset-junction-end',
    ];
  }
  if (name === 'rule-inset') {
    return [
      'column-rule-inset-cap-start',
      'column-rule-inset-cap-end',
      'column-rule-inset-junction-start',
      'column-rule-inset-junction-end',
      'row-rule-inset-cap-start',
      'row-rule-inset-cap-end',
      'row-rule-inset-junction-start',
      'row-rule-inset-junction-end',
    ];
  }
  return null;
}

function wideExpansion(names: string[], lower: string): Array<[string, string]> {
  return names.map(function (longhand): [string, string] {
    return [longhand, lower];
  });
}

function expandRuleAxes(text: string, axes: string[]): Array<[string, string]> | null {
  var entries = parseGapRuleList(text);
  if (entries === null) return null;
  var widthValue = serializeList(
    entries.map(function (entry): GapListEntry {
      return {
        repeat: entry.repeat,
        items: entry.rules.map(function (rule): string {
          return rule.width;
        }),
      };
    }),
  );
  var styleValue = serializeList(
    entries.map(function (entry): GapListEntry {
      return {
        repeat: entry.repeat,
        items: entry.rules.map(function (rule): string {
          return rule.style;
        }),
      };
    }),
  );
  var colorValue = serializeList(
    entries.map(function (entry): GapListEntry {
      return {
        repeat: entry.repeat,
        items: entry.rules.map(function (rule): string {
          return rule.color;
        }),
      };
    }),
  );
  var out: Array<[string, string]> = [];
  for (var axisIndex = 0; axisIndex < axes.length; axisIndex++) {
    var axis = axes[axisIndex]!;
    out.push([axis + '-rule-width', widthValue]);
    out.push([axis + '-rule-style', styleValue]);
    out.push([axis + '-rule-color', colorValue]);
  }
  return out;
}

function expandRuleInsight(
  name: string,
  values: [string, string, string, string],
): Array<[string, string]> {
  if (name === 'rule-inset') {
    return [
      ['column-rule-inset-cap-start', values[0]],
      ['column-rule-inset-cap-end', values[1]],
      ['column-rule-inset-junction-start', values[2]],
      ['column-rule-inset-junction-end', values[3]],
      ['row-rule-inset-cap-start', values[0]],
      ['row-rule-inset-cap-end', values[1]],
      ['row-rule-inset-junction-start', values[2]],
      ['row-rule-inset-junction-end', values[3]],
    ];
  }
  var prefix = name === 'column-rule-inset' ? 'column' : 'row';
  return [
    [prefix + '-rule-inset-cap-start', values[0]],
    [prefix + '-rule-inset-cap-end', values[1]],
    [prefix + '-rule-inset-junction-start', values[2]],
    [prefix + '-rule-inset-junction-end', values[3]],
  ];
}

export function expandGapDecorationsShorthand(
  name: string,
  text: string,
): Array<[string, string]> | null | undefined {
  if (GAP_SHORTHANDS[name] !== true) return undefined;
  var trimmed = text.trim();
  var lower = trimmed.toLowerCase();
  var names = gapDecorationsLonghands(name)!;
  if (isWide(trimmed)) return wideExpansion(names, lower);
  if (trimmed === '') return null;
  if (/var\(|env\(|attr\(/i.test(trimmed)) return null;
  if (name === 'column-rule' || name === 'row-rule' || name === 'rule') {
    var axes = name === 'rule' ? ['column', 'row'] : [name === 'column-rule' ? 'column' : 'row'];
    return expandRuleAxes(trimmed, axes);
  }
  if (name === 'rule-width' || name === 'rule-style' || name === 'rule-color') {
    var kind = name === 'rule-width' ? 'width' : name === 'rule-style' ? 'style' : 'color';
    var entries = parseGapList(trimmed, kind);
    if (entries === null) return null;
    var listValue = serializeList(entries);
    return [
      ['column-rule-' + kind, listValue],
      ['row-rule-' + kind, listValue],
    ];
  }
  if (name === 'rule-break') {
    var breakValue = keywordValue(trimmed, ['none', 'normal', 'intersection']);
    if (breakValue === null) return null;
    return [
      ['column-rule-break', breakValue],
      ['row-rule-break', breakValue],
    ];
  }
  if (name === 'rule-visibility-items') {
    var visibilityValue = keywordValue(trimmed, ['all', 'around', 'between', 'normal']);
    if (visibilityValue === null) return null;
    return [
      ['column-rule-visibility-items', visibilityValue],
      ['row-rule-visibility-items', visibilityValue],
    ];
  }
  if (
    name === 'rule-inset-start' ||
    name === 'rule-inset-end' ||
    name === 'column-rule-inset-start' ||
    name === 'column-rule-inset-end' ||
    name === 'row-rule-inset-start' ||
    name === 'row-rule-inset-end'
  ) {
    var singleTokens = splitValueTokens(trimmed);
    if (singleTokens.length !== 1) return null;
    var single = prepareInsetComponent(singleTokens[0]!);
    if (single === null) return null;
    var singleValue: string = single;
    return names.map(function (longhand): [string, string] {
      return [longhand, singleValue];
    });
  }
  if (name === 'rule-inset-cap' || name === 'rule-inset-junction') {
    var pair = parseInsetPair(trimmed);
    if (pair === null) return null;
    return [
      [names[0]!, pair[0]],
      [names[1]!, pair[1]],
      [names[2]!, pair[0]],
      [names[3]!, pair[1]],
    ];
  }
  if (
    name === 'column-rule-inset-cap' ||
    name === 'row-rule-inset-cap' ||
    name === 'column-rule-inset-junction' ||
    name === 'row-rule-inset-junction'
  ) {
    var capPair = parseInsetPair(trimmed);
    if (capPair === null) return null;
    return [
      [names[0]!, capPair[0]],
      [names[1]!, capPair[1]],
    ];
  }
  if (name === 'column-rule-inset' || name === 'row-rule-inset' || name === 'rule-inset') {
    var quad = parseRuleInset(trimmed);
    if (quad === null) return null;
    return expandRuleInsight(name, quad);
  }
  return null;
}

function equalAll(values: string[]): string {
  for (var index = 0; index < values.length; index++) {
    if (values[index] === '') return '';
  }
  for (var compare = 1; compare < values.length; compare++) {
    if (values[compare] !== values[0]) return '';
  }
  return values[0]!;
}

function pairValue(first: string, second: string): string {
  if (first === '' || second === '') return '';
  if (first === second) return first;
  if (isWide(first) || isWide(second)) return '';
  return first + ' ' + second;
}

function quadValue(
  capStart: string,
  capEnd: string,
  junctionStart: string,
  junctionEnd: string,
): string {
  var all = equalAll([capStart, capEnd, junctionStart, junctionEnd]);
  if (all !== '') return all;
  if (capStart === '' || capEnd === '' || junctionStart === '' || junctionEnd === '') return '';
  if (isWide(capStart) || isWide(capEnd) || isWide(junctionStart) || isWide(junctionEnd)) {
    return '';
  }
  return capStart + ' ' + capEnd + ' / ' + junctionStart + ' ' + junctionEnd;
}

function formatGapRule(width: string, style: string, color: string, computed: boolean): string {
  var widthLower = width.toLowerCase();
  var styleLower = style.toLowerCase();
  var colorLower = color.toLowerCase();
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

function gapRuleListValue(width: string, style: string, color: string, computed: boolean): string {
  if (width === '' || style === '' || color === '') return '';
  var widthLower = width.toLowerCase();
  var styleLower = style.toLowerCase();
  var colorLower = color.toLowerCase();
  if (isWide(widthLower) || isWide(styleLower) || isWide(colorLower)) {
    return widthLower === styleLower && styleLower === colorLower ? width : '';
  }
  var widthEntries = parseGapList(width, 'width');
  var styleEntries = parseGapList(style, 'style');
  var colorEntries = parseGapList(color, 'color');
  if (widthEntries === null || styleEntries === null || colorEntries === null) return '';
  if (widthEntries.length !== styleEntries.length || styleEntries.length !== colorEntries.length) {
    return '';
  }
  var out: string[] = [];
  for (var index = 0; index < widthEntries.length; index++) {
    var widthEntry = widthEntries[index]!;
    var styleEntry = styleEntries[index]!;
    var colorEntry = colorEntries[index]!;
    if (widthEntry.repeat !== styleEntry.repeat || styleEntry.repeat !== colorEntry.repeat) {
      return '';
    }
    if (
      widthEntry.items.length !== styleEntry.items.length ||
      styleEntry.items.length !== colorEntry.items.length
    ) {
      return '';
    }
    if (widthEntry.repeat === null) {
      out.push(
        formatGapRule(widthEntry.items[0]!, styleEntry.items[0]!, colorEntry.items[0]!, computed),
      );
      continue;
    }
    var rules: string[] = [];
    for (var itemIndex = 0; itemIndex < widthEntry.items.length; itemIndex++) {
      rules.push(
        formatGapRule(
          widthEntry.items[itemIndex]!,
          styleEntry.items[itemIndex]!,
          colorEntry.items[itemIndex]!,
          computed,
        ),
      );
    }
    out.push('repeat(' + widthEntry.repeat + ', ' + rules.join(', ') + ')');
  }
  return out.join(', ');
}

// Serializes one gap rule shorthand from its longhands. Returns null when the
// name is not a gap rule shorthand.
export function gapDecorationsShorthandValue(
  name: string,
  get: (longhand: string) => string,
  computed: boolean,
): string | null {
  if (GAP_SHORTHANDS[name] !== true) return null;
  if (name === 'column-rule' || name === 'row-rule' || name === 'rule') {
    var prefixes =
      name === 'rule' ? ['column', 'row'] : [name === 'column-rule' ? 'column' : 'row'];
    var first = prefixes[0]!;
    var width = get(first + '-rule-width');
    var style = get(first + '-rule-style');
    var color = get(first + '-rule-color');
    if (prefixes.length === 2) {
      if (
        get('row-rule-width') !== width ||
        get('row-rule-style') !== style ||
        get('row-rule-color') !== color
      ) {
        return '';
      }
    }
    return gapRuleListValue(width, style, color, computed);
  }
  if (name === 'rule-width' || name === 'rule-style' || name === 'rule-color') {
    var kind = name === 'rule-width' ? 'width' : name === 'rule-style' ? 'style' : 'color';
    var column = get('column-rule-' + kind);
    var row = get('row-rule-' + kind);
    if (column === '' || row === '') return '';
    if (column !== row) return '';
    return column;
  }
  if (name === 'rule-break') {
    var columnBreak = get('column-rule-break');
    var rowBreak = get('row-rule-break');
    if (columnBreak === '' || rowBreak === '') return '';
    return columnBreak === rowBreak ? columnBreak : '';
  }
  if (name === 'rule-visibility-items') {
    var columnVisibility = get('column-rule-visibility-items');
    var rowVisibility = get('row-rule-visibility-items');
    if (columnVisibility === '' || rowVisibility === '') return '';
    return columnVisibility === rowVisibility ? columnVisibility : '';
  }
  if (
    name === 'rule-inset-start' ||
    name === 'rule-inset-end' ||
    name === 'column-rule-inset-start' ||
    name === 'column-rule-inset-end' ||
    name === 'row-rule-inset-start' ||
    name === 'row-rule-inset-end'
  ) {
    var insetNames = gapDecorationsLonghands(name)!;
    return equalAll(
      insetNames.map(function (longhand): string {
        return get(longhand);
      }),
    );
  }
  if (name === 'column-rule-inset-cap' || name === 'column-rule-inset-junction') {
    var columnKind = name === 'column-rule-inset-cap' ? 'cap' : 'junction';
    return pairValue(
      get('column-rule-inset-' + columnKind + '-start'),
      get('column-rule-inset-' + columnKind + '-end'),
    );
  }
  if (name === 'row-rule-inset-cap' || name === 'row-rule-inset-junction') {
    var rowKind = name === 'row-rule-inset-cap' ? 'cap' : 'junction';
    return pairValue(
      get('row-rule-inset-' + rowKind + '-start'),
      get('row-rule-inset-' + rowKind + '-end'),
    );
  }
  if (name === 'rule-inset-cap' || name === 'rule-inset-junction') {
    var sharedKind = name === 'rule-inset-cap' ? 'cap' : 'junction';
    var columnStart = get('column-rule-inset-' + sharedKind + '-start');
    var columnEnd = get('column-rule-inset-' + sharedKind + '-end');
    var rowStart = get('row-rule-inset-' + sharedKind + '-start');
    var rowEnd = get('row-rule-inset-' + sharedKind + '-end');
    if (columnStart !== rowStart || columnEnd !== rowEnd) return '';
    return pairValue(columnStart, columnEnd);
  }
  if (name === 'column-rule-inset' || name === 'row-rule-inset' || name === 'rule-inset') {
    var prefixes =
      name === 'rule-inset' ? ['column', 'row'] : [name === 'column-rule-inset' ? 'column' : 'row'];
    var insetPrefix = prefixes[0]!;
    var cols = [
      get(insetPrefix + '-rule-inset-cap-start'),
      get(insetPrefix + '-rule-inset-cap-end'),
      get(insetPrefix + '-rule-inset-junction-start'),
      get(insetPrefix + '-rule-inset-junction-end'),
    ];
    if (prefixes.length === 2) {
      if (
        get('row-rule-inset-cap-start') !== cols[0] ||
        get('row-rule-inset-cap-end') !== cols[1] ||
        get('row-rule-inset-junction-start') !== cols[2] ||
        get('row-rule-inset-junction-end') !== cols[3]
      ) {
        return '';
      }
    }
    return quadValue(cols[0]!, cols[1]!, cols[2]!, cols[3]!);
  }
  return null;
}

function computedGapColor(token: string, element: Element | null): string | null {
  var trimmed = token.trim();
  var lower = trimmed.toLowerCase();
  if (lower === 'currentcolor') return computedColorOf(element, 0);
  if (/^color-mix\s*\(/i.test(trimmed)) return computeColorMix(trimmed);
  if (/^(?:rgb|rgba)\s*\(\s*from\b/i.test(trimmed)) {
    var relative = parseRelativeRgbColor(trimmed);
    if (relative !== null) return relative;
  }
  var normalized = normalizeColor(trimmed, true, element);
  if (normalized === null) return null;
  if (normalized === 'transparent') return 'rgba(0, 0, 0, 0)';
  if (normalized === 'currentcolor') return computedColorOf(element, 0);
  var named = namedColorToRgb(normalized);
  return named === null ? normalized : named;
}

function computeWidthPrimitive(token: string, ctx: StyleCtx): string {
  var lower = token.toLowerCase();
  if (
    lower === 'thin' ||
    lower === 'medium' ||
    lower === 'thick' ||
    isWide(lower) ||
    /var\(|env\(|attr\(/i.test(lower)
  ) {
    return token;
  }
  var computed = normalizeLength(
    {
      kind: 'length',
      initial: 'medium',
      allowPercent: false,
      allowUnitlessZero: true,
      nonneg: true,
    },
    token,
    'computed',
    ctx,
  );
  return computed === null ? token : computed;
}

function computeGapList(
  text: string,
  kind: string,
  ctx: StyleCtx,
  element: Element | null,
): string {
  var entries = parseGapList(text, kind);
  if (entries === null) return text;
  for (var entryIndex = 0; entryIndex < entries.length; entryIndex++) {
    var entry = entries[entryIndex]!;
    if (entry.repeat !== null && entry.repeat !== 'auto' && entry.repeat.indexOf('(') !== -1) {
      var resolved = evaluateMathNumberText(entry.repeat, ctx, element, true);
      if (resolved !== null && isFinite(resolved) && resolved >= 1) {
        entry.repeat = String(Math.trunc(resolved));
      }
    }
    for (var itemIndex = 0; itemIndex < entry.items.length; itemIndex++) {
      var item = entry.items[itemIndex]!;
      if (kind === 'width') {
        entry.items[itemIndex] = computeWidthPrimitive(item, ctx);
      } else if (kind === 'color') {
        var computedColor = computedGapColor(item, element);
        if (computedColor !== null) entry.items[itemIndex] = computedColor;
      }
    }
  }
  return serializeList(entries);
}

export function finalizeGapRuleValues(
  items: StyleItem[],
  ctx: StyleCtx,
  element: Element | null,
): void {
  for (var index = 0; index < items.length; index++) {
    var item = items[index]!;
    var name = item.name;
    var raw = String(item.value).trim();
    if (WIDTH_LONGHANDS[name] === true) {
      if (isWide(raw)) continue;
      item.value = computeGapList(raw, 'width', ctx, element);
      continue;
    }
    if (STYLE_LONGHANDS[name] === true) {
      if (isWide(raw)) continue;
      item.value = computeGapList(raw, 'style', ctx, element);
      continue;
    }
    if (COLOR_LONGHANDS[name] === true) {
      if (isWide(raw)) continue;
      item.value = computeGapList(raw, 'color', ctx, element);
      continue;
    }
    if (isInsetLonghand(name)) {
      var lower = raw.toLowerCase();
      if (isWide(lower) || lower === 'overlap-join' || /var\(|env\(|attr\(/i.test(lower)) {
        continue;
      }
      var computedInset = normalizeLength(
        {
          kind: 'length',
          initial: '0px',
          allowPercent: true,
          allowUnitlessZero: true,
          nonneg: false,
        },
        raw,
        'computed',
        ctx,
      );
      if (computedInset !== null) item.value = computedInset;
    }
  }
}
