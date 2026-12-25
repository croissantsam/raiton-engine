// A body crosses the bridge as UTF-8, so a lone surrogate becomes U+FFFD, as
// a USVString conversion does. Without it the encoder of the bridge sees an
// invalid sequence and the request reaches the server broken.
export function toUSVString(value: unknown): string {
  var text = String(value);
  var out = '';
  for (var index = 0; index < text.length; index += 1) {
    var code = text.charCodeAt(index);
    if (code >= 0xd800 && code <= 0xdbff) {
      var next = index + 1 < text.length ? text.charCodeAt(index + 1) : 0;
      if (next >= 0xdc00 && next <= 0xdfff) {
        out += text[index]! + text[index + 1]!;
        index += 1;
      } else {
        out += '\ufffd';
      }
      continue;
    }
    out += code >= 0xdc00 && code <= 0xdfff ? '\ufffd' : text[index]!;
  }
  return out;
}

// The UTF-8 bytes of a string, one code point per byte, because that is how a
// body crosses the host bridge. `net` encodes the body of `fetch` the same
// way, so both requests reach the server with the same bytes.
export function utf8Bytes(text: string): string {
  var out = '';
  for (var index = 0; index < text.length; index += 1) {
    var code = text.charCodeAt(index);
    if (code >= 0xd800 && code <= 0xdbff && index + 1 < text.length) {
      var next = text.charCodeAt(index + 1);
      if (next >= 0xdc00 && next <= 0xdfff) {
        code = 0x10000 + ((code - 0xd800) << 10) + (next - 0xdc00);
        index += 1;
      }
    }
    if (code < 0x80) {
      out += String.fromCharCode(code);
    } else if (code < 0x800) {
      out += String.fromCharCode(0xc0 | (code >> 6), 0x80 | (code & 0x3f));
    } else if (code < 0x10000) {
      out += String.fromCharCode(
        0xe0 | (code >> 12),
        0x80 | ((code >> 6) & 0x3f),
        0x80 | (code & 0x3f),
      );
    } else {
      out += String.fromCharCode(
        0xf0 | (code >> 18),
        0x80 | ((code >> 12) & 0x3f),
        0x80 | ((code >> 6) & 0x3f),
        0x80 | (code & 0x3f),
      );
    }
  }
  return out;
}
