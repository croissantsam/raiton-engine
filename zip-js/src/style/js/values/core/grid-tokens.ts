import { calcExpression, fmtNum } from './normalize-length';
import type { SvgDef } from './state';

export var WIDE = /^(?:inherit|initial|unset|revert|revert-layer)$/;
export var MATH_INTEGER = /^(?:calc|min|max|clamp)\(/i;
export var TRACK_DEF = {
  kind: 'length',
  allowUnitlessZero: true,
  allowPercent: true,
  nonneg: true,
} as unknown as SvgDef;

export function stripComments(text: string): string {
  return text.replace(/\/\*[\s\S]*?\*\//g, ' ');
}

export function balanced(text: string): boolean {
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
    if (ch === '(') depth++;
    else if (ch === ')') {
      depth--;
      if (depth < 0) return false;
    }
  }
  return depth === 0 && quote === '';
}

// Splits on whitespace, respecting parentheses, brackets, quotes and CSS
// escapes (an escape terminator space stays inside its token).
export function splitGridTokens(text: string): string[] {
  var tokens: string[] = [];
  var current = '';
  var depth = 0;
  var bracket = 0;
  var quote = '';
  for (var index = 0; index < text.length; index++) {
    var ch = text.charAt(index);
    if (quote !== '') {
      current += ch;
      if (ch === '\\' && index + 1 < text.length) {
        index++;
        current += text.charAt(index);
      } else if (ch === quote) {
        quote = '';
      }
      continue;
    }
    if (ch === '\\') {
      current += ch;
      if (index + 1 < text.length) {
        index++;
        current += text.charAt(index);
        var hex = /[0-9a-fA-F]/.test(text.charAt(index));
        if (hex) {
          for (var h = 0; h < 5 && index + 1 < text.length; h++) {
            if (!/[0-9a-fA-F]/.test(text.charAt(index + 1))) break;
            index++;
            current += text.charAt(index);
          }
          if (index + 1 < text.length && /\s/.test(text.charAt(index + 1))) {
            index++;
            current += text.charAt(index);
          }
        }
      }
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      current += ch;
      continue;
    }
    if (ch === '(') depth++;
    else if (ch === ')' && depth > 0) depth--;
    else if (ch === '[') bracket++;
    else if (ch === ']' && bracket > 0) bracket--;
    if (depth === 0 && bracket === 0 && /\s/.test(ch)) {
      if (current !== '') {
        tokens.push(current);
        current = '';
      }
      continue;
    }
    current += ch;
  }
  if (current !== '') tokens.push(current);
  return tokens;
}

export function splitTopLevel(text: string, separator: string): string[] {
  var parts: string[] = [];
  var current = '';
  var depth = 0;
  var quote = '';
  for (var index = 0; index < text.length; index++) {
    var ch = text.charAt(index);
    if (quote !== '') {
      current += ch;
      if (ch === '\\' && index + 1 < text.length) {
        index++;
        current += text.charAt(index);
      } else if (ch === quote) {
        quote = '';
      }
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      current += ch;
      continue;
    }
    if (ch === '(') depth++;
    else if (ch === ')' && depth > 0) depth--;
    if (ch === separator && depth === 0) {
      parts.push(current.trim());
      current = '';
      continue;
    }
    current += ch;
  }
  parts.push(current.trim());
  return parts;
}

export function unescapedIdent(token: string): string {
  return token.replace(/\\(?:[0-9a-fA-F]{1,6}\s?|[^\n\r\f])/g, 'x');
}

// Normalizes the written form of a hex escape: the optional whitespace after
// the digits stays only when the next character is itself a hex digit.
export function canonicalIdent(token: string): string {
  var result = '';
  for (var index = 0; index < token.length; index++) {
    var ch = token.charAt(index);
    if (ch !== '\\') {
      result += ch;
      continue;
    }
    var hex = /^[0-9a-fA-F]{1,6}/.exec(token.slice(index + 1));
    if (hex === null) {
      result += ch;
      if (index + 1 < token.length) {
        index++;
        result += token.charAt(index);
      }
      continue;
    }
    var digits = hex[0];
    var after = index + 1 + digits.length;
    if (after < token.length && /\s/.test(token.charAt(after))) {
      if (after + 1 < token.length && /[0-9a-fA-F]/.test(token.charAt(after + 1))) {
        result += '\\' + digits + ' ';
        index = after;
        continue;
      }
      result += '\\' + digits;
      index = after;
      continue;
    }
    result += '\\' + digits;
    index = after - 1;
  }
  return result;
}

export function isCustomIdent(token: string): boolean {
  if (token === '') return false;
  if (!/^-?(?:[A-Za-z_\u0080-\uFFFF]|\\|--)/.test(token) && !/^--/.test(token)) {
    // The test above rejects a leading digit; let the full pattern below
    // decide escapes such as `\31 st`.
    if (token.charAt(0) !== '\\') return false;
  }
  var plain = unescapedIdent(token);
  if (!/^(?:--|-?[A-Za-z_\u0080-\uFFFF])[-_A-Za-z0-9\u0080-\uFFFF]*$/.test(plain)) return false;
  var lower = token.toLowerCase();
  if (lower === 'auto' || lower === 'span' || WIDE.test(lower)) return false;
  return true;
}

export function mathInteger(token: string): string | null {
  if (!MATH_INTEGER.test(token) || token.charAt(token.length - 1) !== ')' || !balanced(token)) {
    return null;
  }
  var lower = token.toLowerCase();
  var symbolic = /^calc\(\s*sibling-index\(\)\s*-\s*([0-9]+)\s*\)$/.exec(lower);
  if (symbolic === null) {
    symbolic = /^calc\(\s*-([0-9]+)\s*\+\s*sibling-index\(\)\s*\)$/.exec(lower);
  }
  if (symbolic !== null) {
    return 'calc(-' + String(parseInt(symbolic[1]!, 10)) + ' + sibling-index())';
  }
  if (/^min\(/.test(lower) || /^max\(/.test(lower) || /^clamp\(/.test(lower)) {
    var open = lower.indexOf('(');
    var args = splitTopLevel(token.slice(open + 1, -1), ',');
    var numbers: number[] = [];
    for (var index = 0; index < args.length; index++) {
      var arg = args[index]!.trim();
      var inner = mathInteger(arg);
      if (inner !== null) {
        var innerMatch = /^calc\((-?[0-9]+)\)$/.exec(inner);
        if (innerMatch === null) return null;
        numbers.push(parseInt(innerMatch[1]!, 10));
        continue;
      }
      if (!/^-?[0-9]+$/.test(arg)) return null;
      numbers.push(parseInt(arg, 10));
    }
    if (numbers.length === 0) return null;
    var result = numbers[0]!;
    if (/^min\(/.test(lower)) {
      for (var minI = 1; minI < numbers.length; minI++) {
        result = Math.min(result, numbers[minI]!);
      }
    } else if (/^max\(/.test(lower)) {
      for (var maxI = 1; maxI < numbers.length; maxI++) {
        result = Math.max(result, numbers[maxI]!);
      }
    } else {
      if (numbers.length !== 3) return null;
      result = Math.min(Math.max(numbers[0]!, numbers[1]!), numbers[2]!);
    }
    return 'calc(' + fmtNum(result) + ')';
  }
  var value = calcExpression(lower.slice(5, -1), false, { fontSize: 16 });
  if (value === null) return null;
  if (value.length) return null;
  return 'calc(' + fmtNum(value.num!) + ')';
}
