// Parsing, canonical serialization and three-valued evaluation of container
// queries used by `@container` and CSSContainerRule.

import { prepareQueryContainerName } from './container-values';

export type ContainerTruth = boolean | 'unknown';

export interface ContainerCondition {
  name: string;
  query: string;
}

export interface ParsedContainerPrelude {
  name: string;
  query: string;
  condition: string;
  conditions: ContainerCondition[];
}

interface QueryNode {
  kind: string;
  text: string;
  children?: QueryNode[];
  inner?: string;
  styleUnknown?: boolean;
}

function skipSpace(text: string, index: number): number {
  while (index < text.length && /[ \t\n\r\f]/.test(text.charAt(index))) index++;
  return index;
}

function matchingClose(text: string, open: number): number {
  var depth = 0;
  var quote = '';
  for (var index = open; index < text.length; index++) {
    var ch = text.charAt(index);
    if (quote !== '') {
      if (ch === '\\') index++;
      else if (ch === quote) quote = '';
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      continue;
    }
    if (ch === '\\') {
      index++;
      continue;
    }
    if (ch === '(') depth++;
    else if (ch === ')') {
      depth--;
      if (depth === 0) return index;
    }
  }
  return -1;
}

function collapseSpaces(text: string): string {
  var out = '';
  var quote = '';
  var space = false;
  for (var index = 0; index < text.length; index++) {
    var ch = text.charAt(index);
    if (quote !== '') {
      out += ch;
      if (ch === '\\' && index + 1 < text.length) {
        out += text.charAt(++index);
        continue;
      }
      if (ch === quote) quote = '';
      continue;
    }
    if (ch === '"' || ch === "'") {
      if (space && out !== '') out += ' ';
      space = false;
      quote = ch;
      out += ch;
      continue;
    }
    if (/[ \t\n\r\f]/.test(ch)) {
      space = true;
      continue;
    }
    if (space && out !== '') out += ' ';
    space = false;
    out += ch;
  }
  return out.trim();
}

function splitTopLevelCommas(text: string): string[] | null {
  var parts: string[] = [];
  var start = 0;
  var depth = 0;
  var quote = '';
  for (var index = 0; index < text.length; index++) {
    var ch = text.charAt(index);
    if (quote !== '') {
      if (ch === '\\') index++;
      else if (ch === quote) quote = '';
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      continue;
    }
    if (ch === '\\') {
      index++;
      continue;
    }
    if (ch === '(') depth++;
    else if (ch === ')') {
      depth--;
      if (depth < 0) return null;
    } else if (ch === ',' && depth === 0) {
      parts.push(text.slice(start, index));
      start = index + 1;
    }
  }
  if (quote !== '' || depth !== 0) return null;
  parts.push(text.slice(start));
  return parts;
}

function topLevelColon(text: string): number {
  var depth = 0;
  var quote = '';
  for (var index = 0; index < text.length; index++) {
    var ch = text.charAt(index);
    if (quote !== '') {
      if (ch === '\\') index++;
      else if (ch === quote) quote = '';
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      continue;
    }
    if (ch === '\\') {
      index++;
      continue;
    }
    if (ch === '(') depth++;
    else if (ch === ')') depth--;
    else if (ch === ':' && depth === 0) return index;
  }
  return -1;
}

function normalizeOperand(text: string): string {
  var collapsed = collapseSpaces(text);
  if (/^[A-Za-z-]+$/.test(collapsed)) {
    var lower = collapsed.toLowerCase();
    if (
      lower === 'width' ||
      lower === 'height' ||
      lower === 'inline-size' ||
      lower === 'block-size' ||
      lower === 'aspect-ratio' ||
      lower === 'orientation'
    ) {
      return lower;
    }
  }
  return collapsed;
}

interface ComparisonSplit {
  operands: string[];
  operators: string[];
  operatorsValid: boolean;
}

