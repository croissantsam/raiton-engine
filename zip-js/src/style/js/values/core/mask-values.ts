// CSS Masking parsing, shorthand expansion and computed value serialization.

import { WIDE_KEYWORDS } from './declaration-grammars';
import { computedContentFromRaw } from './content-values';
import { canonicalizeImageFunction } from './gradient-values';
import {
  canonicalMaskLength,
  normalizeMaskPositionLayer,
  resolveMaskLength,
} from './shapes-values';
import type { StyleCtx } from './state';
import type { StyleItem } from './computed-values-types';

var SPECIFIED_CTX: StyleCtx = { fontSize: 16 };

export var MASK_LONGHANDS = [
  'mask-image',
  'mask-position',
  'mask-size',
  'mask-repeat',
  'mask-origin',
  'mask-clip',
  'mask-composite',
  'mask-mode',
];

export var MASK_SHORTHAND_LONGHANDS = [
  'mask-image',
  'mask-position',
  'mask-size',
  'mask-repeat',
  'mask-origin',
  'mask-clip',
  'mask-composite',
  'mask-mode',
  'mask-border-source',
  'mask-border-mode',
  'mask-border-outset',
  'mask-border-repeat',
  'mask-border-slice',
  'mask-border-width',
];

var MASK_PROPERTIES: Record<string, boolean> = {
  'mask-type': true,
  'mask-image': true,
  'mask-position': true,
  'mask-size': true,
  'mask-repeat': true,
  'mask-origin': true,
  'mask-clip': true,
  'mask-composite': true,
  'mask-mode': true,
  'mask-border-source': true,
  'mask-border-mode': true,
  'mask-border-outset': true,
  'mask-border-repeat': true,
  'mask-border-slice': true,
  'mask-border-width': true,
};

var BOX_KEYWORDS: Record<string, boolean> = {
  'border-box': true,
  'padding-box': true,
  'content-box': true,
  'fill-box': true,
  'stroke-box': true,
  'view-box': true,
};

var MASK_IMAGES: Record<string, boolean> = {
  url: true,
  image: true,
  'image-set': true,
  '-webkit-image-set': true,
  'cross-fade': true,
  element: true,
  'linear-gradient': true,
  'repeating-linear-gradient': true,
  'radial-gradient': true,
  'repeating-radial-gradient': true,
  'conic-gradient': true,
  'repeating-conic-gradient': true,
};

function closeParens(text: string): string {
  var depth = 0;
  var quote = '';
  for (var i = 0; i < text.length; i++) {
    var ch = text.charAt(i);
    if (quote !== '') {
      if (ch === '\\' && i + 1 < text.length) i++;
      else if (ch === quote) quote = '';
      continue;
    }
    if (ch === '"' || ch === "'") quote = ch;
    else if (ch === '(') depth++;
    else if (ch === ')') depth = Math.max(0, depth - 1);
  }
  var out = text;
  while (depth-- > 0) out += ')';
  return out;
}

function splitTopLevel(text: string, isSep: (ch: string) => boolean): string[] | null {
  var parts: string[] = [];
  var current = '';
  var depth = 0;
  var quote = '';
  for (var i = 0; i < text.length; i++) {
    var ch = text.charAt(i);
    if (quote !== '') {
      current += ch;
      if (ch === '\\' && i + 1 < text.length) {
        i++;
        current += text.charAt(i);
      } else if (ch === quote) {
        quote = '';
      }
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      current += ch;
      continue;
    }
    if (ch === '(') depth++;
    else if (ch === ')') {
      depth--;
      if (depth < 0) return null;
    }
    if (depth === 0 && isSep(ch)) {
      parts.push(current);
      current = '';
      continue;
    }
    current += ch;
  }
  if (depth !== 0 || quote !== '') return null;
  parts.push(current);
  return parts;
}

function splitLayers(text: string): string[] | null {
  return splitTopLevel(text, function (ch) {
    return ch === ',';
  });
}

