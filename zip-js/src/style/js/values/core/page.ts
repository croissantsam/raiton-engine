// Parsing helpers for the `page` property, @page selectors, the @page `size`
// descriptor and margin at-rules.

import { splitValueTokens } from './env';
import type { StyleItem } from './computed-values-types';

var WIDE = /^(?:inherit|initial|unset|revert|revert-layer)$/;

var PAGE_SIZES = ['a3', 'a4', 'a5', 'b4', 'b5', 'jis-b4', 'jis-b5', 'ledger', 'legal', 'letter'];

var LENGTH_UNITS = [
  'cm',
  'in',
  'mm',
  'pc',
  'pt',
  'px',
  'q',
  'em',
  'rem',
  'ex',
  'ch',
  'vw',
  'vh',
  'vmin',
  'vmax',
  'lh',
  'rlh',
];

export var MARGIN_RULE_NAMES = [
  'top-left-corner',
  'top-left',
  'top-center',
  'top-right',
  'top-right-corner',
  'bottom-left-corner',
  'bottom-left',
  'bottom-center',
  'bottom-right',
  'bottom-right-corner',
  'left-top',
  'left-middle',
  'left-bottom',
  'right-top',
  'right-middle',
  'right-bottom',
];

export function isMarginAtName(name: string): boolean {
  return MARGIN_RULE_NAMES.indexOf(name.toLowerCase()) !== -1;
}

function isCustomIdent(text: string): boolean {
  if (text === '') return false;
  var lower = text.toLowerCase();
  if (WIDE.test(lower) || lower === 'auto' || lower === 'default') return false;
  return /^-?(?:[A-Za-z_]|\\[\s\S])(?:[A-Za-z0-9_-]|\\[\s\S])*$/.test(text);
}

export function preparePageProperty(text: string): string | null {
  var trimmed = text.trim();
  var lower = trimmed.toLowerCase();
  if (trimmed === '') return null;
  if (lower === 'auto') return 'auto';
  if (WIDE.test(lower)) return lower;
  if (!isCustomIdent(trimmed)) return null;
  return trimmed;
}

function isPageTypeName(text: string): boolean {
  if (text === '') return false;
  var lower = text.toLowerCase();
  if (WIDE.test(lower)) return false;
  return /^-?(?:[A-Za-z_]|\\[\s\S])(?:[A-Za-z0-9_-]|\\[\s\S])*$/.test(text);
}

function splitPageSelectorParts(text: string): string[] {
  var parts: string[] = [];
  var current = '';
  var depth = 0;
  for (var index = 0; index < text.length; index++) {
    var ch = text.charAt(index);
    if (ch === '(') depth++;
    else if (ch === ')' && depth > 0) depth--;
    if (ch === ',' && depth === 0) {
      parts.push(current);
      current = '';
      continue;
    }
    current += ch;
  }
  parts.push(current);
  return parts;
}

function validPageSelectorPart(part: string): boolean {
  var tokens = splitValueTokens(part.trim());
  if (tokens.length === 0) return false;
  var sawName = false;
  for (var tokenIndex = 0; tokenIndex < tokens.length; tokenIndex++) {
    var token = tokens[tokenIndex]!;
    var pieces = token.split(':');
    if (pieces[0] !== '') {
      if (sawName || !isPageTypeName(pieces[0]!)) return false;
      sawName = true;
    } else if (pieces.length === 1) {
      return false;
    }
    for (var pieceIndex = 1; pieceIndex < pieces.length; pieceIndex++) {
      var pseudo = pieces[pieceIndex]!.toLowerCase();
      if (
        pseudo !== 'left' &&
        pseudo !== 'right' &&
        pseudo !== 'first' &&
        pseudo !== 'blank'
      ) {
        return false;
      }
    }
  }
  return true;
}

export function validPageSelectorText(text: string): boolean {
  var trimmed = text.trim();
  if (trimmed === '') return true;
  var parts = splitPageSelectorParts(trimmed);
  for (var partIndex = 0; partIndex < parts.length; partIndex++) {
    if (!validPageSelectorPart(parts[partIndex]!)) return false;
  }
  return true;
}

export function canonicalPageSelectorText(text: string): string {
  var trimmed = text.trim();
  if (trimmed === '') return '';
  var parts = splitPageSelectorParts(trimmed);
  var out: string[] = [];
  for (var partIndex = 0; partIndex < parts.length; partIndex++) {
    out.push(parts[partIndex]!.trim());
  }
  return out.join(', ');
}

