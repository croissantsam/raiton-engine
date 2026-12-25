import {
  INFLATE_CODE_ORDER,
  INFLATE_DIST_BASE,
  INFLATE_DIST_EXTRA,
  INFLATE_LENGTH_BASE,
  INFLATE_LENGTH_EXTRA,
  inflateHuffman,
} from './effects-pen';

// Decodes a zlib stream that starts at byte 0 of `data` into a byte array.
export function inflateZlib(data: Uint8Array): Uint8Array {
  var pos = 2;
  var bitBuf = 0;
  var bitCount = 0;
  var out: number[] = [];
  function bits(count: number): number {
    while (bitCount < count) {
      if (pos >= data.length) throw new Error('truncated deflate stream');
      bitBuf |= data[pos++]! << bitCount;
      bitCount += 8;
    }
    var value = bitBuf & ((1 << count) - 1);
    bitBuf >>>= count;
    bitCount -= count;
    return value;
  }
  function decode(tree: { maxBits: number; counts: number[]; symbols: number[] }): number {
    var code = 0;
    var first = 0;
    var index = 0;
    for (var len = 1; len <= tree.maxBits; len++) {
      code |= bits(1);
      var count = tree.counts[len]!;
      if (code - count < first) return tree.symbols[index + (code - first)]!;
      index += count;
      first = (first + count) << 1;
      code <<= 1;
    }
    throw new Error('bad huffman code');
  }
  var fixedLit: { maxBits: number; counts: number[]; symbols: number[] } | null = null;
  var fixedDist: { maxBits: number; counts: number[]; symbols: number[] } | null = null;
  var finalBlock = 0;
  while (!finalBlock) {
    finalBlock = bits(1);
    var type = bits(2);
    var litTree: { maxBits: number; counts: number[]; symbols: number[] };
    var distTree: { maxBits: number; counts: number[]; symbols: number[] };
    if (type === 0) {
      bitBuf = 0;
      bitCount = 0;
      if (pos + 4 > data.length) throw new Error('truncated stored block');
      var length = data[pos]! | (data[pos + 1]! << 8);
      pos += 4;
      if (pos + length > data.length) throw new Error('truncated stored block');
      for (var k = 0; k < length; k++) out.push(data[pos++]!);
      continue;
    } else if (type === 1) {
      if (fixedLit === null) {
        var litLengths = [];
        for (var li = 0; li < 288; li++) {
          litLengths.push(li < 144 ? 8 : li < 256 ? 9 : li < 280 ? 7 : 8);
        }
        var distLengths = [];
        for (var di = 0; di < 30; di++) distLengths.push(5);
        fixedLit = inflateHuffman(litLengths);
        fixedDist = inflateHuffman(distLengths);
      }
      litTree = fixedLit as { maxBits: number; counts: number[]; symbols: number[] };
      distTree = fixedDist as { maxBits: number; counts: number[]; symbols: number[] };
    } else if (type === 2) {
      var hlit = bits(5) + 257;
      var hdist = bits(5) + 1;
      var hclen = bits(4) + 4;
      var clLengths = new Array(19);
      var ci;
      for (ci = 0; ci < 19; ci++) clLengths[ci] = 0;
      for (ci = 0; ci < hclen; ci++) clLengths[INFLATE_CODE_ORDER[ci]!] = bits(3);
      var clTree = inflateHuffman(clLengths);
      var lengths: number[] = [];
      while (lengths.length < hlit + hdist) {
        var symbol = decode(clTree);
        if (symbol < 16) {
          lengths.push(symbol);
        } else if (symbol === 16) {
          var repeat = 3 + bits(2);
          var previous = lengths.length > 0 ? lengths[lengths.length - 1]! : 0;
          for (var r = 0; r < repeat; r++) lengths.push(previous);
        } else if (symbol === 17) {
          var repeatZero = 3 + bits(3);
          for (var rz = 0; rz < repeatZero; rz++) lengths.push(0);
        } else {
          var repeatLong = 11 + bits(7);
          for (var rl = 0; rl < repeatLong; rl++) lengths.push(0);
        }
      }
      litTree = inflateHuffman(lengths.slice(0, hlit));
      distTree = inflateHuffman(lengths.slice(hlit));
    } else {
      throw new Error('bad deflate block type');
    }
    for (;;) {
      var sym = decode(litTree);
      if (sym < 256) {
        out.push(sym);
      } else if (sym === 256) {
        break;
      } else {
        sym -= 257;
        if (sym >= INFLATE_LENGTH_BASE.length) throw new Error('bad length symbol');
        var len = INFLATE_LENGTH_BASE[sym]! + bits(INFLATE_LENGTH_EXTRA[sym]!);
        var dsym = decode(distTree);
        if (dsym >= INFLATE_DIST_BASE.length) throw new Error('bad distance symbol');
        var dist = INFLATE_DIST_BASE[dsym]! + bits(INFLATE_DIST_EXTRA[dsym]!);
        var from = out.length - dist;
        if (from < 0) throw new Error('bad distance');
        for (var j = 0; j < len; j++) out.push(out[from + j]!);
      }
    }
  }
  return new Uint8Array(out);
}

export interface PngInfo {
  channels: number;
  bitDepth: number;
  colorType: number;
  palette: Uint8Array | null;
  trns: Uint8Array | null;
  trnsPalette: Uint8Array | null;
  trnsGray: number;
  trnsRed: number;
  trnsGreen: number;
  trnsBlue: number;
}

