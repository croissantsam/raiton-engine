import { fmtNum, normalizeLength } from './normalize-length';
import type { StyleCtx } from './state';
import { parseGridAreas, parseGridAutoFlow, parseGridLine } from './grid-lines';
import {
  MATH_INTEGER,
  TRACK_DEF,
  WIDE,
  balanced,
  isCustomIdent,
  splitGridTokens,
  splitTopLevel,
  stripComments,
} from './grid-tokens';

export function trackLength(token: string, mode: string, ctx: StyleCtx | null): string | null {
  var lower = token.toLowerCase();
  if (lower === 'auto' || lower === 'min-content' || lower === 'max-content') return lower;
  var fr = /^([+-]?(?:[0-9]+(?:\.[0-9]+)?|\.[0-9]+))fr$/i.exec(token);
  if (fr !== null) {
    var flex = Number(fr[1]!);
    if (!isFinite(flex) || flex < 0) return null;
    return fmtNum(flex) + 'fr';
  }
  return normalizeLength(TRACK_DEF, token, mode, ctx);
}

export function parseTrackBreadth(
  token: string,
  inflexible: boolean,
  mode: string,
  ctx: StyleCtx | null,
): string | null {
  var lower = token.toLowerCase();
  if (inflexible && /fr$/i.test(lower)) return null;
  return trackLength(token, mode, ctx);
}

export function parseTrackSize(token: string, mode: string, ctx: StyleCtx | null): string | null {
  var lower = token.toLowerCase();
  if (lower.slice(0, 7) === 'minmax(') {
    if (token.charAt(token.length - 1) !== ')' || !balanced(token)) return null;
    var inner = token.slice(7, -1);
    var args = splitTopLevel(inner, ',');
    if (args.length !== 2) return null;
    var min = parseTrackBreadth(args[0]!, true, mode, ctx);
    if (min === null) return null;
    var max = parseTrackBreadth(args[1]!, false, mode, ctx);
    if (max === null) return null;
    return 'minmax(' + min + ', ' + max + ')';
  }
  if (lower.slice(0, 12) === 'fit-content(') {
    if (token.charAt(token.length - 1) !== ')' || !balanced(token)) return null;
    var inside = token.slice(12, -1).trim();
    if (splitTopLevel(inside, ',').length !== 1) return null;
    if (inside === '' || splitGridTokens(inside).length !== 1) return null;
    var length = normalizeLength(TRACK_DEF, inside, mode, ctx);
    if (length === null) return null;
    return 'fit-content(' + length + ')';
  }
  return trackLength(token, mode, ctx);
}

export function isLengthPercentage(token: string): boolean {
  return normalizeLength(TRACK_DEF, token, 'specified', null) !== null;
}

export function isFixedBreadth(token: string): boolean {
  return isLengthPercentage(token);
}

export function isInflexibleBreadth(token: string): boolean {
  var lower = token.toLowerCase();
  if (lower === 'auto' || lower === 'min-content' || lower === 'max-content') return true;
  return isLengthPercentage(token);
}

export function isTrackBreadth(token: string): boolean {
  var lower = token.toLowerCase();
  if (lower === 'auto' || lower === 'min-content' || lower === 'max-content') return true;
  if (/^[+-]?(?:[0-9]+(?:\.[0-9]+)?|\.[0-9]+)fr$/i.test(token)) {
    var flex = Number(token.slice(0, -2));
    return isFinite(flex) && flex >= 0;
  }
  return isLengthPercentage(token);
}

export function isFixedSize(token: string): boolean {
  var lower = token.toLowerCase();
  if (lower.slice(0, 12) === 'fit-content(') return false;
  if (lower.slice(0, 7) === 'minmax(') {
    if (token.charAt(token.length - 1) !== ')' || !balanced(token)) return false;
    var args = splitTopLevel(token.slice(7, -1), ',');
    if (args.length !== 2) return false;
    var first = args[0]!.trim();
    var second = args[1]!.trim();
    return (
      (isFixedBreadth(first) && isTrackBreadth(second)) ||
      (isInflexibleBreadth(first) && isFixedBreadth(second))
    );
  }
  return isFixedBreadth(token);
}

interface TrackItem {
  kind: 'line' | 'size' | 'repeat';
  text: string;
  fixed: boolean;
  autoOk: boolean;
  autoRepeat?: boolean;
  allFixed?: boolean;
}

export function isIntrinsicSize(token: string): boolean {
  var lower = token.toLowerCase();
  if (lower === 'auto' || lower === 'min-content' || lower === 'max-content') return true;
  if (lower.slice(0, 7) === 'minmax(') return true;
  return lower.slice(0, 12) === 'fit-content(';
}

