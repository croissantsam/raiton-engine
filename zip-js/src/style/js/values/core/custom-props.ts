// Token-level substitution and serialization for CSS custom property values.
//
// `var()` substitutes tokens, not text. When two token boundaries disappear
// during substitution, the serializer inserts `/**/` so the result tokenizes
// the same way. Comments are dropped when a value is substituted; a value with
// no `var()` keeps its source text, comments included.

export interface CssToken {
  kind: string;
  text: string;
}

function isIdentStart(code: number): boolean {
  return (
    (code >= 0x41 && code <= 0x5a) ||
    (code >= 0x61 && code <= 0x7a) ||
    code === 0x5f ||
    code >= 0x80
  );
}

function isIdentChar(code: number): boolean {
  return isIdentStart(code) || (code >= 0x30 && code <= 0x39) || code === 0x2d;
}

function isCssWhitespace(code: number): boolean {
  return code === 0x20 || code === 0x09 || code === 0x0a || code === 0x0d || code === 0x0c;
}

function scanEscape(source: string, index: number): number {
  if (index + 1 >= source.length) return index + 1;
  var next = source.charCodeAt(index + 1);
  if (isCssWhitespace(next) && next !== 0x20) return index + 2;
  if (source.slice(index + 1, index + 2) === '\r' && source.charAt(index + 2) === '\n') {
    return index + 3;
  }
  return index + 2;
}

function scanName(source: string, index: number): number {
  var at = index;
  while (at < source.length) {
    var code = source.charCodeAt(at);
    if (isIdentChar(code)) {
      at++;
    } else if (code === 0x5c && at + 1 < source.length) {
      at = scanEscape(source, at);
    } else {
      break;
    }
  }
  return at;
}

function startsNumber(source: string, index: number): boolean {
  var code = source.charCodeAt(index);
  var next = source.charCodeAt(index + 1);
  if (code === 0x2b || code === 0x2d) {
    if (next >= 0x30 && next <= 0x39) return true;
    return (
      next === 0x2e && source.charCodeAt(index + 2) >= 0x30 && source.charCodeAt(index + 2) <= 0x39
    );
  }
  if (code === 0x2e) return next >= 0x30 && next <= 0x39;
  return code >= 0x30 && code <= 0x39;
}

function scanNumber(source: string, index: number): number {
  var at = index;
  var code = source.charCodeAt(at);
  if (code === 0x2b || code === 0x2d) at++;
  while (at < source.length) {
    code = source.charCodeAt(at);
    if (code >= 0x30 && code <= 0x39) at++;
    else break;
  }
  if (
    source.charAt(at) === '.' &&
    source.charCodeAt(at + 1) >= 0x30 &&
    source.charCodeAt(at + 1) <= 0x39
  ) {
    at++;
    while (at < source.length) {
      code = source.charCodeAt(at);
      if (code >= 0x30 && code <= 0x39) at++;
      else break;
    }
  }
  if (source.charAt(at) === 'e' || source.charAt(at) === 'E') {
    var probe = at + 1;
    if (source.charAt(probe) === '+' || source.charAt(probe) === '-') probe++;
    if (source.charCodeAt(probe) >= 0x30 && source.charCodeAt(probe) <= 0x39) {
      at = probe;
      while (at < source.length) {
        code = source.charCodeAt(at);
        if (code >= 0x30 && code <= 0x39) at++;
        else break;
      }
    }
  }
  return at;
}

