// Attribute grammars and errors of the SVG list bindings.

import { host as zipHost } from 'zip:host';
import type { TransformPart } from './list-types';

export var formatNumber = function (value: number): string {
  return zipHost.__zipSvgFormatNumber(value) as string;
};
export var parseNumber = function (text: unknown): number | null {
  return zipHost.__zipSvgParseNumber(text) as number | null;
};

export function domError(name: string, message: string): DOMException {
  return new globalThis.DOMException(message, name);
}
export function throwReadOnly(): void {
  throw domError('NoModificationAllowedError', 'The list is read only.');
}
export function throwIndex(): void {
  throw domError('IndexSizeError', 'The index is outside the list.');
}
export function toIndex(value: unknown): number {
  var number = Number(value);
  if (!Number.isFinite(number) || number === 0) return 0;
  return Math.trunc(number);
}

// ----- Attribute grammars ----------------------------------------------

export function tokens(raw: unknown): string[] {
  if (raw === null || raw === undefined) return [];
  var text = String(raw).replace(/^[\t\n\f\r ]+|[\t\n\f\r ]+$/g, '');
  if (text === '') return [];
  return text.split(/[\s,]+/);
}

export function parseNumberList(raw: unknown): number[] {
  var parts = tokens(raw);
  var values: number[] = [];
  for (var index = 0; index < parts.length; index++) {
    var value = parseNumber(parts[index]!);
    if (value === null) return [];
    values.push(value);
  }
  return values;
}

export function parseLengthList(raw: unknown): SVGLength[] {
  var parts = tokens(raw);
  var values: SVGLength[] = [];
  for (var index = 0; index < parts.length; index++) {
    var value = zipHost.__zipSvgParseLength(parts[index]!);
    if (value === null) return [];
    values.push(value as SVGLength);
  }
  return values;
}

export function parseStringList(raw: unknown, attr?: string): string[] {
  if (attr === 'systemLanguage') {
    if (raw === null || raw === undefined) return [];
    return String(raw)
      .split(',')
      .map(function (part: string): string {
        return part.replace(/^[\t\n\f\r ]+|[\t\n\f\r ]+$/g, '');
      });
  }
  return tokens(raw);
}

export function parsePointList(raw: unknown): Array<{ x: number; y: number }> {
  if (raw === null || raw === undefined) return [];
  var text = String(raw);
  var numbers: number[] = [];
  var index = 0;
  var length = text.length;
  var lastWasNumber = false;
  var NUMBER = /^[+-]?(?:\d+(?:\.\d+)?|\.\d+)(?:[eE][+-]?\d+)?/;
  while (index < length) {
    while (index < length && /[\t\n\f\r ]/.test(text[index]!)) index++;
    if (index >= length) break;
    if (text[index] === ',') {
      if (!lastWasNumber) return [];
      index++;
      lastWasNumber = false;
      while (index < length && /[\t\n\f\r ]/.test(text[index]!)) index++;
      if (index >= length) break;
    }
    var match = NUMBER.exec(text.slice(index));
    if (match === null) return [];
    var number = Number(match[0]);
    if (!Number.isFinite(number)) return [];
    numbers.push(number);
    index += match[0].length;
    lastWasNumber = true;
  }
  if (numbers.length % 2 === 1) numbers.pop();
  var points: Array<{ x: number; y: number }> = [];
  for (var pair = 0; pair < numbers.length; pair += 2) {
    points.push({ x: numbers[pair]!, y: numbers[pair + 1]! });
  }
  return points;
}

export function parseTransformList(raw: unknown): TransformPart[] {
  if (raw === null || raw === undefined) return [];
  var text = String(raw);
  var index = 0;
  var length = text.length;
  var result: TransformPart[] = [];
  var NUMBER = /^[+-]?(?:\d+(?:\.\d+)?|\.\d+)(?:[eE][+-]?\d+)?/;
  function skipSpace() {
    while (index < length && /[\t\n\f\r ]/.test(text[index]!)) index++;
  }
  skipSpace();
  if (index >= length) return [];
  while (index < length) {
    var nameMatch = /^[a-zA-Z]+/.exec(text.slice(index));
    if (nameMatch === null) return [];
    var name = nameMatch[0]!;
    index += name.length;
    skipSpace();
    if (text[index] !== '(') return [];
    index++;
    var args: number[] = [];
    while (true) {
      skipSpace();
      if (index < length && text[index] === ')') {
        index++;
        break;
      }
      if (index < length && text[index] === ',') {
        index++;
        skipSpace();
        continue;
      }
      var numberMatch = NUMBER.exec(text.slice(index));
      if (numberMatch === null) return [];
      var number = Number(numberMatch[0]!);
      if (!Number.isFinite(number)) return [];
      args.push(number);
      index += numberMatch[0]!.length;
    }
    var parsed = transformFromFunction(name, args);
    if (parsed === null) return [];
    result.push(parsed);
    skipSpace();
    if (index < length && text[index] === ',') {
      index++;
      skipSpace();
      if (index >= length) return [];
    }
  }
  return result;
}

export function transformFromFunction(name: string, args: number[]): TransformPart | null {
  if (name === 'matrix') {
    if (args.length !== 6) return null;
    return {
      type: 1,
      angle: 0,
      a: args[0]!,
      b: args[1]!,
      c: args[2]!,
      d: args[3]!,
      e: args[4]!,
      f: args[5]!,
    };
  }
  if (name === 'translate') {
    if (args.length !== 1 && args.length !== 2) return null;
    var tx = args[0]!,
      ty = args.length === 2 ? args[1]! : 0;
    return { type: 2, angle: 0, a: 1, b: 0, c: 0, d: 1, e: tx, f: ty };
  }
  if (name === 'scale') {
    if (args.length !== 1 && args.length !== 2) return null;
    var sx = args[0]!,
      sy = args.length === 2 ? args[1]! : sx;
    return { type: 3, angle: 0, a: sx, b: 0, c: 0, d: sy, e: 0, f: 0 };
  }
  if (name === 'rotate') {
    if (args.length !== 1 && args.length !== 3) return null;
    var angle = args[0]!;
    var cx = args.length === 3 ? args[1]! : 0;
    var cy = args.length === 3 ? args[2]! : 0;
    var radians = (angle * Math.PI) / 180;
    var cos = Math.cos(radians),
      sin = Math.sin(radians);
    return {
      type: 4,
      angle: angle,
      a: cos,
      b: sin,
      c: -sin,
      d: cos,
      e: cx - cos * cx + sin * cy,
      f: cy - sin * cx - cos * cy,
    };
  }
  if (name === 'skewX') {
    if (args.length !== 1) return null;
    return {
      type: 5,
      angle: args[0]!,
      a: 1,
      b: 0,
      c: Math.tan((args[0]! * Math.PI) / 180),
      d: 1,
      e: 0,
      f: 0,
    };
  }
  if (name === 'skewY') {
    if (args.length !== 1) return null;
    return {
      type: 6,
      angle: args[0]!,
      a: 1,
      b: Math.tan((args[0]! * Math.PI) / 180),
      c: 0,
      d: 1,
      e: 0,
      f: 0,
    };
  }
  return null;
}
