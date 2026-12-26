// Parsing and serialization of CSS Navigation 1 `@location`, `@navigation`
// and the `:link-to()` selector argument.

var LOCATION_DESCRIPTORS: Record<string, boolean> = {
  pattern: true,
  protocol: true,
  hostname: true,
  port: true,
  pathname: true,
  search: true,
  hash: true,
  'base-url': true,
};

function isIdentChar(ch: string): boolean {
  return /[A-Za-z0-9_-]/.test(ch);
}

function decodeNullQuote(text: string): string | null {
  var trimmed = text.trim();
  if (trimmed.length < 2) return null;
  var quote = trimmed.charAt(0);
  if (quote !== '"' && quote !== "'") return null;
  if (trimmed.charAt(trimmed.length - 1) !== quote) return null;
  var body = trimmed.slice(1, -1);
  var out = '';
  for (var i = 0; i < body.length; i++) {
    var ch = body.charAt(i);
    if (ch !== '\\') {
      if (ch === quote) return null;
      out += ch;
      continue;
    }
    i++;
    if (i >= body.length) return null;
    out += body.charAt(i);
  }
  return out;
}

function quoteCssString(value: string): string {
  return '"' + value.replace(/\\/g, '\\\\').replace(/"/g, '\\"') + '"';
}

export function isDashedIdent(token: string): boolean {
  if (token.slice(0, 2) !== '--' || token.length < 3) return false;
  for (var i = 2; i < token.length; i++) {
    var ch = token.charAt(i);
    if (ch === '\\') {
      i++;
      if (i >= token.length) return false;
      continue;
    }
    if (!isIdentChar(ch)) return false;
  }
  return true;
}

function parseUrlFunction(text: string): string | null {
  var trimmed = text.trim();
  var open = trimmed.indexOf('(');
  if (open === -1 || trimmed.charAt(trimmed.length - 1) !== ')') return null;
  var name = trimmed.slice(0, open).toLowerCase();
  if (name !== 'url' && name !== 'url-pattern') return null;
  var inner = trimmed.slice(open + 1, -1).trim();
  if (inner === '') {
    if (name === 'url') return null;
    return 'url-pattern("")';
  }
  var first = inner.charAt(0);
  if (first === '"' || first === "'") {
    var decoded = decodeNullQuote(inner);
    if (decoded === null) return null;
    return name + '(' + quoteCssString(decoded) + ')';
  }
  if (name !== 'url') return null;
  if (/[\s"'()]/.test(inner)) return null;
  return 'url(' + quoteCssString(inner) + ')';
}

export function canonicalLocationValue(text: string): string | null {
  var trimmed = text.trim();
  if (trimmed === '') return null;
  if (trimmed.slice(0, 2) === '--') return isDashedIdent(trimmed) ? trimmed : null;
  return parseUrlFunction(trimmed);
}

function skipSpaces(text: string, pos: number): number {
  while (pos < text.length && /\s/.test(text.charAt(pos))) pos++;
  return pos;
}

function readWord(text: string, pos: number): { word: string; next: number } {
  var end = pos;
  while (end < text.length && /[A-Za-z-]/.test(text.charAt(end))) end++;
  return { word: text.slice(pos, end), next: end };
}

function readLocationPrefix(text: string, start: number): { value: string; next: number } | null {
  var pos = skipSpaces(text, start);
  if (pos >= text.length) return null;
  if (text.slice(pos, pos + 2) === '--') {
    var end = pos;
    while (end < text.length && !/\s/.test(text.charAt(end))) end++;
    var ident = canonicalLocationValue(text.slice(pos, end));
    if (ident === null) return null;
    return { value: ident, next: end };
  }
  var functionStart = pos;
  while (pos < text.length && /[A-Za-z-]/.test(text.charAt(pos))) pos++;
  if (pos === functionStart) return null;
  pos = skipSpaces(text, pos);
  var open = readParenthesized(text, pos);
  if (open === null) return null;
  var value = canonicalLocationValue(text.slice(functionStart, open.next));
  if (value === null) return null;
  return { value: value, next: open.next };
}

function parseConditionInner(content: string): string | null {
  var trimmed = content.trim();
  var colon = trimmed.indexOf(':');
  if (colon === -1) return null;
  var key = trimmed.slice(0, colon).trim().toLowerCase();
  var rest = trimmed.slice(colon + 1).trim();
  if (rest === '') return null;
  if (key === 'at' || key === 'from') {
    var value = canonicalLocationValue(rest);
    return value === null ? null : '(' + key + ': ' + value + ')';
  }
  if (key !== 'between') return null;
  var firstRead = readLocationPrefix(rest, 0);
  if (firstRead === null) return null;
  var pos = skipSpaces(rest, firstRead.next);
  var andWord = readWord(rest, pos);
  if (andWord.word.toLowerCase() !== 'and' || andWord.word === '') return null;
  pos = skipSpaces(rest, andWord.next);
  var secondRead = readLocationPrefix(rest, pos);
  if (secondRead === null || skipSpaces(rest, secondRead.next) !== rest.length) return null;
  return '(between: ' + firstRead.value + ' and ' + secondRead.value + ')';
}

function readParenthesized(text: string, start: number): { content: string; next: number } | null {
  if (text.charAt(start) !== '(') return null;
  var depth = 0;
  var quote = '';
  for (var i = start; i < text.length; i++) {
    var ch = text.charAt(i);
    if (quote !== '') {
      if (ch === '\\') {
        i++;
        continue;
      }
      if (ch === quote) quote = '';
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      continue;
    }
    if (ch === '\\') {
      i++;
      continue;
    }
    if (ch === '(') depth++;
    else if (ch === ')') {
      depth--;
      if (depth === 0) return { content: text.slice(start + 1, i), next: i + 1 };
    }
  }
  return null;
}

function parseNavigationExpression(text: string): string | null {
  var trimmed = text.trim();
  if (trimmed === '' || trimmed.charAt(0) !== '(') return null;
  var outer = readParenthesized(trimmed, 0);
  if (outer === null || skipSpaces(trimmed, outer.next) !== trimmed.length) return null;
  var inner = outer.content.trim();
  if (inner === '') return null;
  if (inner.charAt(0) === '(') {
    var conditions: string[] = [];
    var pos = 0;
    while (pos < inner.length) {
      pos = skipSpaces(inner, pos);
      var part = readParenthesized(inner, pos);
      if (part === null) return null;
      var condition = parseConditionInner(part.content);
      if (condition === null) return null;
      conditions.push(condition);
      pos = skipSpaces(inner, part.next);
      if (pos >= inner.length) break;
      var orWord = readWord(inner, pos);
      if (orWord.word.toLowerCase() !== 'or' || orWord.word === '') return null;
      pos = skipSpaces(inner, orWord.next);
      if (pos >= inner.length) return null;
    }
    if (conditions.length < 2) return null;
    return '(' + conditions.join(' or ') + ')';
  }
  return parseConditionInner(inner);
}

export function validLocationPrelude(prelude: string): boolean {
  var trimmed = prelude.trim();
  var match = /^@location(?![A-Za-z0-9_-])/i.exec(trimmed);
  if (match === null) return false;
  var rest = trimmed.slice(match[0].length).trim();
  return isDashedIdent(rest);
}

export function validNavigationPrelude(prelude: string): boolean {
  var trimmed = prelude.trim();
  var match = /^@navigation(?![A-Za-z0-9_-])/i.exec(trimmed);
  if (match === null) return false;
  return parseNavigationExpression(trimmed.slice(match[0].length)) !== null;
}

function splitDescriptors(body: string): string[] | null {
  var parts: string[] = [];
  var current = '';
  var quote = '';
  var depth = 0;
  for (var i = 0; i < body.length; i++) {
    var ch = body.charAt(i);
    if (quote !== '') {
      current += ch;
      if (ch === '\\') {
        i++;
        if (i < body.length) current += body.charAt(i);
      } else if (ch === quote) quote = '';
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      current += ch;
      continue;
    }
    if (ch === '(') depth++;
    else if (ch === ')') depth = Math.max(0, depth - 1);
    if (depth === 0 && ch === ';') {
      parts.push(current.trim());
      current = '';
      continue;
    }
    current += ch;
  }
  if (quote !== '' || depth !== 0) return null;
  if (current.trim() !== '') parts.push(current.trim());
  return parts;
}

export function canonicalLocationRule(
  prelude: string,
  body: string,
): { prelude: string; cssText: string } | null {
  if (!validLocationPrelude(prelude)) return null;
  var nameMatch = /^@location\b/i.exec(prelude.trim());
  var name = prelude
    .trim()
    .slice(nameMatch === null ? 0 : nameMatch[0].length)
    .trim();
  var descriptorParts = splitDescriptors(body);
  if (descriptorParts === null) return null;
  var descriptorTexts: string[] = [];
  for (var i = 0; i < descriptorParts.length; i++) {
    var part = descriptorParts[i]!;
    var colon = part.indexOf(':');
    if (colon === -1) return null;
    var key = part.slice(0, colon).trim().toLowerCase();
    var value = part.slice(colon + 1).trim();
    if (LOCATION_DESCRIPTORS[key] !== true) return null;
    if (key === 'pattern') {
      var parsedPattern = parseUrlFunction(value);
      if (parsedPattern === null || parsedPattern.slice(0, 11).toLowerCase() !== 'url-pattern') {
        return null;
      }
      descriptorTexts.push('pattern: ' + parsedPattern);
    } else {
      var decoded = decodeNullQuote(value);
      if (decoded === null) return null;
      descriptorTexts.push(key + ': ' + quoteCssString(decoded));
    }
  }
  var header = '@location ' + name;
  if (descriptorTexts.length === 0) {
    return { prelude: header, cssText: header + ' { }' };
  }
  return { prelude: header, cssText: header + ' { ' + descriptorTexts.join('; ') + '; }' };
}

export function canonicalNavigationRule(
  prelude: string,
  body: string,
): { prelude: string; cssText: string } | null {
  if (!validNavigationPrelude(prelude)) return null;
  var trimmed = prelude.trim();
  var match = /^@navigation\b/i.exec(trimmed);
  var expression = parseNavigationExpression(trimmed.slice(match === null ? 0 : match[0].length));
  if (expression === null) return null;
  var header = '@navigation ' + expression;
  if (body.trim() === '') return { prelude: header, cssText: header + ' {\n}' };
  return { prelude: header, cssText: header + ' {' + body + '}' };
}