function splitComparisons(text: string): ComparisonSplit | null {
  var operands: string[] = [];
  var operators: string[] = [];
  var start = 0;
  var depth = 0;
  var quote = '';
  var operatorsValid = true;
  for (var index = 0; index < text.length; index++) {
    var ch = text.charAt(index);
    if (quote !== '') {
      if (ch === '\\') index++;
      else if (ch === quote) quote = '';
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      continue;
    }
    if (ch === '\\') {
      index++;
      continue;
    }
    if (ch === '(') depth++;
    else if (ch === ')') depth--;
    if (depth !== 0) continue;
    if (ch === '<' || ch === '>' || ch === '=') {
      var op = ch;
      if ((ch === '<' || ch === '>') && text.charAt(index + 1) === '=') {
        op += '=';
        index++;
      } else if (ch === '=' && text.charAt(index + 1) === '=') {
        op = '==';
        index++;
        operatorsValid = false;
      }
      operands.push(text.slice(start, index + 1 - op.length));
      operators.push(op);
      start = index + 1;
    }
  }
  if (operators.length === 0) return null;
  operands.push(text.slice(start));
  for (var oi = 0; oi < operands.length; oi++) {
    if (operands[oi]!.trim() === '') {
      operatorsValid = false;
    }
  }
  return { operands: operands, operators: operators, operatorsValid: operatorsValid };
}

function canonicalizeFeature(inner: string): { text: string; feature: string } | null {
  var trimmed = inner.trim();
  if (trimmed === '') return null;
  var colon = topLevelColon(trimmed);
  if (colon !== -1) {
    var left = collapseSpaces(trimmed.slice(0, colon)).toLowerCase();
    var right = collapseSpaces(trimmed.slice(colon + 1));
    if (left === '') return null;
    var colonText = left + ': ' + (right === '' ? '' : right);
    if (right === '') colonText = left + ': ';
    return { text: colonText, feature: colonText };
  }
  var split = splitComparisons(trimmed);
  if (split !== null) {
    var out: string[] = [];
    for (var index = 0; index < split.operands.length; index++) {
      var operand = normalizeOperand(split.operands[index]!);
      out.push(operand);
      if (index < split.operators.length) out.push(split.operators[index]!);
    }
    var rangeText = out.join(' ');
    return { text: rangeText, feature: rangeText };
  }
  var collapsed = collapseSpaces(trimmed);
  var lower = collapsed.toLowerCase();
  var bare = lower;
  return { text: bare, feature: bare };
}

function serializeStyleFeature(raw: string): { text: string; unknown: boolean } {
  var trimmed = raw.trim();
  if (trimmed === '') return { text: raw, unknown: true };
  var colon = topLevelColon(trimmed);
  if (colon !== -1) {
    var colonRaw = topLevelColon(raw);
    var left = collapseSpaces(raw.slice(0, colonRaw));
    var rightRaw = raw.slice(colonRaw + 1);
    var right = rightRaw.trim();
    if (left === '') return { text: raw, unknown: true };
    var semicolon = right.indexOf(';') !== -1 || left.indexOf(';') !== -1;
    if (left.slice(0, 2) === '--') {
      return { text: left + ': ' + right, unknown: semicolon };
    }
    if (/^[A-Za-z_-][A-Za-z0-9_-]*$/.test(left)) {
      return { text: raw, unknown: semicolon };
    }
    return { text: raw, unknown: true };
  }
  var split = splitComparisons(trimmed);
  if (split !== null) {
    var unknown = !split.operatorsValid;
    if (trimmed.indexOf('!') !== -1) unknown = true;
    var direction = 0;
    var equals = 0;
    for (var oi = 0; oi < split.operators.length; oi++) {
      var op = split.operators[oi]!;
      if (op === '=' || op === '==') {
        equals++;
        if (op === '==') unknown = true;
      } else if (op.charAt(0) === '<') {
        if (direction < 0) unknown = true;
        direction = 1;
      } else if (op.charAt(0) === '>') {
        if (direction > 0) unknown = true;
        direction = -1;
      }
    }
    if (equals > 0 && split.operators.length > 1) unknown = true;
    if (split.operands.length !== split.operators.length + 1) unknown = true;
    var out: string[] = [];
    for (var index = 0; index < split.operands.length; index++) {
      var operand = split.operands[index]!.trim();
      if (operand === '') unknown = true;
      out.push(operand);
      if (index < split.operators.length) out.push(split.operators[index]!);
    }
    var text = out.join(' ');
    var first = out.length > 0 ? out[0]!.trim() : '';
    if (first === '' || text.indexOf(' ! ') !== -1 || text.indexOf('!') !== -1) unknown = true;
    if (split.operands[0] && split.operands[0]!.trim() === '') unknown = true;
    if (
      split.operands[split.operands.length - 1] &&
      split.operands[split.operands.length - 1]!.trim() === ''
    ) {
      unknown = true;
    }
    return { text: text, unknown: unknown };
  }
  if (/^--(?:[A-Za-z0-9_-]|\\[^\n\r\f])+$/.test(trimmed)) {
    if (trimmed.indexOf('style(') !== -1) return { text: trimmed, unknown: true };
    return { text: trimmed, unknown: false };
  }
  if (trimmed.toLowerCase().indexOf('style(') !== -1) {
    return { text: trimmed, unknown: true };
  }
  if (collapseSpaces(trimmed).indexOf(' ') !== -1) {
    return { text: trimmed, unknown: true };
  }
  return { text: trimmed, unknown: false };
}

