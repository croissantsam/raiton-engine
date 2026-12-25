import type { FormControlLike, FormDataLike } from './types';
import { usvString } from './state';
import { asciiLowerText } from './controls';
import { enctypeOf } from './submission-info';

var CP1252_HIGH: Record<number, number> = {
  0x20ac: 0x80,
  0x201a: 0x82,
  0x0192: 0x83,
  0x201e: 0x84,
  0x2026: 0x85,
  0x2020: 0x86,
  0x2021: 0x87,
  0x02c6: 0x88,
  0x2030: 0x89,
  0x0160: 0x8a,
  0x2039: 0x8b,
  0x0152: 0x8c,
  0x017d: 0x8e,
  0x2018: 0x91,
  0x2019: 0x92,
  0x201c: 0x93,
  0x201d: 0x94,
  0x2022: 0x95,
  0x2013: 0x96,
  0x2014: 0x97,
  0x02dc: 0x98,
  0x2122: 0x99,
  0x0161: 0x9a,
  0x203a: 0x9b,
  0x0153: 0x9c,
  0x017e: 0x9e,
  0x0178: 0x9f,
};

function encodingKey(encoding: unknown): string {
  var lower = asciiLowerText(
    String(encoding === undefined || encoding === null ? 'UTF-8' : encoding).trim(),
  );
  if (
    lower === 'windows-1252' ||
    lower === 'iso-8859-1' ||
    lower === 'latin1' ||
    lower === 'cp1252' ||
    lower === 'iso8859-1'
  )
    return 'windows-1252';
  return 'utf-8';
}

function normalizeLineEndings(text: unknown): string {
  return String(text).replace(/\r\n|\r|\n/g, '\r\n');
}

function utf8Bytes(text: unknown): number[] {
  var value = usvString(text);
  var bytes: number[] = [];
  for (var index = 0; index < value.length; index++) {
    var code = value.codePointAt(index)!;
    if (code > 0xffff) index += 1;
    if (code < 0x80) {
      bytes.push(code);
    } else if (code < 0x800) {
      bytes.push(0xc0 | (code >> 6), 0x80 | (code & 0x3f));
    } else if (code < 0x10000) {
      bytes.push(0xe0 | (code >> 12), 0x80 | ((code >> 6) & 0x3f), 0x80 | (code & 0x3f));
    } else {
      bytes.push(
        0xf0 | (code >> 18),
        0x80 | ((code >> 12) & 0x3f),
        0x80 | ((code >> 6) & 0x3f),
        0x80 | (code & 0x3f),
      );
    }
  }
  return bytes;
}

function charsetBytes(text: unknown, encoding: unknown): number[] {
  if (encodingKey(encoding) === 'utf-8') return utf8Bytes(text);
  var value = usvString(text);
  var bytes: number[] = [];
  for (var index = 0; index < value.length; index++) {
    var code = value.codePointAt(index)!;
    if (code > 0xffff) index += 1;
    var byte = null;
    if (code <= 0xff) byte = code;
    else if (CP1252_HIGH[code] !== undefined) byte = CP1252_HIGH[code]!;
    if (byte === null) {
      var reference = '&#' + code + ';';
      for (var at = 0; at < reference.length; at++) {
        bytes.push(reference.charCodeAt(at));
      }
    } else {
      bytes.push(byte);
    }
  }
  return bytes;
}

function binaryString(bytes: number[]): string {
  var out = '';
  for (var index = 0; index < bytes.length; index += 0x2000) {
    var chunk = bytes.slice(index, Math.min(index + 0x2000, bytes.length));
    out += String.fromCharCode.apply(null, chunk);
  }
  return out;
}

// One component of a urlencoded body. A space is a `+`, as the encoding says.
function encodeComponent(text: unknown, encoding: unknown): string {
  var bytes = charsetBytes(normalizeLineEndings(String(text)), encoding);
  var out = '';
  for (var index = 0; index < bytes.length; index++) {
    var byte = bytes[index]!;
    if (byte === 0x20) {
      out += '+';
    } else if (
      (byte >= 0x30 && byte <= 0x39) ||
      (byte >= 0x41 && byte <= 0x5a) ||
      (byte >= 0x61 && byte <= 0x7a) ||
      byte === 0x2a ||
      byte === 0x2d ||
      byte === 0x2e ||
      byte === 0x5f
    ) {
      out += String.fromCharCode(byte);
    } else {
      out += '%' + (byte < 16 ? '0' : '') + byte.toString(16).toUpperCase();
    }
  }
  return out;
}

// A file entry travels as its name in the urlencoded form.
function entryText(value: unknown): string {
  if (
    value !== null &&
    typeof value === 'object' &&
    typeof (value as { name?: unknown }).name === 'string' &&
    typeof (value as { size?: unknown }).size === 'number'
  ) {
    return String((value as { name?: unknown }).name);
  }
  return String(value);
}

function queryOf(data: FormDataLike, encoding: unknown): string {
  var parts: string[] = [];
  var list = data.entries();
  for (var step = list.next(); step.done !== true; step = list.next()) {
    parts.push(
      encodeComponent(step.value[0], encoding) +
        '=' +
        encodeComponent(entryText(step.value[1]), encoding),
    );
  }
  return parts.join('&');
}

function normalizeEntryText(value: unknown): string {
  if (
    value !== null &&
    typeof value === 'object' &&
    typeof (value as { name?: unknown }).name === 'string' &&
    typeof (value as { size?: unknown }).size === 'number'
  ) {
    return normalizeLineEndings(String((value as { name?: unknown }).name));
  }
  return normalizeLineEndings(String(value));
}