export function validPagePrelude(prelude: string): boolean {
  if (!/^@page\b/i.test(prelude.trim())) return false;
  return validPageSelectorText(prelude.replace(/^@page\b/i, ''));
}

export function pageRuleSelector(prelude: string): string {
  return canonicalPageSelectorText(prelude.replace(/^@page\b/i, ''));
}

function isPageLengthToken(token: string): boolean {
  var match = /^([+-]?(?:\d+(?:\.\d+)?|\.\d+)(?:e[+-]?\d+)?)([a-z]+)$/i.exec(token);
  if (match === null) return false;
  var number = Number(match[1]!);
  if (!isFinite(number) || number < 0) return false;
  return LENGTH_UNITS.indexOf(match[2]!.toLowerCase()) !== -1;
}

export function preparePageSizeDescriptor(text: string): string | null {
  var trimmed = text.trim();
  var lower = trimmed.toLowerCase();
  if (trimmed === '') return null;
  if (lower === 'auto' || lower === 'portrait' || lower === 'landscape') return lower;
  if (WIDE.test(lower)) return lower;
  var tokens = splitValueTokens(trimmed);
  if (tokens.length === 1) {
    var single = tokens[0]!;
    var singleLower = single.toLowerCase();
    if (PAGE_SIZES.indexOf(singleLower) !== -1) return singleLower;
    if (isPageLengthToken(single)) return single;
    return null;
  }
  if (tokens.length === 2) {
    var first = tokens[0]!.toLowerCase();
    var second = tokens[1]!.toLowerCase();
    if (PAGE_SIZES.indexOf(first) !== -1 && (second === 'portrait' || second === 'landscape')) {
      return second === 'landscape' ? first + ' landscape' : first;
    }
    if (isPageLengthToken(tokens[0]!) && isPageLengthToken(tokens[1]!)) {
      return tokens[0] + ' ' + tokens[1];
    }
    if (PAGE_SIZES.indexOf(second) !== -1 && (first === 'portrait' || first === 'landscape')) {
      return first === 'landscape' ? second + ' landscape' : second;
    }
    if (isPageLengthToken(tokens[1]!) && (first === 'portrait' || first === 'landscape')) {
      return first + ' ' + tokens[1];
    }
    return null;
  }
  return null;
}

export interface PageMarginPart {
  name: string;
  prelude: string;
  body: string;
}

export interface PageBodyParts {
  declarations: string;
  margins: PageMarginPart[];
  pageOrientation: string | null;
}

function skipTrivia(source: string, index: number): number {
  var length = source.length;
  while (index < length) {
    var ch = source.charAt(index);
    if (ch === ' ' || ch === '\t' || ch === '\n' || ch === '\r' || ch === '\f') {
      index++;
    } else if (source.slice(index, index + 2) === '/*') {
      var close = source.indexOf('*/', index + 2);
      index = close === -1 ? length : close + 2;
    } else {
      break;
    }
  }
  return index;
}

export function expandPageMargin(items: StyleItem[]): void {
  for (var index = items.length - 1; index >= 0; index--) {
    var item = items[index]!;
    if (item.name !== 'margin') continue;
    var tokens = splitValueTokens(String(item.value));
    if (tokens.length < 1 || tokens.length > 4) continue;
    var top = tokens[0]!;
    var right = tokens.length > 1 ? tokens[1]! : top;
    var bottom = tokens.length > 2 ? tokens[2]! : top;
    var left = tokens.length > 3 ? tokens[3]! : right;
    items.splice(
      index,
      1,
      { name: 'margin-top', value: top, important: item.important },
      { name: 'margin-right', value: right, important: item.important },
      { name: 'margin-bottom', value: bottom, important: item.important },
      { name: 'margin-left', value: left, important: item.important },
    );
  }
}