function parseStyleCondition(raw: string): { text: string; valid: boolean; unknown: boolean } {
  var trimmed = raw.trim();
  if (trimmed === '') return { text: '', valid: false, unknown: true };
  var leadingTrim = raw.length - raw.trimStart().length;
  var notMatch = /^not(?![A-Za-z0-9_-])/i.exec(trimmed);
  if (notMatch !== null) {
    var restRaw = raw.slice(leadingTrim + notMatch[0].length);
    if (restRaw.trim() === '') return { text: trimmed, valid: false, unknown: true };
    var rest = parseStyleCondition(restRaw);
    return {
      text: 'not ' + rest.text,
      valid: rest.valid,
      unknown: rest.unknown,
    };
  }
  // A declaration-like feature has a top-level colon.
  if (topLevelColon(raw) !== -1) {
    var featureDecl = serializeStyleFeature(raw);
    return { text: featureDecl.text, valid: true, unknown: featureDecl.unknown };
  }
  // Top-level logical operators between parenthesized operands.
  var depth = 0;
  var quote = '';
  var ops: string[] = [];
  var pieces: string[] = [];
  var start = 0;
  var index = 0;
  while (index < raw.length) {
    var ch = raw.charAt(index);
    if (quote !== '') {
      if (ch === '\\') index++;
      else if (ch === quote) quote = '';
      index++;
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      index++;
      continue;
    }
    if (ch === '\\') {
      index += 2;
      continue;
    }
    if (ch === '(') depth++;
    else if (ch === ')') depth--;
    if (depth === 0 && /[A-Za-z]/.test(ch)) {
      var wordEnd = index;
      while (wordEnd < raw.length && /[A-Za-z-]/.test(raw.charAt(wordEnd))) wordEnd++;
      var word = raw.slice(index, wordEnd).toLowerCase();
      if (word === 'and' || word === 'or') {
        var before = index > 0 ? raw.charAt(index - 1) : '';
        var after = wordEnd < raw.length ? raw.charAt(wordEnd) : '';
        if (
          (index === 0 || /[ \t\n\r\f)]/.test(before)) &&
          (wordEnd === raw.length || /[ \t\n\r\f(]/.test(after))
        ) {
          pieces.push(raw.slice(start, index));
          ops.push(word);
          start = wordEnd;
          index = wordEnd;
          continue;
        }
      }
      index = wordEnd;
      continue;
    }
    index++;
  }
  if (ops.length > 0) {
    pieces.push(raw.slice(start));
    var out: string[] = [];
    var unknown = false;
    var valid = true;
    for (var pi = 0; pi < pieces.length; pi++) {
      var serialized = parseStyleCondition(pieces[pi]!);
      if (!serialized.valid) valid = false;
      if (serialized.unknown) unknown = true;
      out.push(serialized.text.trim());
      if (pi < ops.length) out.push(ops[pi]!);
    }
    return { text: out.join(' '), valid: valid, unknown: unknown };
  }
  var innerTrimmed = trimmed;
  if (innerTrimmed.charAt(0) === '(') {
    var lead = raw.length - raw.trimStart().length;
    var open = lead;
    var close = matchingClose(raw, open);
    if (close === -1) return { text: trimmed, valid: false, unknown: true };
    if (raw.slice(close + 1).trim() !== '') {
      return { text: trimmed, valid: false, unknown: true };
    }
    var child = parseStyleCondition(raw.slice(open + 1, close));
    return {
      text: '(' + child.text + ')',
      valid: child.valid,
      unknown: child.unknown,
    };
  }
  if (/^style\(/i.test(trimmed)) {
    return { text: trimmed.replace(/^style/i, 'style'), valid: false, unknown: true };
  }
  var feature = serializeStyleFeature(raw);
  return { text: feature.text, valid: true, unknown: feature.unknown };
}

function serializeStyleInner(inner: string): { text: string; unknown: boolean } {
  var parsed = parseStyleCondition(inner);
  if (!parsed.valid) {
    var trimmed = inner.trim();
    var lower = trimmed.replace(/^style\s*\(/i, 'style(');
    return { text: lower, unknown: true };
  }
  return { text: parsed.text, unknown: parsed.unknown };
}

function isLogicalStart(inner: string): boolean {
  var trimmed = inner.trim();
  if (trimmed === '') return false;
  if (trimmed.charAt(0) === '(') return true;
  if (/^not(?![A-Za-z0-9_-])\s/i.test(trimmed)) return true;
  if (/^style\(/i.test(trimmed)) return true;
  return false;
}

function parseOperandAt(text: string, start: number): { node: QueryNode; next: number } | null {
  var index = skipSpace(text, start);
  if (index >= text.length) return null;
  if (text.charAt(index) === '(') {
    var close = matchingClose(text, index);
    if (close === -1) return null;
    var inner = text.slice(index + 1, close);
    if (isLogicalStart(inner)) {
      var nested = parseQueryConditionText(inner);
      if (nested === null) return null;
      return {
        node: { kind: 'group', text: '(' + nested.text + ')', children: [nested.node] },
        next: close + 1,
      };
    }
    var feature = canonicalizeFeature(inner);
    if (feature === null) return null;
    return {
      node: { kind: 'feature', text: '(' + feature.text + ')', inner: feature.feature },
      next: close + 1,
    };
  }
  var styleMatch = /^style\(/i.exec(text.slice(index));
  if (styleMatch !== null) {
    var open = index + styleMatch[0].length - 1;
    var styleClose = matchingClose(text, open);
    if (styleClose === -1) return null;
    var styleInner = text.slice(open + 1, styleClose);
    var serializedStyle = serializeStyleInner(styleInner);
    return {
      node: {
        kind: 'style',
        text: 'style(' + serializedStyle.text + ')',
        inner: serializedStyle.text,
        styleUnknown: serializedStyle.unknown,
      },
      next: styleClose + 1,
    };
  }
  var functionMatch = /^([A-Za-z_-][A-Za-z0-9_-]*)\(/.exec(text.slice(index));
  if (functionMatch !== null) {
    var functionOpen = index + functionMatch[0].length - 1;
    var functionClose = matchingClose(text, functionOpen);
    if (functionClose === -1) return null;
    var functionInner = collapseSpaces(text.slice(functionOpen + 1, functionClose));
    var functionText = functionMatch[1]!.toLowerCase() + '(' + functionInner + ')';
    return {
      node: { kind: 'unknown-function', text: functionText, inner: functionText },
      next: functionClose + 1,
    };
  }
  return null;
}

function parseQueryConditionText(text: string): { node: QueryNode; text: string } | null {
  var start = skipSpace(text, 0);
  if (start >= text.length) return null;
  var notMatch = /^not(?![A-Za-z0-9_-])/i.exec(text.slice(start));
  if (notMatch !== null) {
    var operand = parseOperandAt(text, start + notMatch[0].length);
    if (operand === null) return null;
    if (text.slice(operand.next).trim() !== '') return null;
    return {
      node: { kind: 'not', text: 'not ' + operand.node.text, children: [operand.node] },
      text: 'not ' + operand.node.text,
    };
  }
  var first = parseOperandAt(text, start);
  if (first === null) return null;
  var nodes: QueryNode[] = [first.node];
  var ops: string[] = [];
  var cursor = first.next;
  while (cursor < text.length) {
    var nextStart = skipSpace(text, cursor);
    if (nextStart >= text.length) {
      cursor = nextStart;
      break;
    }
    var opMatch = /^(and|or)(?![A-Za-z0-9_-])/i.exec(text.slice(nextStart));
    if (opMatch === null) return null;
    var op = opMatch[1]!.toLowerCase();
    var following = parseOperandAt(text, nextStart + opMatch[0].length);
    if (following === null) return null;
    ops.push(op);
    nodes.push(following.node);
    cursor = following.next;
  }
  if (cursor < text.length && text.slice(cursor).trim() !== '') return null;
  var outNode: QueryNode = nodes[0]!;
  var outText = outNode.text;
  for (var opIndex = 0; opIndex < ops.length; opIndex++) {
    outNode = {
      kind: ops[opIndex]!,
      text: outText + ' ' + ops[opIndex]! + ' ' + nodes[opIndex + 1]!.text,
      children: [outNode, nodes[opIndex + 1]!],
    };
    outText = outNode.text;
  }
  return { node: outNode, text: outText };
}

function splitItem(item: string): { name: string; query: string; text: string } | null {
  var trimmed = item.trim();
  if (trimmed === '') return null;
  if (trimmed.charAt(0) === '(') {
    var condition = parseQueryConditionText(trimmed);
    if (condition === null) return null;
    return { name: '', query: condition.text, text: condition.text };
  }
  if (/^style\(/i.test(trimmed)) {
    var conditionStyle = parseQueryConditionText(trimmed);
    if (conditionStyle === null) return null;
    return { name: '', query: conditionStyle.text, text: conditionStyle.text };
  }
  var tokenMatch = /^(?:\\[^\n\r\f]|[^\s(),/])+/.exec(trimmed);
  if (tokenMatch === null) return null;
  var token = tokenMatch[0]!;
  var rest = trimmed.slice(token.length).trim();
  if (trimmed.charAt(token.length) === '(') {
    var functionCondition = parseQueryConditionText(trimmed);
    if (functionCondition === null) return null;
    return { name: '', query: functionCondition.text, text: functionCondition.text };
  }
  var isNot = /^not(?![A-Za-z0-9_-])/i.test(trimmed);
  if (isNot && rest !== '') {
    var notCondition = parseQueryConditionText(trimmed);
    if (notCondition === null) return null;
    return { name: '', query: notCondition.text, text: notCondition.text };
  }
  var name = prepareQueryContainerName(token);
  if (name !== null) {
    if (rest === '') return { name: name, query: '', text: name };
    var query = parseQueryConditionText(rest);
    if (query === null) return null;
    return { name: name, query: query.text, text: name + ' ' + query.text };
  }
  var fallback = parseQueryConditionText(trimmed);
  if (fallback === null) return null;
  return { name: '', query: fallback.text, text: fallback.text };
}

export function parseContainerPrelude(rest: string | null): ParsedContainerPrelude | null {
  if (rest === null) return null;
  var trimmed = rest.trim();
  if (trimmed === '') return null;
  var parts = splitTopLevelCommas(trimmed);
  if (parts === null || parts.length === 0) return null;
  var conditions: ContainerCondition[] = [];
  var texts: string[] = [];
  for (var index = 0; index < parts.length; index++) {
    var parsed = splitItem(parts[index]!);
    if (parsed === null) return null;
    conditions.push({ name: parsed.name, query: parsed.query });
    texts.push(parsed.text);
  }
  var single = conditions.length === 1 ? conditions[0]! : null;
  return {
    name: single === null ? '' : single.name,
    query: single === null ? '' : single.query,
    condition: texts.join(', '),
    conditions: conditions,
  };
}

export function parseContainerAtPrelude(prelude: string): ParsedContainerPrelude | null {
  var trimmed = prelude.trim();
  if (!/^@container(?![A-Za-z0-9_-])/i.test(trimmed)) return null;
  var rest = trimmed.replace(/^@container/i, '');
  return parseContainerPrelude(rest === '' ? null : rest);
}

export function parseContainerRulePrelude(rest: string): ParsedContainerPrelude | null {
  return parseContainerPrelude(rest);
}

var KNOWN_BASE_FEATURES: Record<string, boolean> = {
  width: true,
  height: true,
  'inline-size': true,
  'block-size': true,
  'aspect-ratio': true,
  orientation: true,
};

function knownFeatureForCondition(feature: string): boolean {
  var trimmed = feature.trim();
  var colon = topLevelColon(trimmed);
  if (colon !== -1) {
    var left = collapseSpaces(trimmed.slice(0, colon));
    var right = collapseSpaces(trimmed.slice(colon + 1));
    if (left === '' || right === '' || right.indexOf(':') !== -1) return false;
    var base = left.toLowerCase().replace(/^(?:min|max)-/, '');
    return KNOWN_BASE_FEATURES[base] === true;
  }
  var split = splitComparisons(trimmed);
  if (split !== null) {
    if (!split.operatorsValid) return false;
    var direction = 0;
    var equals = 0;
    for (var oi = 0; oi < split.operators.length; oi++) {
      var op = split.operators[oi]!;
      if (op === '==' || op === '=') {
        equals++;
        if (op === '==') return false;
      } else if (op.charAt(0) === '<') {
        if (direction < 0) return false;
        direction = 1;
      } else if (op.charAt(0) === '>') {
        if (direction > 0) return false;
        direction = -1;
      }
    }
    if (equals > 0 && split.operators.length > 1) return false;
    var known = 0;
    for (var index = 0; index < split.operands.length; index++) {
      var operand = split.operands[index]!.trim().toLowerCase();
      if (KNOWN_BASE_FEATURES[operand] === true) known++;
    }
    return known === 1;
  }
  return KNOWN_BASE_FEATURES[trimmed.toLowerCase()] === true;
}

export function containerFeatureIsKnown(feature: string): boolean {
  return knownFeatureForCondition(feature);
}

export interface ContainerSizeEnvironment {
  width: number;
  height: number;
  inlineSize?: number;
  blockSize?: number;
  inlineSupported: boolean;
  blockSupported: boolean;
  resolveLength?: (text: string) => number;
}

function queryNumber(text: string, env?: ContainerSizeEnvironment): number {
  var trimmed = collapseSpaces(text);
  var lower = trimmed.toLowerCase();
  var px = /^([+-]?(?:[0-9]+(?:\.[0-9]*)?|\.[0-9]+))px$/.exec(lower);
  if (px !== null) return Number(px[1]);
  var number = /^([+-]?(?:[0-9]+(?:\.[0-9]*)?|\.[0-9]+))$/.exec(lower);
  if (number !== null) return Number(number[1]);
  var ratio =
    /^([+-]?(?:[0-9]+(?:\.[0-9]*)?|\.[0-9]+))\s*\/\s*([+-]?(?:[0-9]+(?:\.[0-9]*)?|\.[0-9]+))$/.exec(
      lower,
    );
  if (ratio !== null) {
    var denominator = Number(ratio[2]);
    return denominator === 0 ? NaN : Number(ratio[1]) / denominator;
  }
  if (env && env.resolveLength) return env.resolveLength(trimmed);
  return NaN;
}

function compareNumbers(left: number, op: string, right: number): boolean {
  if (isNaN(left) || isNaN(right)) return false;
  if (op === '<') return left < right;
  if (op === '<=') return left <= right;
  if (op === '>') return left > right;
  if (op === '>=') return left >= right;
  return left === right;
}

function baseSizeFeature(feature: string): string {
  var lower = feature.toLowerCase();
  return lower.replace(/^(?:min|max)-/, '');
}

export function evaluateKnownSizeFeature(
  feature: string,
  env: ContainerSizeEnvironment,
): ContainerTruth {
  if (!knownFeatureForCondition(feature)) return 'unknown';
  var trimmed = feature.trim();
  var ratio = env.height === 0 ? 0 : env.width / env.height;
  function featureNumber(base: string): number {
    if (base === 'width') return env.width;
    if (base === 'height') return env.height;
    if (base === 'inline-size') {
      return env.inlineSize === undefined ? env.width : env.inlineSize;
    }
    if (base === 'block-size') {
      return env.blockSize === undefined ? env.height : env.blockSize;
    }
    if (base === 'aspect-ratio') return ratio;
    return NaN;
  }
  function supported(base: string): boolean {
    if (base === 'width' || base === 'inline-size') return env.inlineSupported;
    if (base === 'height' || base === 'block-size') return env.blockSupported;
    if (base === 'aspect-ratio' || base === 'orientation') {
      return env.inlineSupported && env.blockSupported;
    }
    return true;
  }
  var colon = topLevelColon(trimmed);
  if (colon !== -1) {
    var leftRaw = collapseSpaces(trimmed.slice(0, colon));
    var right = collapseSpaces(trimmed.slice(colon + 1));
    var leftLower = leftRaw.toLowerCase();
    var prefix = '';
    if (leftLower.slice(0, 4) === 'min-') {
      prefix = 'min';
      leftLower = leftLower.slice(4);
    } else if (leftLower.slice(0, 4) === 'max-') {
      prefix = 'max';
      leftLower = leftLower.slice(4);
    }
    if (!supported(leftLower)) return false;
    if (leftLower === 'orientation') {
      var actualOrientation = env.width > env.height ? 'landscape' : 'portrait';
      return actualOrientation === right.toLowerCase();
    }
    var actual = featureNumber(leftLower);
    var bound = queryNumber(right, env);
    if (prefix === 'min') return compareNumbers(actual, '>=', bound);
    if (prefix === 'max') return compareNumbers(actual, '<=', bound);
    return compareNumbers(actual, '=', bound);
  }
  var split = splitComparisons(trimmed);
  if (split !== null) {
    var featureIndex = -1;
    var base = '';
    var values: number[] = [];
    for (var index = 0; index < split.operands.length; index++) {
      var operand = split.operands[index]!.trim();
      var lower = operand.toLowerCase();
      if (KNOWN_BASE_FEATURES[lower] === true) {
        if (featureIndex !== -1) return 'unknown';
        featureIndex = index;
        base = lower;
        values.push(featureNumber(lower));
      } else {
        values.push(queryNumber(operand, env));
      }
    }
    if (featureIndex === -1) return 'unknown';
    if (!supported(base)) return false;
    for (var opIndex = 0; opIndex < split.operators.length; opIndex++) {
      if (!compareNumbers(values[opIndex]!, split.operators[opIndex]!, values[opIndex + 1]!)) {
        return false;
      }
    }
    return true;
  }
  var bare = trimmed.toLowerCase();
  if (!supported(bare)) return false;
  var bareValue = featureNumber(bare);
  return !isNaN(bareValue) && bareValue > 0;
}

function combineAnd(values: ContainerTruth[]): ContainerTruth {
  var unknown = false;
  for (var index = 0; index < values.length; index++) {
    if (values[index] === false) return false;
    if (values[index] === 'unknown') unknown = true;
  }
  return unknown ? 'unknown' : true;
}

function combineOr(values: ContainerTruth[]): ContainerTruth {
  var hasTrue = false;
  for (var index = 0; index < values.length; index++) {
    if (values[index] === 'unknown') return 'unknown';
    if (values[index] === true) hasTrue = true;
  }
  return hasTrue;
}

function evaluateNode(
  node: QueryNode,
  featureEvaluator: (feature: string) => ContainerTruth,
  styleEvaluator: (inner: string, unknownStyle: boolean) => ContainerTruth,
): ContainerTruth {
  if (node.kind === 'feature') {
    return featureEvaluator(node.inner || '');
  }
  if (node.kind === 'style') {
    return styleEvaluator(node.inner || '', node.styleUnknown === true);
  }
  if (node.kind === 'unknown-function') {
    return 'unknown';
  }
  if (node.kind === 'group') {
    return evaluateNode(node.children![0]!, featureEvaluator, styleEvaluator);
  }
  if (node.kind === 'not') {
    var inner = evaluateNode(node.children![0]!, featureEvaluator, styleEvaluator);
    if (inner === 'unknown') return 'unknown';
    return !inner;
  }
  var values: ContainerTruth[] = [];
  for (var index = 0; index < node.children!.length; index++) {
    values.push(evaluateNode(node.children![index]!, featureEvaluator, styleEvaluator));
  }
  return node.kind === 'and' ? combineAnd(values) : combineOr(values);
}

export function evaluateContainerCondition(
  query: string,
  featureEvaluator: (feature: string) => ContainerTruth,
  styleEvaluator?: (inner: string, unknownStyle: boolean) => ContainerTruth,
): ContainerTruth {
  if (query.trim() === '') return true;
  var parsed = parseQueryConditionText(query);
  if (parsed === null) return 'unknown';
  return evaluateNode(
    parsed.node,
    featureEvaluator,
    styleEvaluator ||
      function (inner: string, unknownStyle: boolean): ContainerTruth {
        void inner;
        return unknownStyle ? 'unknown' : false;
      },
  );
}

export function containerQueryIsStyleOnly(query: string): boolean {
  var parsed = parseQueryConditionText(query);
  if (parsed === null) return false;
  var onlyStyle = true;
  function visit(node: QueryNode): void {
    if (node.kind === 'style') return;
    if (node.kind === 'feature' || node.kind === 'group') {
      if (node.kind === 'feature') onlyStyle = false;
      if (node.kind === 'group') visit(node.children![0]!);
      return;
    }
    if (node.children !== undefined) {
      for (var index = 0; index < node.children.length; index++) visit(node.children[index]!);
    }
  }
  visit(parsed.node);
  return onlyStyle;
}
