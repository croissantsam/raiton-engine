import {
  lengthFromTokens,
  lengthUnitFactor,
  lengthValue,
  splitCommaList,
  trimTokens,
} from './css-tokens';
import type { CalcValue, CssLength, CssToken, TokenPosition, Viewport } from './types';
import { asciiLower } from './util';

export function mathValue(
  token: CssToken,
  viewport: Viewport,
  fontSize: number,
  rootFontSize: number,
): CssLength | CalcValue | null {
  if (token.kind !== 'function') return lengthValue(token, viewport, fontSize, rootFontSize);
  var name = token.name;
  if (name !== 'calc' && name !== 'min' && name !== 'max' && name !== 'clamp') {
    return null;
  }
  var view = viewport;
  var font = fontSize;
  var root = rootFontSize;
  var position: TokenPosition = { index: 0 };
  var tokens: CssToken[] = token.tokens ?? [];
  function skipWs(): void {
    while (position.index < tokens.length && tokens[position.index]!.kind === 'ws') {
      position.index++;
    }
  }
  function parseSum(): CalcValue | null {
    var left = parseProduct();
    if (left === null) return null;
    while (true) {
      skipWs();
      var current = tokens[position.index];
      if (
        current === undefined ||
        current.kind !== 'delim' ||
        (current.value !== '+' && current.value !== '-')
      ) {
        break;
      }
      position.index++;
      var right = parseProduct();
      if (right === null) return null;
      if ((left.unit === 'length') !== (right.unit === 'length')) return null;
      left = {
        value: current.value === '+' ? left.value + right.value : left.value - right.value,
        unit: left.unit,
      };
    }
    return left;
  }
  function parseProduct(): CalcValue | null {
    var left = parseUnary();
    if (left === null) return null;
    while (true) {
      skipWs();
      var current = tokens[position.index];
      if (
        current === undefined ||
        current.kind !== 'delim' ||
        (current.value !== '*' && current.value !== '/')
      ) {
        break;
      }
      position.index++;
      var right = parseUnary();
      if (right === null) return null;
      if (current.value === '*') {
        if (left.unit === 'number' && right.unit === 'number') {
          left = { value: left.value * right.value, unit: 'number' };
        } else if (left.unit === 'length' && right.unit === 'number') {
          left = { value: left.value * right.value, unit: 'length' };
        } else if (left.unit === 'number' && right.unit === 'length') {
          left = { value: left.value * right.value, unit: 'length' };
        } else {
          return null;
        }
      } else {
        if (right.value === 0) return null;
        if (right.unit !== 'number') return null;
        left = { value: left.value / right.value, unit: left.unit };
      }
    }
    return left;
  }
  function parseUnary(): CalcValue | null {
    skipWs();
    var current = tokens[position.index];
    if (
      current !== undefined &&
      current.kind === 'delim' &&
      (current.value === '+' || current.value === '-')
    ) {
      position.index++;
      var value = parseUnary();
      if (value === null) return null;
      if (current.value === '-') value = { value: -value.value, unit: value.unit };
      return value;
    }
    return parsePrimary();
  }
  function parsePrimary(): CalcValue | null {
    skipWs();
    var current = tokens[position.index];
    if (current === undefined) return null;
    position.index++;
    if (current.kind === 'number') {
      return { value: current.number!, unit: 'number' };
    }
    if (current.kind === 'dimension') {
      var factor = lengthUnitFactor(current.unit!, view, font, root);
      if (factor === null) return null;
      return { value: current.number! * factor, unit: 'length' };
    }
    if (current.kind === 'function') {
      var inner = mathValue(current, view, font, root);
      if (inner === null) return null;
      return { value: (inner as CssLength).px, unit: 'length' };
    }
    if (current.kind === 'block' && current.open === '(') {
      var saved = tokens;
      var savedPos = position.index;
      tokens = current.tokens ?? [];
      position.index = 0;
      var value = parseSum();
      skipWs();
      if (value === null || position.index < tokens.length) {
        tokens = saved;
        position.index = savedPos;
        return null;
      }
      tokens = saved;
      position.index = savedPos;
      return value;
    }
    if (current.kind === 'ident') {
      if (asciiLower(current.value!) === 'pi') {
        return { value: Math.PI, unit: 'number' };
      }
      if (asciiLower(current.value!) === 'e') {
        return { value: Math.E, unit: 'number' };
      }
    }
    return null;
  }
  if (name === 'calc') {
    var result = parseSum();
    skipWs();
    if (result === null || position.index < tokens.length) return null;
    if (result.unit === 'number') {
      if (result.value === 0) return { px: 0 };
      return null;
    }
    return { px: result.value };
  }
  // min(), max(), clamp(): comma-separated length arguments.
  var pieces = splitCommaList(tokens);
  var values: number[] = [];
  for (var index = 0; index < pieces.length; index++) {
    var piece = trimTokens(pieces[index]!);
    if (piece.length === 0) return null;
    var pieceValue = lengthFromTokens(piece, view);
    if (pieceValue === null) return null;
    values.push(pieceValue.px);
  }
  if (name === 'clamp') {
    if (values.length !== 3) return null;
    return { px: Math.max(values[0]!, Math.min(values[1]!, values[2]!)) };
  }
  if (values.length === 0) return null;
  if (name === 'min') return { px: Math.min.apply(null, values) };
  return { px: Math.max.apply(null, values) };
}

export function sourceSizeValue(tokens: CssToken[], viewport: Viewport): number | null {
  var trimmed = trimTokens(tokens);
  if (trimmed.length !== 1) return null;
  var token = trimmed[0]!;
  if (token.kind === 'dimension') {
    var value = lengthValue(token, viewport, 16, 16);
    if (value === null) return null;
    if (token.number! < 0) return null;
    return value.px;
  }
  if (token.kind === 'number') {
    if (token.number === 0) return 0;
    return null;
  }
  if (token.kind === 'function') {
    if (
      token.name !== 'calc' &&
      token.name !== 'min' &&
      token.name !== 'max' &&
      token.name !== 'clamp'
    ) {
      return null;
    }
    var math = mathValue(token, viewport, 16, 16);
    if (math === null) return null;
    return (math as CssLength).px;
  }
  return null;
}

// --- media conditions and media queries ---

export function anyValueValid(tokens: CssToken[]): boolean {
  for (var index = 0; index < tokens.length; index++) {
    var token = tokens[index]!;
    if (token.kind === 'close') return false;
    if (token.kind === 'function' || token.kind === 'block') {
      if (!anyValueValid(token.tokens!)) return false;
    }
  }
  return true;
}
