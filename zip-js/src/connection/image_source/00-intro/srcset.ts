import type { SrcsetCandidate } from './types';
import { isAsciiWhitespace } from './util';

// --- srcset ---

export function validInteger(text: string): boolean {
  if (text.length === 0) return false;
  for (var index = 0; index < text.length; index++) {
    var code = text.charCodeAt(index);
    if (code < 48 || code > 57) return false;
  }
  return true;
}

export function parseDescriptorNumber(text: string): number | null {
  if (!/^-?(?:\d+(?:\.\d+)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(text)) {
    return null;
  }
  var value = Number(text);
  if (!isFinite(value) && value !== Infinity) return null;
  return value;
}

export function parseSrcsetAttribute(input: unknown): SrcsetCandidate[] {
  var text = String(input);
  var length = text.length;
  var position = 0;
  var candidates: SrcsetCandidate[] = [];
  while (position < length) {
    while (position < length && (isAsciiWhitespace(text[position]) || text[position] === ',')) {
      position++;
    }
    if (position >= length) break;
    var start = position;
    while (position < length && !isAsciiWhitespace(text[position])) position++;
    var url = text.slice(start, position);
    var descriptors: string[] = [];
    if (url.endsWith(',')) {
      url = url.replace(/,+$/, '');
    } else {
      while (position < length && isAsciiWhitespace(text[position])) position++;
      var current = '';
      var state = 'in descriptor';
      while (true) {
        var c = position < length ? text[position] : null;
        if (state === 'in descriptor') {
          if (c === null) {
            if (current !== '') descriptors.push(current);
            break;
          }
          if (isAsciiWhitespace(c)) {
            if (current !== '') {
              descriptors.push(current);
              current = '';
              state = 'after descriptor';
            }
            position++;
          } else if (c === ',') {
            position++;
            if (current !== '') descriptors.push(current);
            break;
          } else if (c === '(') {
            current += c;
            state = 'in parens';
            position++;
          } else {
            current += c;
            position++;
          }
        } else if (state === 'in parens') {
          if (c === null) {
            descriptors.push(current);
            break;
          }
          current += c;
          if (c === ')') state = 'in descriptor';
          position++;
        } else {
          if (c === null) break;
          if (isAsciiWhitespace(c)) {
            position++;
          } else {
            state = 'in descriptor';
          }
        }
      }
    }
    var width: number | null = null;
    var density: number | null = null;
    var height: number | null = null;
    var error = false;
    for (var index = 0; index < descriptors.length && !error; index++) {
      var descriptor = descriptors[index]!;
      var last = descriptor[descriptor.length - 1]!;
      var head = descriptor.slice(0, -1);
      if (last === 'w') {
        if (!validInteger(head)) {
          error = true;
          break;
        }
        var value = parseInt(head, 10);
        if (value === 0) {
          error = true;
          break;
        }
        if (width !== null || density !== null) {
          error = true;
          break;
        }
        width = value;
      } else if (last === 'x') {
        var number = parseDescriptorNumber(head);
        if (number === null || number < 0) {
          error = true;
          break;
        }
        if (width !== null || density !== null || height !== null) {
          error = true;
          break;
        }
        density = number;
      } else if (last === 'h') {
        if (!validInteger(head)) {
          error = true;
          break;
        }
        var tall = parseInt(head, 10);
        if (tall === 0) {
          error = true;
          break;
        }
        if (height !== null || density !== null) {
          error = true;
          break;
        }
        height = tall;
      } else {
        error = true;
      }
    }
    if (height !== null && width === null) error = true;
    if (!error) {
      candidates.push({ url: url, width: width, density: density, height: height });
    }
  }
  return candidates;
}