function tokenizeLayer(text: string): string[] | null {
  var tokens: string[] = [];
  var current = '';
  var depth = 0;
  var quote = '';
  for (var i = 0; i < text.length; i++) {
    var ch = text.charAt(i);
    if (quote !== '') {
      current += ch;
      if (ch === '\\' && i + 1 < text.length) {
        i++;
        current += text.charAt(i);
      } else if (ch === quote) {
        quote = '';
      }
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      current += ch;
      continue;
    }
    if (ch === '(') {
      depth++;
      current += ch;
      continue;
    }
    if (ch === ')') {
      depth--;
      if (depth < 0) return null;
      current += ch;
      continue;
    }
    if (depth === 0 && (ch === ' ' || ch === '\t' || ch === '\n' || ch === '\r' || ch === '\f')) {
      if (current !== '') {
        tokens.push(current);
        current = '';
      }
      continue;
    }
    if (depth === 0 && ch === '/') {
      if (current !== '') {
        tokens.push(current);
        current = '';
      }
      tokens.push('/');
      continue;
    }
    current += ch;
  }
  if (depth !== 0 || quote !== '') return null;
  if (current !== '') tokens.push(current);
  return tokens;
}

function balanced(text: string): boolean {
  var depth = 0;
  var quote = '';
  for (var i = 0; i < text.length; i++) {
    var ch = text.charAt(i);
    if (quote !== '') {
      if (ch === '\\' && i + 1 < text.length) i++;
      else if (ch === quote) quote = '';
      continue;
    }
    if (ch === '"' || ch === "'") quote = ch;
    else if (ch === '(') depth++;
    else if (ch === ')') {
      depth--;
      if (depth < 0) return false;
    }
  }
  return depth === 0 && quote === '';
}

