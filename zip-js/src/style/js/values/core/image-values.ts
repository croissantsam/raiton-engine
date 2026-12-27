// CSS Images parsing and computed values for object-fit, object-position,
// image-orientation and image-resolution.

import { fmtNum } from './normalize-length';
import { formatPositionForMode } from './shapes-values';
import { WIDE_KEYWORDS } from './declaration-grammars';
import type { StyleCtx } from './state';

function imageTokens(text: string): string[] {
  var trimmed = text.trim();
  if (trimmed === '') return [];
  return trimmed.split(/\s+/);
}

export function prepareImageDeclaration(name: string, text: string): string | null | undefined {
  var lower = text.toLowerCase();
  if (name === 'image-orientation') {
    if (WIDE_KEYWORDS[lower] === true) return lower;
    if (/var\(|env\(|attr\(/.test(lower)) return text;
    if (lower === 'from-image' || lower === 'none') return lower;
    return null;
  }
  if (name === 'object-fit') {
    if (WIDE_KEYWORDS[lower] === true) return lower;
    if (/var\(|env\(|attr\(/.test(lower)) return text;
    var tokens = imageTokens(lower);
    if (tokens.length === 1) {
      var single = tokens[0]!;
      if (
        single === 'fill' ||
        single === 'none' ||
        single === 'contain' ||
        single === 'cover' ||
        single === 'scale-down'
      ) {
        return single;
      }
      return null;
    }
    if (tokens.length !== 2) return null;
    var first = tokens[0]!;
    var second = tokens[1]!;
    var box = '';
    if (first === 'contain' || first === 'cover') {
      if (second !== 'scale-down') return null;
      box = first;
    } else if (first === 'scale-down' && (second === 'contain' || second === 'cover')) {
      box = second;
    } else {
      return null;
    }
    return box === 'contain' ? 'scale-down' : 'cover scale-down';
  }
  if (name === 'image-resolution') {
    if (WIDE_KEYWORDS[lower] === true) return lower;
    if (/var\(|env\(|attr\(/.test(lower)) return text;
    var resolutionTokens = imageTokens(text);
    if (resolutionTokens.length === 0 || resolutionTokens.length > 3) return null;
    var fromImage = '';
    var snap = '';
    var resolution = '';
    var snapIndex = -1;
    for (var index = 0; index < resolutionTokens.length; index++) {
      var token = resolutionTokens[index]!.toLowerCase();
      if (token === 'from-image') {
        if (fromImage !== '') return null;
        fromImage = token;
        continue;
      }
      if (token === 'snap') {
        if (snap !== '') return null;
        snap = token;
        snapIndex = index;
        continue;
      }
      var match = /^([+]?(?:\d+(?:\.\d+)?|\.\d+))(dpi|dpcm|dppx)$/.exec(token);
      if (match === null || resolution !== '') return null;
      var number = Number(match[1]);
      if (!isFinite(number) || number < 0) return null;
      resolution = fmtNum(number) + match[2]!;
    }
    if (fromImage === '' && resolution === '') return null;
    if (snapIndex > 0 && snapIndex < resolutionTokens.length - 1) return null;
    var parts: string[] = [];
    if (fromImage !== '') parts.push(fromImage);
    if (resolution !== '') parts.push(resolution);
    if (snap !== '') parts.push(snap);
    return parts.join(' ');
  }
  if (name === 'object-position') {
    if (WIDE_KEYWORDS[lower] === true) return lower;
    return formatPositionForMode(text, 'specified', { fontSize: 16 }, null);
  }
  return undefined;
}

export function computeImageValue(
  name: string,
  value: string,
  ctx: StyleCtx,
  element: Element | null,
): string | null {
  if (name === 'object-position') return formatPositionForMode(value, 'computed', ctx, element);
  return null;
}