export function tokenizeCss(source: string): CssToken[] {
  var tokens: CssToken[] = [];
  var index = 0;
  var length = source.length;
  while (index < length) {
    var code = source.charCodeAt(index);
    if (isCssWhitespace(code)) {
      var wsStart = index;
      while (index < length && isCssWhitespace(source.charCodeAt(index))) index++;
      tokens.push({ kind: 'ws', text: source.slice(wsStart, index) });
      continue;
    }
    if (source.slice(index, index + 2) === '/*') {
      var close = source.indexOf('*/', index + 2);
      index = close === -1 ? length : close + 2;
      continue;
    }
    if (code === 0x22 || code === 0x27) {
      var quote = source.charAt(index);
      var valueStart = index;
      index++;
      while (index < length) {
        var ch = source.charAt(index);
        if (ch === '\\') {
          index = Math.min(length, index + 2);
          continue;
        }
        if (ch === quote) {
          index++;
          break;
        }
        if (ch === '\n' || ch === '\r' || ch === '\f') break;
        index++;
      }
      tokens.push({ kind: 'string', text: source.slice(valueStart, index) });
      continue;
    }
    if (code === 0x3c && source.slice(index, index + 4) === '<!--') {
      tokens.push({ kind: 'cdo', text: source.slice(index, index + 4) });
      index += 4;
      continue;
    }
    if (source.slice(index, index + 3) === '-->') {
      tokens.push({ kind: 'cdc', text: '-->' });
      index += 3;
      continue;
    }
    if (code === 0x23) {
      if (isIdentChar(source.charCodeAt(index + 1)) || source.charAt(index + 1) === '\\') {
        var hashEnd = scanName(source, index + 1);
        tokens.push({ kind: 'hash', text: source.slice(index, hashEnd) });
        index = hashEnd;
      } else {
        tokens.push({ kind: 'delim', text: '#' });
        index++;
      }
      continue;
    }
    if (code === 0x40) {
      if (isIdentStart(source.charCodeAt(index + 1)) || source.charAt(index + 1) === '\\') {
        var atEnd = scanName(source, index + 1);
        tokens.push({ kind: 'at', text: source.slice(index, atEnd) });
        index = atEnd;
      } else {
        tokens.push({ kind: 'delim', text: '@' });
        index++;
      }
      continue;
    }
    var isNameStart =
      isIdentStart(code) ||
      code === 0x5c ||
      (code === 0x2d &&
        (isIdentStart(source.charCodeAt(index + 1)) ||
          source.charAt(index + 1) === '-' ||
          source.charAt(index + 1) === '\\'));
    if (isNameStart) {
      var nameEnd = scanName(source, index);
      var name = source.slice(index, nameEnd);
      if (source.charAt(nameEnd) === '(') {
        if (name.toLowerCase() === 'url') {
          var probe = nameEnd + 1;
          while (probe < length && isCssWhitespace(source.charCodeAt(probe))) probe++;
          var nextChar = source.charAt(probe);
          if (nextChar !== '"' && nextChar !== "'") {
            var urlStart = index;
            var cursor = probe;
            while (cursor < length) {
              var urlCode = source.charCodeAt(cursor);
              if (urlCode === 0x29) {
                cursor++;
                break;
              }
              if (urlCode === 0x5c) {
                cursor = scanEscape(source, cursor);
                continue;
              }
              cursor++;
            }
            tokens.push({ kind: 'url', text: source.slice(urlStart, cursor) });
            index = cursor;
            continue;
          }
        }
        tokens.push({ kind: 'function', text: source.slice(index, nameEnd + 1) });
        index = nameEnd + 1;
        continue;
      }
      tokens.push({ kind: 'ident', text: name });
      index = nameEnd;
      continue;
    }
    if (startsNumber(source, index)) {
      var numberEnd = scanNumber(source, index);
      var kind = 'number';
      if (source.charAt(numberEnd) === '%') {
        numberEnd++;
        kind = 'percentage';
      } else if (isIdentStart(source.charCodeAt(numberEnd)) || source.charAt(numberEnd) === '\\') {
        numberEnd = scanName(source, numberEnd);
        kind = 'dimension';
      } else if (source.charAt(numberEnd) === '-' && source.charAt(numberEnd + 1) === '-') {
        numberEnd = scanName(source, numberEnd);
        kind = 'dimension';
      }
      tokens.push({ kind: kind, text: source.slice(index, numberEnd) });
      index = numberEnd;
      continue;
    }
    var single: Record<string, string> = {
      '(': 'lparen',
      ')': 'rparen',
      '[': 'lbrack',
      ']': 'rbrack',
      '{': 'lbrace',
      '}': 'rbrace',
      ',': 'comma',
      ';': 'semicolon',
      ':': 'colon',
    };
    var char = source.charAt(index);
    tokens.push({ kind: single[char] || 'delim', text: char });
    index++;
  }
  return tokens;
}

function identLike(kind: string): boolean {
  return kind === 'ident' || kind === 'function' || kind === 'url';
}

function needsSeparator(previous: CssToken, next: CssToken): boolean {
  var left = previous.kind;
  var right = next.kind;
  if (left === 'ident') {
    return (
      identLike(right) ||
      right === 'number' ||
      right === 'percentage' ||
      right === 'dimension' ||
      right === 'cdc' ||
      right === 'lparen' ||
      (next.text === '-' && right === 'delim')
    );
  }
  if (left === 'at' || left === 'hash' || left === 'dimension') {
    return (
      identLike(right) ||
      right === 'number' ||
      right === 'percentage' ||
      right === 'dimension' ||
      right === 'cdc' ||
      right === 'lparen' ||
      (next.text === '-' && right === 'delim')
    );
  }
  if (left === 'number') {
    return (
      identLike(right) ||
      right === 'number' ||
      right === 'percentage' ||
      right === 'dimension' ||
      right === 'cdc' ||
      right === 'lparen' ||
      next.text === '%' ||
      (next.text === '-' && right === 'delim')
    );
  }
  if (left === 'percentage') {
    return (
      identLike(right) ||
      right === 'number' ||
      right === 'percentage' ||
      right === 'dimension' ||
      right === 'cdc' ||
      right === 'lparen' ||
      (next.text === '-' && right === 'delim')
    );
  }
  if (left === 'delim') {
    if (previous.text === '-') {
      return (
        identLike(right) ||
        right === 'number' ||
        right === 'percentage' ||
        right === 'dimension' ||
        right === 'cdc' ||
        (next.text === '-' && right === 'delim')
      );
    }
    if (previous.text === '@' || previous.text === '#') {
      return (
        identLike(right) ||
        right === 'number' ||
        right === 'percentage' ||
        right === 'dimension' ||
        right === 'cdc' ||
        right === 'lparen' ||
        (next.text === '-' && right === 'delim')
      );
    }
    if (previous.text === '.' || previous.text === '+') {
      return right === 'number' || right === 'percentage' || right === 'dimension';
    }
    if (previous.text === '/') return next.text === '*' && right === 'delim';
  }
  if (left === 'cdc') {
    return (
      identLike(right) || right === 'number' || right === 'percentage' || right === 'dimension'
    );
  }
  return false;
}

