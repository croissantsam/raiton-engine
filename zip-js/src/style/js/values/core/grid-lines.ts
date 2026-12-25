import {
  MATH_INTEGER,
  canonicalIdent,
  isCustomIdent,
  mathInteger,
  splitGridTokens,
  stripComments,
  unescapedIdent,
} from './grid-tokens';

export function parseGridLine(text: string): string | null {
  var tokens = splitGridTokens(text.trim());
  if (tokens.length === 0) return null;
  var span = false;
  var spanIndex = -1;
  var auto = false;
  var integer: string | null = null;
  var literalInteger: number | null = null;
  var math = false;
  var ident: string | null = null;
  for (var index = 0; index < tokens.length; index++) {
    var token = tokens[index]!;
    var lower = token.toLowerCase();
    if (lower === 'auto') {
      if (auto) return null;
      auto = true;
      continue;
    }
    if (lower === 'span') {
      if (span) return null;
      span = true;
      spanIndex = index;
      continue;
    }
    if (/^[+-]?[0-9]+$/.test(token)) {
      if (integer !== null) return null;
      var whole = parseInt(token, 10);
      if (whole === 0) return null;
      literalInteger = whole;
      integer = String(whole);
      continue;
    }
    if (MATH_INTEGER.test(token)) {
      var evaluated = mathInteger(token);
      if (evaluated === null || integer !== null) return null;
      integer = evaluated;
      math = true;
      continue;
    }
    if (isCustomIdent(token)) {
      if (ident !== null) return null;
      ident = canonicalIdent(token);
      continue;
    }
    return null;
  }
  if (auto) {
    if (span || integer !== null || ident !== null || tokens.length !== 1) return null;
    return 'auto';
  }
  if (span) {
    if (integer === null && ident === null) return null;
    if (!math && literalInteger !== null && literalInteger < 0) return null;
    if (integer !== null && ident !== null && spanIndex !== 0 && spanIndex !== tokens.length - 1) {
      return null;
    }
    var parts = ['span'];
    if (integer !== null && !(integer === '1' && ident !== null)) parts.push(integer);
    if (ident !== null) parts.push(ident);
    return parts.join(' ');
  }
  if (ident !== null) {
    if (integer === null) return ident;
    return integer + ' ' + ident;
  }
  if (integer !== null) return integer;
  return null;
}

export function isSingleIdent(line: string): boolean {
  return isCustomIdent(line);
}

export function impliedEnd(line: string): string {
  return isSingleIdent(line) ? line : 'auto';
}

export function parseGridAutoFlow(text: string): string | null {
  var tokens = splitGridTokens(stripComments(text).trim().toLowerCase());
  if (tokens.length === 0 || tokens.length > 2) return null;
  var row = false;
  var column = false;
  var dense = false;
  for (var index = 0; index < tokens.length; index++) {
    var token = tokens[index]!;
    if (token === 'row') {
      if (row || column) return null;
      row = true;
    } else if (token === 'column') {
      if (row || column) return null;
      column = true;
    } else if (token === 'dense') {
      if (dense) return null;
      dense = true;
    } else {
      return null;
    }
  }
  if (column && dense) return 'column dense';
  if (column) return 'column';
  if (dense) return 'dense';
  return 'row';
}

export function parseAreaCells(content: string): string[] | null {
  var cells = content.trim().split(/\s+/);
  if (cells.length === 0 || cells[0] === '') return null;
  var row: string[] = [];
  for (var cellIndex = 0; cellIndex < cells.length; cellIndex++) {
    var cell = cells[cellIndex]!;
    if (/^\.+$/.test(cell)) {
      row.push('.');
      continue;
    }
    var plain = unescapedIdent(cell);
    if (!/^[-_A-Za-z0-9\u0080-\uFFFF]+$/.test(plain)) return null;
    row.push(cell);
  }
  return row;
}

export function parseGridAreas(text: string): string | null {
  var source = stripComments(text).trim();
  if (source.toLowerCase() === 'none') return 'none';
  var rows: string[][] = [];
  var index = 0;
  while (index < source.length) {
    while (index < source.length && /\s/.test(source.charAt(index))) index++;
    if (index >= source.length) break;
    var quote = source.charAt(index);
    if (quote !== '"' && quote !== "'") return null;
    index++;
    var content = '';
    var closed = false;
    while (index < source.length) {
      var ch = source.charAt(index);
      if (ch === '\\' && index + 1 < source.length) {
        content += ch + source.charAt(index + 1);
        index += 2;
        continue;
      }
      if (ch === quote) {
        closed = true;
        index++;
        break;
      }
      content += ch;
      index++;
    }
    if (!closed) return null;
    if (index < source.length && !/\s/.test(source.charAt(index))) return null;
    var row = parseAreaCells(content);
    if (row === null) return null;
    if (rows.length > 0 && rows[0]!.length !== row.length) return null;
    rows.push(row);
  }
  if (rows.length === 0) return null;
  return rows
    .map(function (row: string[]): string {
      return '"' + row.join(' ') + '"';
    })
    .join(' ');
}