function isFunctionImage(token: string): boolean {
  var match = /^([a-zA-Z-]+)\(/.exec(token);
  if (match === null) return false;
  var name = match[1]!.toLowerCase();
  if (MASK_IMAGES[name] !== true) return false;
  return balanced(token);
}

function quoteUrlToken(token: string): string {
  var lower = token.toLowerCase();
  if (lower.slice(0, 4) !== 'url(' || token.charAt(token.length - 1) !== ')') return token;
  var inner = token.slice(4, -1).trim();
  if (inner === '') return token;
  if (inner.charAt(0) === '"' || inner.charAt(0) === "'") return token;
  return 'url("' + inner + '")';
}

function isLengthToken(token: string): boolean {
  return canonicalMaskLength(token) !== null;
}

function isPositionToken(token: string): boolean {
  var lower = token.toLowerCase();
  if (
    lower === 'left' ||
    lower === 'right' ||
    lower === 'top' ||
    lower === 'bottom' ||
    lower === 'center'
  ) {
    return true;
  }
  return isLengthToken(token);
}

function isRepeatKeyword(token: string): boolean {
  var lower = token.toLowerCase();
  return (
    lower === 'repeat' ||
    lower === 'space' ||
    lower === 'round' ||
    lower === 'no-repeat'
  );
}

function isSizeToken(token: string): boolean {
  var lower = token.toLowerCase();
  if (lower === 'auto' || lower === 'contain' || lower === 'cover') return true;
  return isLengthToken(token);
}

function canonicalRepeatLayer(text: string): string | null {
  var tokens = text.trim().split(/\s+/);
  if (tokens.length === 0 || tokens.length > 2) return null;
  var lowerTokens: string[] = [];
  for (var i = 0; i < tokens.length; i++) {
    var lower = tokens[i]!.toLowerCase();
    if (lower === 'repeat-x' || lower === 'repeat-y') {
      if (tokens.length !== 1) return null;
      lowerTokens.push(lower);
      continue;
    }
    if (!isRepeatKeyword(lower)) return null;
    lowerTokens.push(lower);
  }
  if (lowerTokens.length === 1) return lowerTokens[0]!;
  var first = lowerTokens[0]!;
  var second = lowerTokens[1]!;
  if (first === second) return first;
  if (first === 'repeat' && second === 'no-repeat') return 'repeat-x';
  if (first === 'no-repeat' && second === 'repeat') return 'repeat-y';
  return first + ' ' + second;
}

function canonicalSizeToken(
  token: string,
  mode: 'specified' | 'computed',
  ctx: StyleCtx,
  element: Element | null,
): string | null {
  if (mode === 'computed') {
    var resolved = resolveMaskLength(token, ctx, element);
    if (resolved === null) return null;
    if (/^-/.test(resolved)) return '0px';
    return resolved;
  }
  var canonical = canonicalMaskLength(token);
  if (canonical === null) return null;
  if (/^-/.test(canonical) && !/^calc\(/i.test(canonical)) return null;
  return canonical;
}

function canonicalSizeLayer(
  text: string,
  mode: 'specified' | 'computed',
  ctx: StyleCtx,
  element: Element | null,
): string | null {
  var tokens = tokenizeLayer(text.trim());
  if (tokens === null || tokens.length === 0 || tokens.length > 2) return null;
  if (tokens.length === 1) {
    var singleLower = tokens[0]!.toLowerCase();
    if (singleLower === 'contain' || singleLower === 'cover' || singleLower === 'auto') {
      return singleLower;
    }
    var single = canonicalSizeToken(tokens[0]!, mode, ctx, element);
    if (single === null) return null;
    return single + ' auto';
  }
  var firstLower = tokens[0]!.toLowerCase();
  var secondLower = tokens[1]!.toLowerCase();
  if (
    firstLower === 'contain' ||
    firstLower === 'cover' ||
    secondLower === 'contain' ||
    secondLower === 'cover'
  ) {
    return null;
  }
  var first =
    firstLower === 'auto' ? 'auto' : canonicalSizeToken(tokens[0]!, mode, ctx, element);
  if (first === null) return null;
  var second =
    secondLower === 'auto' ? 'auto' : canonicalSizeToken(tokens[1]!, mode, ctx, element);
  if (second === null) return null;
  if (first === 'auto' && second === 'auto') return 'auto';
  return first + ' ' + second;
}

function canonicalSizeList(
  text: string,
  mode: 'specified' | 'computed',
  ctx: StyleCtx,
  element: Element | null,
): string | null {
  var layers = splitLayers(text);
  if (layers === null || layers.length === 0) return null;
  var out: string[] = [];
  for (var i = 0; i < layers.length; i++) {
    var layer = canonicalSizeLayer(layers[i]!.trim(), mode, ctx, element);
    if (layer === null) return null;
    out.push(layer);
  }
  return out.join(', ');
}

function canonicalRepeatList(text: string): string | null {
  var layers = splitLayers(text);
  if (layers === null || layers.length === 0) return null;
  var out: string[] = [];
  for (var i = 0; i < layers.length; i++) {
    var layer = canonicalRepeatLayer(layers[i]!);
    if (layer === null) return null;
    out.push(layer);
  }
  return out.join(', ');
}

function canonicalPositionList(
  text: string,
  mode: 'specified' | 'computed',
  ctx: StyleCtx,
  element: Element | null,
): string | null {
  var layers = splitLayers(text);
  if (layers === null || layers.length === 0) return null;
  var out: string[] = [];
  for (var i = 0; i < layers.length; i++) {
    var layer = normalizeMaskPositionLayer(layers[i]!.trim(), mode, ctx, element);
    if (layer === null) return null;
    out.push(layer);
  }
  return out.join(', ');
}

function canonicalKeywordList(text: string, allowed: Record<string, boolean>): string | null {
  var layers = splitLayers(text);
  if (layers === null || layers.length === 0) return null;
  var out: string[] = [];
  for (var i = 0; i < layers.length; i++) {
    var layer = layers[i]!.trim().toLowerCase();
    if (layer === '' || allowed[layer] !== true) return null;
    out.push(layer);
  }
  return out.join(', ');
}

function canonicalImageList(text: string): string | null {
  var layers = splitLayers(text);
  if (layers === null || layers.length === 0) return null;
  var out: string[] = [];
  for (var i = 0; i < layers.length; i++) {
    var layer = layers[i]!.trim();
    if (layer === '') return null;
    var lower = layer.toLowerCase();
    if (lower === 'none') {
      out.push('none');
      continue;
    }
    if (!isFunctionImage(layer)) return null;
    if (lower.slice(0, 6) === 'image(') {
      var canonicalImage = canonicalizeImageFunction(layer, 'specified', SPECIFIED_CTX, null);
      if (canonicalImage === null) return null;
      out.push(canonicalImage);
      continue;
    }
    out.push(quoteUrlToken(layer));
  }
  return out.join(', ');
}

function canonicalBoxList(text: string, allowNoClip: boolean): string | null {
  var layers = splitLayers(text);
  if (layers === null || layers.length === 0) return null;
  var out: string[] = [];
  for (var i = 0; i < layers.length; i++) {
    var layer = layers[i]!.trim().toLowerCase();
    if (BOX_KEYWORDS[layer] === true) {
      out.push(layer);
      continue;
    }
    if (allowNoClip && layer === 'no-clip') {
      out.push(layer);
      continue;
    }
    return null;
  }
  return out.join(', ');
}

function canonicalBorderOutset(text: string): string | null {
  var tokens = text.trim().split(/\s+/);
  if (tokens.length === 0 || tokens.length > 4) return null;
  var out: string[] = [];
  for (var i = 0; i < tokens.length; i++) {
    var token = tokens[i]!;
    var numeric = /^[+-]?(?:\d+(?:\.\d+)?|\.\d+)$/.exec(token);
    if (numeric !== null) {
      var value = Number(token);
      if (!isFinite(value) || value < 0) return null;
      out.push(String(value));
      continue;
    }
    var length = canonicalMaskLength(token);
    if (length === null || /^-/.test(length)) return null;
    out.push(length);
  }
  return out.join(' ');
}

function canonicalBorderSlice(text: string): string | null {
  var tokens = text.trim().split(/\s+/);
  if (tokens.length === 0 || tokens.length > 5) return null;
  var out: string[] = [];
  var seenFill = false;
  for (var i = 0; i < tokens.length; i++) {
    var lower = tokens[i]!.toLowerCase();
    if (lower === 'fill') {
      if (seenFill) return null;
      seenFill = true;
      out.push('fill');
      continue;
    }
    var numeric = /^([+-]?(?:\d+(?:\.\d+)?|\.\d+))(%?)$/.exec(tokens[i]!);
    if (numeric === null) return null;
    if (Number(numeric[1]) < 0) return null;
    out.push(String(Number(numeric[1])) + numeric[2]!);
  }
  if (out.length - (seenFill ? 1 : 0) === 0) return null;
  return out.join(' ');
}

function canonicalBorderWidth(text: string): string | null {
  var tokens = text.trim().split(/\s+/);
  if (tokens.length === 0 || tokens.length > 4) return null;
  var out: string[] = [];
  for (var i = 0; i < tokens.length; i++) {
    var lower = tokens[i]!.toLowerCase();
    if (lower === 'auto') {
      out.push('auto');
      continue;
    }
    var numeric = /^([+-]?(?:\d+(?:\.\d+)?|\.\d+))$/.exec(tokens[i]!);
    if (numeric !== null) {
      if (Number(tokens[i]) < 0) return null;
      out.push(String(Number(tokens[i])));
      continue;
    }
    var length = canonicalMaskLength(tokens[i]!);
    if (length === null || /^-/.test(length)) return null;
    out.push(length);
  }
  return out.join(' ');
}

export function prepareMaskDeclaration(name: string, text: string): string | null | undefined {
  if (MASK_PROPERTIES[name] !== true) return undefined;
  var trimmed = text.trim();
  if (trimmed === '') return null;
  var lower = trimmed.toLowerCase();
  if (WIDE_KEYWORDS[lower] === true) return lower;
  if (name === 'mask-type') {
    return lower === 'alpha' || lower === 'luminance' ? lower : null;
  }
  if (name === 'mask-image') return canonicalImageList(trimmed);
  if (name === 'mask-position') {
    return canonicalPositionList(trimmed, 'specified', SPECIFIED_CTX, null);
  }
  if (name === 'mask-size') {
    return canonicalSizeList(trimmed, 'specified', SPECIFIED_CTX, null);
  }
  if (name === 'mask-repeat') return canonicalRepeatList(trimmed);
  if (name === 'mask-origin') return canonicalBoxList(trimmed, false);
  if (name === 'mask-clip') return canonicalBoxList(trimmed, true);
  if (name === 'mask-composite') {
    return canonicalKeywordList(trimmed, {
      add: true,
      subtract: true,
      intersect: true,
      exclude: true,
    });
  }
  if (name === 'mask-mode') {
    return canonicalKeywordList(trimmed, {
      'match-source': true,
      alpha: true,
      luminance: true,
    });
  }
  if (name === 'mask-border-source') {
    return canonicalImageList(trimmed);
  }
  if (name === 'mask-border-mode') {
    return lower === 'alpha' || lower === 'luminance' ? lower : null;
  }
  if (name === 'mask-border-outset') return canonicalBorderOutset(trimmed);
  if (name === 'mask-border-repeat') return canonicalRepeatBounds(trimmed);
  if (name === 'mask-border-slice') return canonicalBorderSlice(trimmed);
  if (name === 'mask-border-width') return canonicalBorderWidth(trimmed);
  return undefined;
}

function canonicalRepeatBounds(text: string): string | null {
  var tokens = text.trim().split(/\s+/);
  if (tokens.length === 0 || tokens.length > 2) return null;
  var allowed: Record<string, boolean> = {
    stretch: true,
    repeat: true,
    round: true,
    space: true,
  };
  var out: string[] = [];
  for (var i = 0; i < tokens.length; i++) {
    var lower = tokens[i]!.toLowerCase();
    if (allowed[lower] !== true) return null;
    out.push(lower);
  }
  return out.join(' ');
}

interface MaskLayer {
  image: string;
  position: string;
  size: string;
  repeat: string;
  origin: string;
  clip: string;
  composite: string;
  mode: string;
}

function parseMaskLayer(text: string): MaskLayer | null {
  var layerText = closeParens(text.trim());
  if (layerText === '') return null;
  var tokens = tokenizeLayer(layerText);
  if (tokens === null || tokens.length === 0) return null;
  var image: string | null = null;
  var positionTokens: string[] = [];
  var positionClosed = false;
  var slashUsed = false;
  var inSize = false;
  var sizeTokens: string[] = [];
  var repeatTokens: string[] = [];
  var repeatClosed = false;
  var boxes: string[] = [];
  var noClipCount = 0;
  var composite: string | null = null;
  var mode: string | null = null;

  for (var i = 0; i < tokens.length; i++) {
    var raw = tokens[i]!;
    var lower = raw.toLowerCase();
    if (lower === '/') {
      if (slashUsed || positionTokens.length === 0 || inSize) return null;
      slashUsed = true;
      inSize = true;
      positionClosed = true;
      continue;
    }
    if (inSize) {
      if (isSizeToken(raw)) {
        sizeTokens.push(raw);
        continue;
      }
      inSize = false;
    }
    if (isPositionToken(raw)) {
      if (positionClosed || slashUsed) return null;
      positionTokens.push(raw);
      continue;
    }
    if (positionTokens.length > 0) positionClosed = true;
    if (lower === 'none' || isFunctionImage(raw)) {
      if (image !== null) return null;
      image = lower === 'none' ? 'none' : quoteUrlToken(raw);
      continue;
    }
    if (BOX_KEYWORDS[lower] === true || lower === 'no-clip' || lower === 'margin-box') {
      if (lower === 'margin-box') return null;
      if (lower === 'no-clip') {
        noClipCount++;
        if (noClipCount > 1) return null;
      } else {
        boxes.push(lower);
        if (boxes.length > 2) return null;
      }
      if (boxes.length + noClipCount > 2) return null;
      if (noClipCount > 0 && boxes.length > 1) return null;
      continue;
    }
    if (
      lower === 'add' ||
      lower === 'subtract' ||
      lower === 'intersect' ||
      lower === 'exclude'
    ) {
      if (composite !== null) return null;
      composite = lower;
      continue;
    }
    if (lower === 'alpha' || lower === 'luminance' || lower === 'match-source') {
      if (mode !== null) return null;
      mode = lower;
      continue;
    }
    if (lower === 'repeat' || lower === 'space' || lower === 'round' || lower === 'no-repeat' || lower === 'repeat-x' || lower === 'repeat-y') {
      if (repeatClosed) return null;
      repeatTokens.push(raw);
      continue;
    }
    return null;
  }
  if (repeatTokens.length > 2) return null;
  if (inSize && sizeTokens.length === 0) return null;
  // Close component runs that already have tokens.
  if (repeatTokens.length > 0) {
    // Validate count and syntax below.
  }
  if (positionTokens.length > 0) {
    // No trailing validation needed here.
  }

  var position = '0% 0%';
  if (positionTokens.length > 0) {
    var parsedPosition = normalizeMaskPositionLayer(
      positionTokens.join(' '),
      'specified',
      SPECIFIED_CTX,
      null,
    );
    if (parsedPosition === null) return null;
    position = parsedPosition;
  } else if (slashUsed) {
    return null;
  }
  var size = 'auto';
  if (slashUsed) {
    if (sizeTokens.length === 0) return null;
    var parsedSize = canonicalSizeLayer(
      sizeTokens.join(' '),
      'specified',
      SPECIFIED_CTX,
      null,
    );
    if (parsedSize === null) return null;
    size = parsedSize;
  }
  var repeat = 'repeat';
  if (repeatTokens.length > 0) {
    var parsedRepeat = canonicalRepeatLayer(repeatTokens.join(' '));
    if (parsedRepeat === null) return null;
    repeat = parsedRepeat;
  }
  // Reject two separate repeat runs like "repeat-y repeat-x" that still form a
  // pair; canonicalRepeatLayer handles valid pairs and rejects repeat-x pairs.
  var origin = 'border-box';
  var clip = 'border-box';
  if (boxes.length === 1 && noClipCount === 0) {
    origin = boxes[0]!;
    clip = boxes[0]!;
  } else if (boxes.length === 2) {
    origin = boxes[0]!;
    clip = boxes[1]!;
  } else if (noClipCount > 0) {
    origin = boxes.length > 0 ? boxes[0]! : 'border-box';
    clip = 'no-clip';
  }
  return {
    image: image === null ? 'none' : image,
    position: position,
    size: size,
    repeat: repeat,
    origin: origin,
    clip: clip,
    composite: composite === null ? 'add' : composite,
    mode: mode === null ? 'match-source' : mode,
  };
}

export function expandMaskShorthand(text: string): Array<[string, string]> | null {
  var trimmed = text.trim();
  if (trimmed === '') return null;
  var lower = trimmed.toLowerCase();
  if (WIDE_KEYWORDS[lower] === true) {
    return MASK_SHORTHAND_LONGHANDS.map(function (name): [string, string] {
      return [name, lower];
    });
  }
  var normalized = closeParens(trimmed);
  var rawLayers = splitLayers(normalized);
  if (rawLayers === null || rawLayers.length === 0) return null;
  var layers: MaskLayer[] = [];
  for (var i = 0; i < rawLayers.length; i++) {
    var layer = parseMaskLayer(rawLayers[i]!);
    if (layer === null) return null;
    layers.push(layer);
  }
  var images: string[] = [];
  var positions: string[] = [];
  var sizes: string[] = [];
  var repeats: string[] = [];
  var origins: string[] = [];
  var clips: string[] = [];
  var composites: string[] = [];
  var modes: string[] = [];
  for (var l = 0; l < layers.length; l++) {
    images.push(layers[l]!.image);
    positions.push(layers[l]!.position);
    sizes.push(layers[l]!.size);
    repeats.push(layers[l]!.repeat);
    origins.push(layers[l]!.origin);
    clips.push(layers[l]!.clip);
    composites.push(layers[l]!.composite);
    modes.push(layers[l]!.mode);
  }
  return [
    ['mask-image', images.join(', ')],
    ['mask-position', positions.join(', ')],
    ['mask-size', sizes.join(', ')],
    ['mask-repeat', repeats.join(', ')],
    ['mask-origin', origins.join(', ')],
    ['mask-clip', clips.join(', ')],
    ['mask-composite', composites.join(', ')],
    ['mask-mode', modes.join(', ')],
    ['mask-border-source', 'none'],
    ['mask-border-outset', '0'],
    ['mask-border-repeat', 'stretch'],
    ['mask-border-slice', '0'],
    ['mask-border-width', 'auto'],
  ];
}

function splitLonghandLayers(value: string): string[] {
  if (value === '') return [];
  var layers = splitLayers(value);
  if (layers === null) return [value];
  return layers.map(function (layer) {
    return layer.trim();
  });
}

function serializeMaskLayer(
  image: string,
  position: string,
  size: string,
  repeat: string,
  origin: string,
  clip: string,
  composite: string,
  mode: string,
): string {
  var parts: string[] = [];
  if (image !== 'none' && image !== '') parts.push(image);
  if (size !== 'auto' && size !== '') {
    parts.push((position === '' ? '0% 0%' : position) + ' / ' + size);
  } else if (position !== '' && position !== '0% 0%') {
    parts.push(position);
  }
  if (repeat !== 'repeat' && repeat !== '') parts.push(repeat);
  if (origin === clip) {
    if (origin !== 'border-box' && origin !== '') parts.push(origin);
  } else if (origin === 'border-box' && clip === 'no-clip') {
    parts.push('no-clip');
  } else {
    if (origin !== '') parts.push(origin);
    if (clip !== '') parts.push(clip);
  }
  if (composite !== 'add' && composite !== '') parts.push(composite);
  if (mode !== 'match-source' && mode !== '') parts.push(mode);
  if (parts.length === 0) return 'none';
  return parts.join(' ');
}

function sanitizeLonghandLayer(name: string, value: string): string {
  if (value === '') return value;
  var canonical: string | null;
  if (name === 'mask-image') canonical = canonicalImageList(value);
  else if (name === 'mask-position') {
    canonical = canonicalPositionList(value, 'specified', SPECIFIED_CTX, null);
    if (canonical === null) return '0% 0%';
  } else if (name === 'mask-size') {
    canonical = canonicalSizeList(value, 'specified', SPECIFIED_CTX, null);
    if (canonical === null) return 'auto';
  } else if (name === 'mask-repeat') {
    canonical = canonicalRepeatList(value);
    if (canonical === null) return 'repeat';
  } else if (name === 'mask-origin') {
    canonical = canonicalBoxList(value, false);
    if (canonical === null) return 'border-box';
  } else if (name === 'mask-clip') {
    canonical = canonicalBoxList(value, true);
    if (canonical === null) return 'border-box';
  } else if (name === 'mask-composite') {
    canonical = canonicalKeywordList(value, {
      add: true,
      subtract: true,
      intersect: true,
      exclude: true,
    });
    if (canonical === null) return 'add';
  } else {
    canonical = canonicalKeywordList(value, {
      'match-source': true,
      alpha: true,
      luminance: true,
    });
    if (canonical === null) return 'match-source';
  }
  if (canonical === null) return name === 'mask-image' ? 'none' : 'none';
  return canonical;
}

export function maskShorthandValue(get: (longhand: string) => string): string {
  var longhandLayers: string[][] = [];
  for (var i = 0; i < MASK_LONGHANDS.length; i++) {
    var rawLonghand = get(MASK_LONGHANDS[i]!);
    if (rawLonghand === '') return '';
    var value = sanitizeLonghandLayer(MASK_LONGHANDS[i]!, rawLonghand);
    if (value === '') return '';
    longhandLayers.push(splitLonghandLayers(value));
  }
  var count = 0;
  for (var c = 0; c < longhandLayers.length; c++) {
    if (longhandLayers[c]!.length > count) count = longhandLayers[c]!.length;
  }
  if (count === 0) return '';
  var out: string[] = [];
  for (var layerIndex = 0; layerIndex < count; layerIndex++) {
    var values: string[] = [];
    for (var p = 0; p < longhandLayers.length; p++) {
      var arr = longhandLayers[p]!;
      if (arr.length === count) values.push(arr[layerIndex]!);
      else if (arr.length === 1) values.push(arr[0]!);
      else return '';
    }
    var layer = serializeMaskLayer(
      values[0]!,
      values[1]!,
      values[2]!,
      values[3]!,
      values[4]!,
      values[5]!,
      values[6]!,
      values[7]!,
    );
    out.push(layer);
  }
  return out.join(', ');
}

export function finalizeMaskValues(
  items: StyleItem[],
  ctx: StyleCtx,
  element: Element | null,
): void {
  var lineHeight = ctx.lineHeight !== undefined ? ctx.lineHeight : (ctx.fontSize ?? 16) * 1.2;
  for (var lhIndex = 0; lhIndex < items.length; lhIndex++) {
    if (items[lhIndex]!.name !== 'line-height') continue;
    var lhRaw = String(items[lhIndex]!.value).trim().toLowerCase();
    var fontSize = ctx.fontSize ?? 16;
    if (lhRaw === 'normal' || lhRaw === '') break;
    if (/^[+]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(lhRaw)) {
      lineHeight = Number(lhRaw) * fontSize;
    } else if (lhRaw.charAt(lhRaw.length - 1) === '%') {
      var lhPercent = Number(lhRaw.slice(0, -1));
      if (isFinite(lhPercent)) lineHeight = (lhPercent * fontSize) / 100;
    } else {
      var lhPx = resolveMaskLength(lhRaw, ctx, element);
      if (lhPx !== null && /px$/.test(lhPx)) lineHeight = Number(lhPx.slice(0, -2));
    }
    break;
  }
  var maskCtx = {
    fontSize: ctx.fontSize,
    rootFontSize: ctx.rootFontSize,
    lineHeight: lineHeight,
    rootLineHeight: ctx.rootLineHeight,
    viewport: ctx.viewport,
  } as StyleCtx;
  for (var i = 0; i < items.length; i++) {
    var item = items[i]!;
    var name = item.name;
    if (MASK_PROPERTIES[name] !== true) continue;
    var value = String(item.value).trim();
    if (value === '') continue;
    var lower = value.toLowerCase();
    if (WIDE_KEYWORDS[lower] === true) continue;
    if (name === 'mask-image') {
      item.value = computedContentFromRaw(value, maskCtx);
      continue;
    }
    if (name === 'mask-position') {
      var computedPosition = canonicalPositionList(value, 'computed', maskCtx, element);
      if (computedPosition !== null) item.value = computedPosition;
      continue;
    }
    if (name === 'mask-size') {
      var computedSize = canonicalSizeList(value, 'computed', maskCtx, element);
      if (computedSize !== null) item.value = computedSize;
      continue;
    }
    if (name === 'mask-repeat') {
      var computedRepeat = canonicalRepeatList(value);
      if (computedRepeat !== null) item.value = computedRepeat;
      continue;
    }
    if (name === 'mask-origin') {
      var computedOrigin = canonicalBoxList(value, false);
      if (computedOrigin !== null) item.value = computedOrigin;
      continue;
    }
    if (name === 'mask-clip') {
      var computedClip = canonicalBoxList(value, true);
      if (computedClip !== null) item.value = computedClip;
      continue;
    }
    if (name === 'mask-composite') {
      var computedComposite = canonicalKeywordList(value, {
        add: true,
        subtract: true,
        intersect: true,
        exclude: true,
      });
      if (computedComposite !== null) item.value = computedComposite;
      continue;
    }
    if (name === 'mask-mode') {
      var computedMode = canonicalKeywordList(value, {
        'match-source': true,
        alpha: true,
        luminance: true,
      });
      if (computedMode !== null) item.value = computedMode;
      continue;
    }
    if (name === 'mask-type') {
      if (lower === 'alpha' || lower === 'luminance') item.value = lower;
      continue;
    }
  }
}