export function splitPageBody(body: string): PageBodyParts {
  var declarations = '';
  var margins: PageMarginPart[] = [];
  var pageOrientation: string | null = null;
  var index = 0;
  var length = body.length;
  while (index < length) {
    index = skipTrivia(body, index);
    if (index >= length) break;
    var start = index;
    var first = body.charAt(index);
    if (first === ';' || first === '}') {
      index++;
      continue;
    }
    if (first === '@') {
      var cursor = index + 1;
      var atQuote = '';
      var atParens = 0;
      var atBrackets = 0;
      while (cursor < length) {
        var atCh = body.charAt(cursor);
        if (atQuote !== '') {
          if (atCh === '\\') {
            cursor += 2;
            continue;
          }
          if (atCh === atQuote) atQuote = '';
          cursor++;
          continue;
        }
        if (atCh === '\\') {
          cursor += 2;
          continue;
        }
        if (body.slice(cursor, cursor + 2) === '/*') {
          var atClose = body.indexOf('*/', cursor + 2);
          cursor = atClose === -1 ? length : atClose + 2;
          continue;
        }
        if (atCh === '"' || atCh === "'") {
          atQuote = atCh;
          cursor++;
          continue;
        }
        if (atCh === '(') atParens++;
        else if (atCh === ')') atParens = Math.max(0, atParens - 1);
        else if (atCh === '[') atBrackets++;
        else if (atCh === ']') atBrackets = Math.max(0, atBrackets - 1);
        if (atParens === 0 && atBrackets === 0 && (atCh === '{' || atCh === ';')) break;
        cursor++;
      }
      if (cursor >= length) break;
      if (body.charAt(cursor) === ';') {
        index = cursor + 1;
        continue;
      }
      var prelude = body.slice(start, cursor).trim();
      var blockCursor = cursor + 1;
      var depth = 1;
      var blockQuote = '';
      while (blockCursor < length && depth > 0) {
        var blockCh = body.charAt(blockCursor);
        if (blockQuote !== '') {
          if (blockCh === '\\') {
            blockCursor += 2;
            continue;
          }
          if (blockCh === blockQuote) blockQuote = '';
          blockCursor++;
          continue;
        }
        if (blockCh === '\\') {
          blockCursor += 2;
          continue;
        }
        if (body.slice(blockCursor, blockCursor + 2) === '/*') {
          var blockClose = body.indexOf('*/', blockCursor + 2);
          blockCursor = blockClose === -1 ? length : blockClose + 2;
          continue;
        }
        if (blockCh === '"' || blockCh === "'") {
          blockQuote = blockCh;
          blockCursor++;
          continue;
        }
        if (blockCh === '{') depth++;
        else if (blockCh === '}') depth--;
        blockCursor++;
      }
      var innerBody = body.slice(cursor + 1, depth === 0 ? blockCursor - 1 : length);
      var nameMatch = /^@([a-z-]+)/i.exec(prelude);
      var atName = nameMatch === null ? '' : nameMatch[1]!.toLowerCase();
      if (isMarginAtName(atName)) {
        margins.push({ name: atName, prelude: prelude, body: innerBody });
      }
      index = blockCursor;
      continue;
    }
    // A declaration runs to the top-level semicolon.
    var declCursor = index;
    var declQuote = '';
    var declParens = 0;
    var declBrackets = 0;
    while (declCursor < length) {
      var declCh = body.charAt(declCursor);
      if (declQuote !== '') {
        if (declCh === '\\') {
          declCursor += 2;
          continue;
        }
        if (declCh === declQuote) declQuote = '';
        declCursor++;
        continue;
      }
      if (declCh === '\\') {
        declCursor += 2;
        continue;
      }
      if (body.slice(declCursor, declCursor + 2) === '/*') {
        var declClose = body.indexOf('*/', declCursor + 2);
        declCursor = declClose === -1 ? length : declClose + 2;
        continue;
      }
      if (declCh === '"' || declCh === "'") {
        declQuote = declCh;
        declCursor++;
        continue;
      }
      if (declCh === '(') declParens++;
      else if (declCh === ')') declParens = Math.max(0, declParens - 1);
      else if (declCh === '[') declBrackets++;
      else if (declCh === ']') declBrackets = Math.max(0, declBrackets - 1);
      if (declParens === 0 && declBrackets === 0 && declCh === ';') break;
      declCursor++;
    }
    var declarationText = body.slice(start, declCursor).trim();
    if (declarationText !== '') {
      var orientationMatch = /^page-orientation\s*:\s*([\s\S]*)$/i.exec(declarationText);
      if (orientationMatch !== null) {
        var orientationValue = orientationMatch[1]!.trim().toLowerCase();
        if (
          orientationValue === 'rotate-left' ||
          orientationValue === 'rotate-right' ||
          orientationValue === 'upright'
        ) {
          pageOrientation = orientationValue;
        }
      } else {
        declarations += declarationText + ';';
      }
    }
    index = declCursor < length ? declCursor + 1 : declCursor;
  }
  return { declarations: declarations, margins: margins, pageOrientation: pageOrientation };
}