export function serializeCssTokens(tokens: CssToken[]): string {
  var out = '';
  for (var index = 0; index < tokens.length; index++) {
    if (index > 0 && !isWhitespaceToken(tokens[index - 1]!) && !isWhitespaceToken(tokens[index]!)) {
      if (needsSeparator(tokens[index - 1]!, tokens[index]!)) out += '/**/';
    }
    out += tokens[index]!.text;
  }
  return out;
}

function isWhitespaceToken(token: CssToken): boolean {
  return token.kind === 'ws';
}

function trimTokens(tokens: CssToken[]): CssToken[] {
  var start = 0;
  var end = tokens.length;
  while (start < end && isWhitespaceToken(tokens[start]!)) start++;
  while (end > start && isWhitespaceToken(tokens[end - 1]!)) end--;
  return tokens.slice(start, end);
}

function hasVarFunction(tokens: CssToken[]): boolean {
  for (var index = 0; index < tokens.length; index++) {
    var token = tokens[index]!;
    if (token.kind === 'function' && token.text.toLowerCase() === 'var(') return true;
  }
  return false;
}

function splitVarArguments(
  tokens: CssToken[],
): { name: string; fallback: CssToken[] | null } | null {
  var depth = 0;
  var comma = -1;
  for (var index = 0; index < tokens.length; index++) {
    var token = tokens[index]!;
    if (
      token.kind === 'function' ||
      token.kind === 'lparen' ||
      token.kind === 'lbrack' ||
      token.kind === 'lbrace'
    ) {
      depth++;
    } else if (token.kind === 'rparen' || token.kind === 'rbrack' || token.kind === 'rbrace') {
      depth = Math.max(0, depth - 1);
    } else if (token.kind === 'comma' && depth === 0) {
      comma = index;
      break;
    }
  }
  var nameTokens = trimTokens(comma === -1 ? tokens : tokens.slice(0, comma));
  var name = nameTokens
    .map(function (token) {
      return token.text;
    })
    .join('');
  if (!/^--[a-z0-9_-]+$/i.test(name)) return null;
  if (comma === -1) return { name: name, fallback: null };
  return { name: name, fallback: trimTokens(tokens.slice(comma + 1)) };
}

function substituteTokens(
  tokens: CssToken[],
  lookup: (name: string) => string | null,
  depth: number,
): CssToken[] | null {
  if (depth > 32) return null;
  var output: CssToken[] = [];
  var index = 0;
  while (index < tokens.length) {
    var token = tokens[index]!;
    if (token.kind !== 'function' || token.text.toLowerCase() !== 'var(') {
      output.push(token);
      index++;
      continue;
    }
    var stack = 1;
    var cursor = index + 1;
    while (cursor < tokens.length && stack > 0) {
      var inner = tokens[cursor]!;
      if (
        inner.kind === 'function' ||
        inner.kind === 'lparen' ||
        inner.kind === 'lbrack' ||
        inner.kind === 'lbrace'
      ) {
        stack++;
      } else if (inner.kind === 'rparen' || inner.kind === 'rbrack' || inner.kind === 'rbrace') {
        stack--;
      }
      cursor++;
    }
    if (stack !== 0) return null;
    var args = splitVarArguments(tokens.slice(index + 1, cursor - 1));
    if (args === null) return null;
    var replacement = lookup(args.name);
    var replacementTokens: CssToken[] | null = null;
    if (replacement !== null && replacement.trim() !== '') {
      replacementTokens = tokenizeCss(replacement);
    }
    if (replacementTokens === null) {
      if (args.fallback === null) return null;
      replacementTokens = substituteTokens(args.fallback, lookup, depth + 1);
      if (replacementTokens === null) return null;
    }
    if (hasVarFunction(replacementTokens)) {
      replacementTokens = substituteTokens(replacementTokens, lookup, depth + 1);
      if (replacementTokens === null) return null;
    }
    if (output.length + replacementTokens.length > 200000) return null;
    for (var ri = 0; ri < replacementTokens.length; ri++) output.push(replacementTokens[ri]!);
    index = cursor;
  }
  return output;
}

// Resolves the `var()` references of one custom property value. Returns null
// when the value is guaranteed-invalid, and returns the source text unchanged
// (comments included) when the value has no `var()`.
export function resolveCustomPropertyValue(
  text: string,
  lookup: (name: string) => string | null,
): string | null {
  var tokens = tokenizeCss(text);
  if (!hasVarFunction(tokens)) return text;
  var resolved = substituteTokens(tokens, lookup, 0);
  if (resolved === null) return null;
  return serializeCssTokens(trimTokens(resolved));
}
