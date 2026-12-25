// Canonical parsing of the CSS writing modes keyword properties.
//
// The values are shared by `prepareDeclaration`, which validates a
// declaration when it is set, and by the computed style, which canonicalizes
// values that come from a stylesheet rule.

var WIDE_KEYWORDS: Record<string, boolean> = {
  inherit: true,
  initial: true,
  unset: true,
  revert: true,
  'revert-layer': true,
};

function asciiTrim(text: string): string {
  return text.replace(/^[\t\n\f\r ]+|[\t\n\f\r ]+$/g, '');
}

export function writingModeValue(raw: unknown): string | null {
  var lower = asciiTrim(String(raw)).toLowerCase();
  if (WIDE_KEYWORDS[lower] === true) return lower;
  if (
    lower === 'horizontal-tb' ||
    lower === 'lr' ||
    lower === 'lr-tb' ||
    lower === 'rl' ||
    lower === 'rl-tb'
  ) {
    return 'horizontal-tb';
  }
  if (lower === 'vertical-rl' || lower === 'tb' || lower === 'tb-rl') return 'vertical-rl';
  if (lower === 'vertical-lr' || lower === 'sideways-rl' || lower === 'sideways-lr') return lower;
  return null;
}

export function textOrientationValue(raw: unknown): string | null {
  var lower = asciiTrim(String(raw)).toLowerCase();
  if (WIDE_KEYWORDS[lower] === true) return lower;
  if (lower === 'sideways-right') return 'sideways';
  if (lower === 'mixed' || lower === 'upright' || lower === 'sideways') return lower;
  return null;
}

// Evaluates a CSS `calc()` over integers only. A decimal point or an
// exponent makes the value invalid, as the `digits` grammar requires an
// integer.
function integerCalc(source: string): number | null {
  var tokens: (number | string)[] = [];
  var text = asciiTrim(source);
  var index = 0;
  while (index < text.length) {
    var ch = text.charAt(index);
    if (ch === ' ') {
      index++;
      continue;
    }
    if (ch === '(' || ch === ')' || ch === '+' || ch === '-' || ch === '*' || ch === '/') {
      tokens.push(ch);
      index++;
      continue;
    }
    if (/[0-9]/.test(ch)) {
      var start = index;
      while (index < text.length && /[0-9]/.test(text.charAt(index))) index++;
      var after = text.charAt(index);
      if (after === '.' || after === 'e' || after === 'E') return null;
      tokens.push(Number(text.slice(start, index)));
      continue;
    }
    return null;
  }
  if (tokens.length === 0) return null;
  var position = 0;
  function parseFactor(): number | null {
    if (position >= tokens.length) return null;
    var token = tokens[position];
    if (token === '(') {
      position++;
      var inner = parseExpr();
      if (inner === null || tokens[position] !== ')') return null;
      position++;
      return inner;
    }
    if (typeof token === 'number') {
      position++;
      return token;
    }
    if (token === '+' || token === '-') {
      position++;
      var operand = parseFactor();
      if (operand === null) return null;
      return token === '-' ? -operand : operand;
    }
    return null;
  }
  function parseTerm(): number | null {
    var left = parseFactor();
    if (left === null) return null;
    while (tokens[position] === '*' || tokens[position] === '/') {
      var op = tokens[position];
      position++;
      var right = parseFactor();
      if (right === null) return null;
      if (op === '*') left = left * right;
      else {
        if (right === 0) return null;
        left = left / right;
      }
    }
    return left;
  }
  function parseExpr(): number | null {
    var left = parseTerm();
    if (left === null) return null;
    while (tokens[position] === '+' || tokens[position] === '-') {
      var op = tokens[position];
      position++;
      var right = parseTerm();
      if (right === null) return null;
      left = op === '+' ? left + right : left - right;
    }
    return left;
  }
  var result = parseExpr();
  if (result === null || position !== tokens.length) return null;
  if (!isFinite(result) || Math.floor(result) !== result) return null;
  return result;
}

export function textCombineUprightValue(raw: unknown): string | null {
  var text = asciiTrim(String(raw)).toLowerCase();
  if (WIDE_KEYWORDS[text] === true) return text;
  if (text === 'none' || text === 'all') return text;
  if (text.slice(0, 6) !== 'digits') return null;
  var next = text.charAt(6);
  if (next === '') return 'digits 2';
  if (/[0-9.]/.test(next)) return null;
  var rest = asciiTrim(text.slice(6));
  if (rest === '') return 'digits 2';
  var count: number | null = null;
  if (/^\+?[0-9]+$/.test(rest)) {
    count = Number(rest);
  } else if (rest.slice(0, 5) === 'calc(' && rest.charAt(rest.length - 1) === ')') {
    count = integerCalc(rest.slice(5, -1));
  }
  if (count === null || count < 2 || count > 4) return null;
  return 'digits ' + String(count);
}