function escapeMultipartName(text: unknown, normalize: boolean): string {
  var value = normalize ? normalizeLineEndings(String(text)) : String(text);
  return value.replace(/\r/g, '%0D').replace(/\n/g, '%0A').replace(/"/g, '%22');
}

function multipartBody(
  data: FormDataLike,
  encoding: unknown,
): { contentType: string; body: string } {
  var boundary = '----ZipFormBoundary7MA4YWxkTrZu0gW';
  var bytes: number[] = [];
  function pushText(text: unknown): void {
    var encoded = charsetBytes(String(text), encoding);
    for (var at = 0; at < encoded.length; at++) bytes.push(encoded[at]!);
  }
  var list = data.entries();
  for (var step = list.next(); step.done !== true; step = list.next()) {
    var name = step.value[0];
    var value = step.value[1];
    pushText('--' + boundary + '\r\n');
    if (typeof Blob === 'function' && value instanceof Blob) {
      var isFile = typeof File !== 'undefined' && value instanceof File;
      var filename = isFile
        ? String(
            (value as unknown as { name?: unknown }).name === undefined ||
              (value as unknown as { name?: unknown }).name === null
              ? ''
              : (value as unknown as { name?: unknown }).name,
          )
        : 'blob';
      var type =
        typeof value.type === 'string' && value.type !== ''
          ? value.type
          : 'application/octet-stream';
      pushText(
        'Content-Disposition: form-data; name="' +
          escapeMultipartName(name, true) +
          '"; filename="' +
          escapeMultipartName(filename, false) +
          '"\r\nContent-Type: ' +
          type +
          '\r\n\r\n',
      );
      if (
        typeof (Blob as unknown as { __bytes?: (blob: unknown) => ArrayLike<unknown> }).__bytes ===
        'function'
      ) {
        var fileBytes = (
          Blob as unknown as { __bytes: (blob: unknown) => ArrayLike<unknown> }
        ).__bytes(value);
        for (var at = 0; at < fileBytes.length; at++) bytes.push(Number(fileBytes[at]) & 0xff);
      }
      pushText('\r\n');
    } else {
      pushText(
        'Content-Disposition: form-data; name="' + escapeMultipartName(name, true) + '"\r\n\r\n',
      );
      pushText(normalizeLineEndings(String(value)));
      pushText('\r\n');
    }
  }
  pushText('--' + boundary + '--\r\n');
  return {
    contentType: 'multipart/form-data; boundary=' + boundary,
    body: binaryString(bytes),
  };
}

function submissionPayload(
  form: FormControlLike,
  data: FormDataLike,
  encoding: unknown,
): { contentType: string; body: string } {
  var enctype = String(enctypeOf(form)).toLowerCase();
  if (enctype === 'multipart/form-data') return multipartBody(data, encoding);
  if (enctype === 'text/plain') {
    var lines: string[] = [];
    var list = data.entries();
    for (var step = list.next(); step.done !== true; step = list.next()) {
      var name = normalizeEntryText(step.value[0]);
      var value = normalizeEntryText(entryText(step.value[1]));
      lines.push(name + '=' + value);
    }
    var text = lines.length === 0 ? '' : lines.join('\r\n') + '\r\n';
    return { contentType: 'text/plain', body: binaryString(charsetBytes(text, encoding)) };
  }
  return {
    contentType: 'application/x-www-form-urlencoded',
    body: queryOf(data, encoding),
  };
}

function encodeActionUrl(address: unknown, encoding: unknown): string {
  if (encodingKey(encoding) === 'utf-8') return String(address);
  // Percent-encoded UTF-8 bytes of the action URL decode to characters and
  // encode again in the submission encoding.
  var source = String(address).replace(/(?:%[89A-Fa-f][0-9A-Fa-f])+/g, function (sequence) {
    try {
      return decodeURIComponent(sequence);
    } catch (error) {
      return sequence;
    }
  });
  var text = usvString(source);
  var out = '';
  for (var index = 0; index < text.length; index++) {
    var code = text.codePointAt(index)!;
    if (code > 0xffff) index += 1;
    if (code < 0x80) {
      out += String.fromCharCode(code);
    } else {
      var bytes = charsetBytes(String.fromCodePoint(code), encoding);
      for (var at = 0; at < bytes.length; at++) {
        var byte = bytes[at]!;
        out += '%' + (byte < 16 ? '0' : '') + byte.toString(16).toUpperCase();
      }
    }
  }
  return out;
}

// The query goes before the fragment, and joins the query of the action.
// A GET submission replaces the query of the action URL with the entry list,
// even when the action URL already carries a query.
function withQuery(address: string, query: string): string {
  var hash = address.indexOf('#');
  var fragment = hash < 0 ? '' : address.slice(hash);
  var base = hash < 0 ? address : address.slice(0, hash);
  var question = base.indexOf('?');
  if (question >= 0) base = base.slice(0, question);
  return base + '?' + query + fragment;
}

// The encoding a submission declares. A form with no attribute answers
// `application/x-www-form-urlencoded`, which is also the default of the IDL
// attribute, so the entry list below is always urlencoded.

export {
  encodingKey,
  normalizeLineEndings,
  utf8Bytes,
  charsetBytes,
  binaryString,
  encodeComponent,
  entryText,
  queryOf,
  normalizeEntryText,
  escapeMultipartName,
  multipartBody,
  submissionPayload,
  encodeActionUrl,
  withQuery,
};
