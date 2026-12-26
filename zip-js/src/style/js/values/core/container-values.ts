// Parsing and serialization of `container-name`, `container-type` and the
// `container` shorthand.

var WIDE = /^(?:inherit|initial|unset|revert|revert-layer)$/;
var RESERVED_NAMES: Record<string, boolean> = {
  initial: true,
  inherit: true,
  unset: true,
  revert: true,
  'revert-layer': true,
  default: true,
  none: true,
  and: true,
  or: true,
  not: true,
};
var CONTAINER_TYPES: Record<string, boolean> = {
  normal: true,
  'inline-size': true,
  size: true,
  'scroll-state': true,
};

function hexValue(text: string, start: number, length: number): number {
  return parseInt(text.slice(start, start + length), 16);
}

function readEscape(text: string, index: number): { value: string; next: number } | null {
  if (index + 1 >= text.length) return null;
  var ch = text.charAt(index + 1);
  if (ch === '\n' || ch === '\r' || ch === '\f') return null;
  if (/[0-9A-Fa-f]/.test(ch)) {
    var end = index + 1;
    while (end < text.length && end < index + 7 && /[0-9A-Fa-f]/.test(text.charAt(end))) end++;
    var code = hexValue(text, index + 1, end - index - 1);
    var next = end;
    if (next < text.length && /[ \t\n\r\f]/.test(text.charAt(next))) {
      if (text.charAt(next) === '\r' && text.charAt(next + 1) === '\n') next++;
      next++;
    }
    if (code === 0 || code > 0x10ffff) return { value: '\uFFFD', next: next };
    return { value: String.fromCodePoint(code), next: next };
  }
  return { value: ch, next: index + 2 };
}

