// HTML character reference consumption for the WebVTT cue text tokenizer.
// The HTML parser of the engine decodes the reference; this module only finds
// how many input characters the longest named or numeric reference consumes.

import { host as zipHost } from 'zip:host';

export interface EntityReference {
  value: string;
  consumed: number;
}

interface FragmentLike {
  textContent?: string | null;
}

interface FragmentHost {
  __zipContextualFragment?: (reference: unknown, html: string) => FragmentLike | null;
}

const MAX_NAMED_LENGTH = 32;

const C1_REPLACEMENTS: Record<number, number> = {
  0x80: 0x20ac,
  0x82: 0x201a,
  0x83: 0x0192,
  0x84: 0x201e,
  0x85: 0x2026,
  0x86: 0x2020,
  0x87: 0x2021,
  0x88: 0x02c6,
  0x89: 0x2030,
  0x8a: 0x0160,
  0x8b: 0x2039,
  0x8c: 0x0152,
  0x8e: 0x017d,
  0x91: 0x2018,
  0x92: 0x2019,
  0x93: 0x201c,
  0x94: 0x201d,
  0x95: 0x2022,
  0x96: 0x2013,
  0x97: 0x2014,
  0x98: 0x02dc,
  0x99: 0x2122,
  0x9a: 0x0161,
  0x9b: 0x203a,
  0x9c: 0x0153,
  0x9e: 0x017e,
  0x9f: 0x0178,
};

function isAsciiDigit(ch: string): boolean {
  return ch >= '0' && ch <= '9';
}

function isAsciiAlphanumeric(ch: string): boolean {
  return (ch >= '0' && ch <= '9') || (ch >= 'A' && ch <= 'Z') || (ch >= 'a' && ch <= 'z');
}

function decodeCodePoint(code: number): string {
  let point = code;
  if (point === 0 || point > 0x10ffff || (point >= 0xd800 && point <= 0xdfff)) {
    point = 0xfffd;
  } else if (C1_REPLACEMENTS[point] !== undefined) {
    point = C1_REPLACEMENTS[point] as number;
  }
  try {
    return String.fromCodePoint(point);
  } catch (error) {
    return '\uFFFD';
  }
}

function parseNumeric(input: string, start: number): EntityReference | null {
  let index = start + 1;
  let radix = 10;
  if (input.charAt(index) === 'x' || input.charAt(index) === 'X') {
    radix = 16;
    index += 1;
  }
  const digitsStart = index;
  while (index < input.length) {
    const ch = input.charAt(index);
    const valid =
      radix === 16
        ? (ch >= '0' && ch <= '9') || (ch >= 'a' && ch <= 'f') || (ch >= 'A' && ch <= 'F')
        : isAsciiDigit(ch);
    if (!valid) {
      break;
    }
    index += 1;
  }
  if (index === digitsStart) {
    return null;
  }
  const digits = input.slice(digitsStart, index);
  if (input.charAt(index) === ';') {
    index += 1;
  }
  let code = 0;
  for (let position = 0; position < digits.length; position += 1) {
    const digit = Number.parseInt(digits.charAt(position), radix);
    code = code * radix + digit;
    if (code > 0x10ffff) {
      code = 0x110000;
    }
  }
  return { value: decodeCodePoint(code), consumed: index - start };
}

function decodeReferenceText(scratch: unknown, text: string): string {
  const host = zipHost as unknown as FragmentHost;
  if (typeof host.__zipContextualFragment !== 'function') {
    return text;
  }
  const fragment = host.__zipContextualFragment(scratch, text);
  if (fragment === null || fragment === undefined) {
    return text;
  }
  return typeof fragment.textContent === 'string' ? fragment.textContent : '';
}

function parseNamed(input: string, start: number, scratch: unknown): EntityReference | null {
  let end = start;
  while (
    end < input.length &&
    end - start < MAX_NAMED_LENGTH - 1 &&
    isAsciiAlphanumeric(input.charAt(end))
  ) {
    end += 1;
  }
  let candidateEnd = end;
  if (end < input.length && input.charAt(end) === ';') {
    candidateEnd = end + 1;
  }
  if (candidateEnd === start) {
    return null;
  }
  const candidate = input.slice(start, candidateEnd);
  let consumed = 0;
  let value = '';
  let previous = '&';
  for (let length = 1; length <= candidate.length; length += 1) {
    const prefix = candidate.slice(0, length);
    const decoded = decodeReferenceText(scratch, '&' + prefix);
    const added = candidate.charAt(length - 1);
    if (decoded !== previous + added) {
      consumed = length;
      value = decoded;
    }
    previous = decoded;
  }
  if (consumed === 0) {
    return null;
  }
  return { value: value, consumed: consumed };
}

// `start` points at the character just after the ampersand.
export function consumeCharacterReference(
  input: string,
  start: number,
  additionalAllowed: string | null,
  scratchElement: unknown,
): EntityReference | null {
  if (start >= input.length) {
    return null;
  }
  const first = input.charAt(start);
  if (additionalAllowed !== null && first === additionalAllowed) {
    return null;
  }
  if (first === '#') {
    return parseNumeric(input, start);
  }
  return parseNamed(input, start, scratchElement);
}