export function parseTrackSequence(
  text: string,
  mode: string,
  ctx: StyleCtx | null,
  allowRepeat: boolean,
): TrackItem[] | null {
  var tokens = splitGridTokens(stripComments(text).trim());
  if (tokens.length === 0) return null;
  var items: TrackItem[] = [];
  var justSawLine = false;
  var trackCount = 0;
  for (var index = 0; index < tokens.length; index++) {
    var token = tokens[index]!;
    if (token.charAt(0) === '[') {
      if (token.charAt(token.length - 1) !== ']') return null;
      if (justSawLine) return null;
      var names = splitGridTokens(token.slice(1, -1));
      var canonicalNames: string[] = [];
      for (var nameIndex = 0; nameIndex < names.length; nameIndex++) {
        if (!isCustomIdent(names[nameIndex]!)) return null;
        canonicalNames.push(names[nameIndex]!);
      }
      items.push({
        kind: 'line',
        text: canonicalNames.length === 0 ? '' : '[' + canonicalNames.join(' ') + ']',
        fixed: false,
        autoOk: false,
      });
      justSawLine = true;
      continue;
    }
    justSawLine = false;
    var lower = token.toLowerCase();
    if (lower.slice(0, 7) === 'repeat(') {
      if (!allowRepeat) return null;
      if (token.charAt(token.length - 1) !== ')' || !balanced(token)) return null;
      var args = splitTopLevel(token.slice(7, -1), ',');
      if (args.length !== 2) return null;
      var countText = args[0]!.trim();
      var countLower = countText.toLowerCase();
      var autoRepeat = countLower === 'auto-fill' || countLower === 'auto-fit';
      var count = '';
      if (autoRepeat) {
        count = countLower;
      } else {
        if (!/^[+]?[0-9]+$/.test(countText)) return null;
        var amount = parseInt(countText, 10);
        if (!isFinite(amount) || amount < 1) return null;
        count = String(amount);
      }
      var inner = parseTrackSequence(args[1]!, mode, ctx, false);
      if (inner === null) return null;
      var sizesInside = 0;
      var allFixed = true;
      var allAutoOk = true;
      var innerParts: string[] = [];
      for (var innerIndex = 0; innerIndex < inner.length; innerIndex++) {
        var innerItem = inner[innerIndex]!;
        if (innerItem.kind === 'size') {
          sizesInside++;
          if (!innerItem.fixed) allFixed = false;
          if (!innerItem.autoOk) allAutoOk = false;
        }
        if (innerItem.text !== '') innerParts.push(innerItem.text);
      }
      if (sizesInside === 0 || innerParts.length === 0) return null;
      if (autoRepeat && !allAutoOk) return null;
      items.push({
        kind: 'repeat',
        text: 'repeat(' + count + ', ' + innerParts.join(' ') + ')',
        fixed: allFixed,
        autoOk: allAutoOk,
        autoRepeat: autoRepeat,
        allFixed: allFixed,
      });
      trackCount++;
      continue;
    }
    var size = parseTrackSize(token, mode, ctx);
    if (size === null) return null;
    items.push({
      kind: 'size',
      text: size,
      fixed: isFixedSize(token),
      autoOk: isFixedSize(token) || isIntrinsicSize(token),
    });
    trackCount++;
  }
  if (trackCount === 0) return null;
  return items;
}

export function parseTrackTemplate(
  text: string,
  mode: string,
  ctx: StyleCtx | null,
): string | null {
  var source = stripComments(text).trim();
  if (source.toLowerCase() === 'none') return 'none';
  var items = parseTrackSequence(source, mode, ctx, true);
  if (items === null) return null;
  var autoRepeats = 0;
  for (var index = 0; index < items.length; index++) {
    if (items[index]!.kind === 'repeat' && items[index]!.autoRepeat) autoRepeats++;
  }
  if (autoRepeats > 1) return null;
  if (autoRepeats === 1) {
    for (var check = 0; check < items.length; check++) {
      var item = items[check]!;
      if (item.kind === 'line') continue;
      if (item.kind === 'repeat' && item.autoRepeat) continue;
      if (!item.fixed) return null;
    }
  }
  var parts: string[] = [];
  for (var out = 0; out < items.length; out++) {
    if (items[out]!.text !== '') parts.push(items[out]!.text);
  }
  return parts.length === 0 ? null : parts.join(' ');
}

export function parseTrackList(text: string, mode: string, ctx: StyleCtx | null): string | null {
  var tokens = splitGridTokens(stripComments(text).trim());
  if (tokens.length === 0) return null;
  var sizes: string[] = [];
  for (var index = 0; index < tokens.length; index++) {
    var size = parseTrackSize(tokens[index]!, mode, ctx);
    if (size === null) return null;
    sizes.push(size);
  }
  return sizes.join(' ');
}

// Canonical specified value of a grid longhand. Returns null for an invalid
// value so the declaration or the stylesheet item is dropped.
export function prepareGridValue(name: string, text: string): string | null {
  var trimmed = stripComments(text).trim();
  var lower = trimmed.toLowerCase();
  if (lower === '') return null;
  if (WIDE.test(lower)) return lower;
  if (/var\(|env\(|attr\(/i.test(lower)) return trimmed;
  if (name === 'grid-auto-flow') return parseGridAutoFlow(trimmed);
  if (name === 'grid-template-areas') return parseGridAreas(trimmed);
  if (name === 'grid-auto-columns' || name === 'grid-auto-rows') {
    return parseTrackList(trimmed, 'specified', null);
  }
  if (name === 'grid-template-columns' || name === 'grid-template-rows') {
    var rowMath = parseTrackTemplate(trimmed, 'specified', null);
    if (rowMath !== null) return rowMath;
    if (/^(?:calc|min|max|clamp|round|mod|rem|abs|sign)\(/i.test(lower) && balanced(trimmed)) {
      return trimmed;
    }
    return null;
  }
  if (
    name === 'grid-row-start' ||
    name === 'grid-row-end' ||
    name === 'grid-column-start' ||
    name === 'grid-column-end'
  ) {
    return parseGridLine(trimmed);
  }
  return null;
}

export function lineNamesFromToken(token: string): string[] | null {
  if (token.charAt(0) !== '[' || token.charAt(token.length - 1) !== ']') return null;
  var names = splitGridTokens(token.slice(1, -1));
  var result: string[] = [];
  for (var index = 0; index < names.length; index++) {
    if (!isCustomIdent(names[index]!)) return null;
    result.push(names[index]!);
  }
  return result;
}

export function isQuotedToken(token: string): boolean {
  if (token.length < 2) return false;
  var quote = token.charAt(0);
  return (quote === '"' || quote === "'") && token.charAt(token.length - 1) === quote;
}
