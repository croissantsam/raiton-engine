// Canonical text of a selector, parsed and serialized by the engine.
//
// The host parser returns the CSSOM form of a valid selector list, or null
// when the selector is invalid. Without the host function the text is kept
// unchanged, so a host without the parser still works.

import { host as zipHost } from 'zip:host';
import { canonicalLocationValue } from './navigation-rules';

function hostParser(): ((selector: string) => unknown) | null {
  var parse = (zipHost as unknown as { __zipParseSelector?: (selector: string) => unknown })
    .__zipParseSelector;
  return typeof parse === 'function' ? parse : null;
}

function canonicalRaw(text: string): string | null {
  var parse = hostParser();
  if (parse === null) return String(text);
  var result = parse(String(text));
  return typeof result === 'string' ? result : null;
}

// Splits a selector list on its top-level commas, ignoring commas inside
// strings, comments, parentheses and brackets.
export function splitSelectorText(text: string): string[] {
  var parts: string[] = [];
  var start = 0;
  var index = 0;
  var quote = '';
  var parens = 0;
  var brackets = 0;
  while (index < text.length) {
    var ch = text.charAt(index);
    if (quote !== '') {
      if (ch === '\\') {
        index += 2;
        continue;
      }
      if (ch === quote) quote = '';
      index++;
      continue;
    }
    if (ch === '/' && text.charAt(index + 1) === '*') {
      var close = text.indexOf('*/', index + 2);
      index = close === -1 ? text.length : close + 2;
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
    if (ch === '(') parens++;
    else if (ch === ')') parens = Math.max(0, parens - 1);
    else if (ch === '[') brackets++;
    else if (ch === ']') brackets = Math.max(0, brackets - 1);
    else if (ch === ',' && parens === 0 && brackets === 0) {
      parts.push(text.slice(start, index));
      start = index + 1;
    }
    index++;
  }
  parts.push(text.slice(start));
  return parts;
}

function isIdentStart(ch: string): boolean {
  if (ch === '') return false;
  var code = ch.charCodeAt(0);
  if (code >= 0x80) return true;
  return (
    (code >= 48 && code <= 57) ||
    (code >= 65 && code <= 90) ||
    (code >= 97 && code <= 122) ||
    ch === '_' ||
    ch === '-' ||
    ch === '\\'
  );
}

function startsWithCombinator(text: string): boolean {
  var ch = text.charAt(0);
  return ch === '>' || ch === '+' || ch === '~';
}

// Calls `visit` for every `&` that is not inside a string, comment or
// attribute block. Returns false when a `&` starts an invalid token sequence.
function scanAmpersands(text: string, visit: (index: number) => void): boolean {
  var index = 0;
  var quote = '';
  var parens = 0;
  var brackets = 0;
  while (index < text.length) {
    var ch = text.charAt(index);
    if (quote !== '') {
      if (ch === '\\') {
        index += 2;
        continue;
      }
      if (ch === quote) quote = '';
      index++;
      continue;
    }
    if (ch === '/' && text.charAt(index + 1) === '*') {
      var close = text.indexOf('*/', index + 2);
      index = close === -1 ? text.length : close + 2;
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
    if (ch === '(') parens++;
    else if (ch === ')') parens = Math.max(0, parens - 1);
    else if (ch === '[') brackets++;
    else if (ch === ']') brackets = Math.max(0, brackets - 1);
    else if (ch === '&' && brackets === 0) {
      var next = text.charAt(index + 1);
      if (isIdentStart(next) || next === '*' || next === '|') return false;
      visit(index);
    }
    index++;
  }
  void parens;
  return true;
}

export function selectorHasNesting(text: string): boolean {
  var found = false;
  if (
    !scanAmpersands(text, function () {
      found = true;
    })
  ) {
    return true;
  }
  return found;
}

// Replaces the nesting selector `&` with `replacement`. The replacement is
// plain text inserted outside strings, comments and attribute blocks.
export function replaceNesting(text: string, replacement: string): string {
  var out = '';
  var cursor = 0;
  scanAmpersands(text, function (index) {
    out += text.slice(cursor, index) + replacement;
    cursor = index + 1;
  });
  if (cursor === 0) return text;
  return out + text.slice(cursor);
}

function nestingPlaceholder(text: string): string {
  var name = '__zipnest';
  while (text.indexOf(name) !== -1) name += '_';
  return name;
}

function canonicalNestedPart(text: string, implicit: boolean): string | null {
  var trimmed = text.trim();
  if (trimmed === '') return null;
  var hasAmp = false;
  if (!scanAmpersands(trimmed, function () {})) return null;
  scanAmpersands(trimmed, function () {
    hasAmp = true;
  });
  var name = nestingPlaceholder(trimmed);
  var placeholder = '.' + name;
  var candidate: string;
  if (hasAmp) {
    var replaced = replaceNesting(trimmed, placeholder);
    candidate = startsWithCombinator(trimmed) ? placeholder + ' ' + replaced : replaced;
  } else if (implicit) {
    candidate = placeholder + ' ' + trimmed;
  } else {
    if (startsWithCombinator(trimmed)) {
      var relative = canonicalRaw(placeholder + ' ' + trimmed);
      if (relative !== null) {
        var stripped = relative.split(placeholder).join('&');
        if (stripped.indexOf('& ') === 0) stripped = stripped.slice(2);
        return stripped;
      }
    }
    return canonicalRaw(trimmed);
  }
  var canonical = canonicalRaw(candidate);
  if (canonical === null) return null;
  return canonical.split(placeholder).join('&');
}

// Canonical text of a top-level selector list. A `&` is kept as written;
// a plain selector without `&` is unchanged.
function canonicalLinkToSelector(text: string): string | null {
  var trimmed = text.trim();
  var match = /^:link-to\s*\(([\s\S]*)\)$/i.exec(trimmed);
  if (match === null) return null;
  var arg = canonicalLocationValue(match[1]!);
  if (arg === null) return null;
  return ':link-to(' + arg + ')';
}

export function canonicalSelector(text: string) {
  var parts = splitSelectorText(String(text));
  var hasLinkTo = false;
  for (var linkIndex = 0; linkIndex < parts.length; linkIndex++) {
    if (/:link-to\s*\(/i.test(parts[linkIndex]!)) hasLinkTo = true;
  }
  if (hasLinkTo) {
    var linkOut: string[] = [];
    for (var partIndex = 0; partIndex < parts.length; partIndex++) {
      var linkPart = parts[partIndex]!;
      if (/:link-to\s*\(/i.test(linkPart)) {
        var linkCanonical = canonicalLinkToSelector(linkPart);
        if (linkCanonical === null) return null;
        linkOut.push(linkCanonical);
      } else {
        var plainCanonical = canonicalRaw(linkPart);
        if (plainCanonical === null) return null;
        linkOut.push(plainCanonical);
      }
    }
    return linkOut.join(', ');
  }
  var anyAmp = false;
  for (var index = 0; index < parts.length; index++) {
    var found = false;
    scanAmpersands(parts[index]!, function () {
      found = true;
    });
    if (found) anyAmp = true;
  }
  if (!anyAmp) return canonicalRaw(String(text));
  var out: string[] = [];
  for (var partIndex = 0; partIndex < parts.length; partIndex++) {
    var canonicalPart = canonicalNestedPart(parts[partIndex]!, false);
    if (canonicalPart === null) return null;
    out.push(canonicalPart);
  }
  return out.join(', ');
}

// Canonical text of a nested style rule prelude. A complex selector without
// `&` gets the implicit `& ` prefix unless `implicit` is false.
export function canonicalNestedSelector(text: string, implicit = true) {
  var parts = splitSelectorText(String(text));
  if (parts.length === 0) return null;
  var out: string[] = [];
  for (var index = 0; index < parts.length; index++) {
    var canonicalPart = canonicalNestedPart(parts[index]!, implicit);
    if (canonicalPart === null) return null;
    out.push(canonicalPart);
  }
  return out.join(', ');
}