export function readU32(bytes: Uint8Array, offset: number): number {
  return (
    ((bytes[offset]! << 24) |
      (bytes[offset + 1]! << 16) |
      (bytes[offset + 2]! << 8) |
      bytes[offset + 3]!) >>>
    0
  );
}

export function paeth(a: number, b: number, c: number): number {
  var p = a + b - c;
  var pa = Math.abs(p - a);
  var pb = Math.abs(p - b);
  var pc = Math.abs(p - c);
  if (pa <= pb && pa <= pc) return a;
  if (pb <= pc) return b;
  return c;
}

export function unfilterRows(
  data: Uint8Array,
  offset: number,
  rows: number,
  rowBytes: number,
  bpp: number,
): Uint8Array {
  var out = new Uint8Array(rows * rowBytes);
  var source = offset;
  for (var y = 0; y < rows; y++) {
    var filter = data[source++]!;
    var rowStart = y * rowBytes;
    var previousStart = rowStart - rowBytes;
    for (var x = 0; x < rowBytes; x++) {
      var raw = data[source++]!;
      var left = x >= bpp ? out[rowStart + x - bpp]! : 0;
      var up = y > 0 ? out[previousStart + x]! : 0;
      var upLeft = y > 0 && x >= bpp ? out[previousStart + x - bpp]! : 0;
      var value;
      switch (filter) {
        case 0:
          value = raw;
          break;
        case 1:
          value = raw + left;
          break;
        case 2:
          value = raw + up;
          break;
        case 3:
          value = raw + ((left + up) >> 1);
          break;
        case 4:
          value = raw + paeth(left, up, upLeft);
          break;
        default:
          throw new Error('bad PNG filter');
      }
      out[rowStart + x] = value & 255;
    }
  }
  return out;
}

export function pngSamplesToRgba(
  pixels: Uint8Array,
  info: PngInfo,
  width: number,
  height: number,
  xStart: number,
  yStart: number,
  xStep: number,
  yStep: number,
  rgba: Uint8ClampedArray,
  outWidth: number,
  outHeight: number,
) {
  var channels = info.channels;
  var depth = info.bitDepth;
  var rowBytes = Math.ceil((width * channels * depth) / 8);
  var bytesPerPixel = Math.max(1, (channels * depth) >> 3);
  var row = 0;
  var col = 0;
  for (var y = 0; y < height; y++) {
    var rowOffset = y * rowBytes;
    var outY = yStart + row * yStep;
    var outRow = outY * outWidth * 4;
    for (var x = 0; x < width; x++) {
      var samples = new Array(channels);
      if (depth === 8) {
        for (var c = 0; c < channels; c++) samples[c] = pixels[rowOffset + x * channels + c]!;
      } else if (depth === 16) {
        for (var c16 = 0; c16 < channels; c16++) {
          var at = rowOffset + (x * channels + c16) * 2;
          samples[c16] = ((pixels[at]! << 8) | pixels[at + 1]!) >> 8;
        }
      } else {
        var bitOffset = x * channels * depth;
        var shift = 8 - depth - (bitOffset % 8);
        var byteAt = rowOffset + (bitOffset >> 3);
        samples[0] = (pixels[byteAt]! >> shift) & ((1 << depth) - 1);
        for (var cs = 1; cs < channels; cs++) {
          var bOff = bitOffset + cs * depth;
          var sh = 8 - depth - (bOff % 8);
          samples[cs] = (pixels[rowOffset + (bOff >> 3)]! >> sh) & ((1 << depth) - 1);
        }
        if (info.colorType !== 3) {
          var scale = 255 / ((1 << depth) - 1);
          for (var sc = 0; sc < channels; sc++) samples[sc] = Math.round(samples[sc]! * scale);
        }
      }
      var r,
        g,
        b,
        a = 255;
      switch (info.colorType) {
        case 0:
          r = g = b = samples[0]!;
          if (info.trns !== null) {
            var key = depth === 16 ? info.trnsGray : info.trnsGray;
            if (samples[0]! === key) a = 0;
          }
          break;
        case 2:
          r = samples[0]!;
          g = samples[1]!;
          b = samples[2]!;
          if (
            info.trns !== null &&
            r === info.trnsRed &&
            g === info.trnsGreen &&
            b === info.trnsBlue
          )
            a = 0;
          break;
        case 3:
          var paletteIndex = samples[0]!;
          if (info.palette === null || paletteIndex * 3 + 2 >= info.palette.length) {
            throw new Error('bad PNG palette index');
          }
          r = info.palette[paletteIndex * 3]!;
          g = info.palette[paletteIndex * 3 + 1]!;
          b = info.palette[paletteIndex * 3 + 2]!;
          if (info.trnsPalette !== null && paletteIndex < info.trnsPalette.length) {
            a = info.trnsPalette[paletteIndex]!;
          }
          break;
        case 4:
          r = g = b = samples[0]!;
          a = samples[1]!;
          break;
        default:
          r = samples[0]!;
          g = samples[1]!;
          b = samples[2]!;
          a = samples[3]!;
          break;
      }
      var outX = xStart + col * xStep;
      var target = outRow + outX * 4;
      if (outX < outWidth && outY < outHeight) {
        rgba[target] = r;
        rgba[target + 1] = g;
        rgba[target + 2] = b;
        rgba[target + 3] = a;
      }
      col++;
    }
    row++;
    col = 0;
  }
}
