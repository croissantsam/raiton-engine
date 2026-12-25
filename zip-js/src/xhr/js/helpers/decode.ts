import type { XhrState } from './types';
import { finalCharset } from './mime';
import { bytesOf } from './events';

// at the start of a body switches the whole text to UTF-16, as the
// Encoding standard's decode does.
export function decodeUtf16(bytes: Uint8Array, littleEndian: boolean): string {
  var text = '';
  for (var index = 0; index + 1 < bytes.length; index += 2) {
    var code = littleEndian
      ? bytes[index]! | (bytes[index + 1]! << 8)
      : (bytes[index]! << 8) | bytes[index + 1]!;
    text += String.fromCharCode(code);
  }
  if (bytes.length % 2 === 1) {
    text += '\ufffd';
  }
  return text;
}

// Shift_JIS, whose jis0208 index the realm's TextDecoder does not read.
// The table holds one UTF-16 code unit per pointer, two bytes little-endian,
// in base64; zero marks an unassigned pointer.

export var SHIFT_JIS_DATA = '__SHIFT_JIS_INDEX__';
export var SHIFT_JIS_TABLE: number[] | null = null;
export function shiftJisTable(): number[] {
  if (SHIFT_JIS_TABLE !== null) {
    return SHIFT_JIS_TABLE;
  }
  var table: number[] = new Array(8836);
  var raw = '';
  if (typeof globalThis.atob === 'function') {
    try {
      raw = globalThis.atob(SHIFT_JIS_DATA);
    } catch (error) {
      raw = '';
    }
  }
  for (var index = 0; index < table.length; index += 1) {
    var low = index * 2 < raw.length ? raw.charCodeAt(index * 2) : 0;
    var high = index * 2 + 1 < raw.length ? raw.charCodeAt(index * 2 + 1) : 0;
    table[index] = low | (high << 8);
  }
  SHIFT_JIS_TABLE = table;
  return table;
}

export function isShiftJisLabel(label: unknown): boolean {
  var name = String(label).trim().toLowerCase();
  return (
    name === 'shift_jis' ||
    name === 'shift-jis' ||
    name === 'sjis' ||
    name === 'csshiftjis' ||
    name === 'ms932' ||
    name === 'ms_kanji' ||
    name === 'windows-31j' ||
    name === 'x-sjis'
  );
}

export function decodeShiftJis(bytes: Uint8Array): string {
  var table = shiftJisTable();
  var text = '';
  var index = 0;
  while (index < bytes.length) {
    var byte = bytes[index]!;
    if (byte <= 0x7f) {
      text += String.fromCharCode(byte);
      index += 1;
      continue;
    }
    if (byte >= 0xa1 && byte <= 0xdf) {
      text += String.fromCharCode(0xff61 + byte - 0xa1);
      index += 1;
      continue;
    }
    if ((byte >= 0x81 && byte <= 0x9f) || (byte >= 0xe0 && byte <= 0xfc)) {
      if (index + 1 >= bytes.length) {
        text += '\ufffd';
        index += 1;
        continue;
      }
      var trail = bytes[index + 1]!;
      if ((trail >= 0x40 && trail <= 0x7e) || (trail >= 0x80 && trail <= 0xfc)) {
        var leadOffset = byte < 0xa0 ? 0x81 : 0xc1;
        var trailOffset = trail < 0x7f ? 0x40 : 0x41;
        var pointer = (byte - leadOffset) * 188 + trail - trailOffset;
        var code = pointer >= 0 && pointer < table.length ? table[pointer]! : 0;
        if (code === 0 && pointer >= 8836 && pointer <= 10715) {
          code = 0xe000 + pointer - 8836;
        }
        text += String.fromCharCode(code === 0 ? 0xfffd : code);
        index += 2;
        continue;
      }
    }
    text += '\ufffd';
    index += 1;
  }
  return text;
}

// Decodes bytes with the encoding named by a charset label. A label the
// realm does not know falls back to UTF-8, whose replacement characters
// match the XHR tests for a bogus charset.
export function decodeLabel(label: string, raw: Uint8Array): string | null {
  if (isShiftJisLabel(label)) {
    return decodeShiftJis(raw);
  }
  if (typeof globalThis.TextDecoder !== 'function') {
    return null;
  }
  var name = label === '' ? 'utf-8' : label;
  try {
    return new globalThis.TextDecoder(name).decode(raw);
  } catch (error) {
    try {
      return new globalThis.TextDecoder('utf-8').decode(raw);
    } catch (fallback) {
      return null;
    }
  }
}

// The text of the response: its bytes decoded by the final charset. A label
// the realm cannot decode keeps one code point per byte, as the host bridge
// delivers the body.
export function decodedText(state: XhrState): string {
  if (typeof globalThis.TextDecoder !== 'function') {
    return state.text;
  }
  var raw = bytesOf(state.text);
  if (raw.length >= 2 && raw[0] === 0xff && raw[1] === 0xfe) {
    return decodeUtf16(raw.subarray(2), true);
  }
  if (raw.length >= 2 && raw[0] === 0xfe && raw[1] === 0xff) {
    return decodeUtf16(raw.subarray(2), false);
  }
  var decoded = decodeLabel(finalCharset(state), raw);
  return decoded === null ? state.text : decoded;
}

// A JSON response always decodes UTF-8, whatever its charset says, and the
// decoder drops a leading byte order mark before the parse.
export function jsonText(state: XhrState): string {
  if (typeof globalThis.TextDecoder !== 'function') {
    return state.text;
  }
  try {
    return new globalThis.TextDecoder('utf-8').decode(bytesOf(state.text));
  } catch (error) {
    return state.text;
  }
}