function decodeIdent(token: string): string | null {
  var out = '';
  var index = 0;
  while (index < token.length) {
    var ch = token.charAt(index);
    if (ch === '\\') {
      var escaped = readEscape(token, index);
      if (escaped === null) return null;
      out += escaped.value;
      index = escaped.next;
      continue;
    }
    if (/[\s,()\/#'"\[\]{};!<>@=]/.test(ch)) return null;
    out += ch;
    index++;
  }
  return out;
}

function isIdentToken(token: string): boolean {
  if (token === '') return false;
  var index = 0;
  var first = token.charAt(0);
  if (first === '-') {
    if (token.length === 1) return false;
    var second = token.charAt(1);
    if (second !== '-' && !/[A-Za-z_\\]/.test(second) && second.charCodeAt(0) < 0x80) return false;
    index = 1;
  } else if (!/[A-Za-z_\\]/.test(first) && first.charCodeAt(0) < 0x80) {
    return false;
  }
  while (index < token.length) {
    var ch = token.charAt(index);
    if (ch === '\\') {
      var escaped = readEscape(token, index);
      if (escaped === null) return false;
      index = escaped.next;
      continue;
    }
    if (!/[A-Za-z0-9_-]/.test(ch) && ch.charCodeAt(0) < 0x80) return false;
    index++;
  }
  return true;
}

function splitTokens(text: string): string[] | null {
  var tokens: string[] = [];
  var current = '';
  var index = 0;
  while (index < text.length) {
    var ch = text.charAt(index);
    if (/[ \t\n\r\f]/.test(ch)) {
      if (current !== '') {
        tokens.push(current);
        current = '';
      }
      index++;
      continue;
    }
    current += ch;
    if (ch === '\\') {
      var escaped = readEscape(text, index);
      if (escaped === null) return null;
      current += text.slice(index + 1, escaped.next);
      index = escaped.next;
      continue;
    }
    index++;
  }
  if (current !== '') tokens.push(current);
  return tokens;
}

function parseNameList(text: string, allowWide: boolean): string | null {
  var trimmed = text.trim();
  if (trimmed === '') return null;
  var lowerWhole = trimmed.toLowerCase();
  if (allowWide && WIDE.test(lowerWhole)) return lowerWhole;
  var tokens = splitTokens(trimmed);
  if (tokens === null || tokens.length === 0) return null;
  var out: string[] = [];
  for (var index = 0; index < tokens.length; index++) {
    var token = tokens[index]!;
    if (!isIdentToken(token)) return null;
    var decoded = decodeIdent(token);
    if (decoded === null) return null;
    var lower = decoded.toLowerCase();
    if (tokens.length === 1 && lower === 'none' && token.toLowerCase() === 'none') {
      return 'none';
    }
    if (RESERVED_NAMES[lower] === true) return null;
    if (WIDE.test(lower)) return null;
    out.push(token);
  }
  return out.join(' ');
}

export function prepareQueryContainerName(text: string): string | null {
  var trimmed = text.trim();
  if (trimmed === '') return null;
  var tokens = splitTokens(trimmed);
  if (tokens === null || tokens.length !== 1) return null;
  var token = tokens[0]!;
  if (!isIdentToken(token)) return null;
  var decoded = decodeIdent(token);
  if (decoded === null) return null;
  var lower = decoded.toLowerCase();
  if (lower === 'none' || RESERVED_NAMES[lower] === true || WIDE.test(lower)) return null;
  return token;
}

export function prepareContainerName(text: string): string | null {
  return parseNameList(text, true);
}

export function prepareContainerType(text: string): string | null {
  var trimmed = text.trim();
  if (trimmed === '') return null;
  var lower = trimmed.toLowerCase();
  if (WIDE.test(lower)) return lower;
  return CONTAINER_TYPES[lower] === true ? lower : null;
}

function topLevelSlash(text: string): number {
  var index = 0;
  while (index < text.length) {
    var ch = text.charAt(index);
    if (ch === '\\') {
      var escaped = readEscape(text, index);
      if (escaped === null) return -1;
      index = escaped.next;
      continue;
    }
    if (ch === '/') return index;
    index++;
  }
  return -1;
}

export function expandContainerShorthand(text: string): Array<[string, string]> | null {
  var trimmed = text.trim();
  if (trimmed === '') return null;
  var lower = trimmed.toLowerCase();
  if (WIDE.test(lower)) {
    return [
      ['container-name', lower],
      ['container-type', lower],
    ];
  }
  var slash = topLevelSlash(trimmed);
  var namePart = trimmed;
  var typePart = 'normal';
  if (slash !== -1) {
    namePart = trimmed.slice(0, slash).trim();
    typePart = trimmed.slice(slash + 1).trim();
    if (namePart === '' || typePart === '') return null;
    if (topLevelSlash(typePart) !== -1) return null;
    if (CONTAINER_TYPES[typePart.toLowerCase()] !== true) return null;
    if (typePart.toLowerCase() === 'normal') typePart = 'normal';
    else typePart = typePart.toLowerCase();
  }
  var name = parseNameList(namePart, false);
  if (name === null) return null;
  return [
    ['container-name', name],
    ['container-type', typePart],
  ];
}

export function containerShorthandValue(get: (longhand: string) => string): string {
  var name = get('container-name');
  var type = get('container-type');
  if (name === '' || type === '') return '';
  if (WIDE.test(name.toLowerCase()) && name.toLowerCase() === type.toLowerCase()) {
    return name.toLowerCase();
  }
  if (type.toLowerCase() === 'normal') return name;
  return name + ' / ' + type;
}

export function prepareContainerDeclaration(name: string, text: string): string | undefined {
  if (name === 'container-name') return prepareContainerName(text);
  if (name === 'container-type') return prepareContainerType(text);
  if (name === 'container') {
    var expansion = expandContainerShorthand(text);
    if (expansion === null) return null;
    var values: Record<string, string> = Object.create(null);
    for (var index = 0; index < expansion.length; index++) {
      values[expansion[index]![0]] = expansion[index]![1];
    }
    return containerShorthandValue(function (longhand) {
      return values[longhand] || '';
    });
  }
  return undefined;
}
