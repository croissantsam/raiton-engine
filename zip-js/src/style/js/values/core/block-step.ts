// Parsing, expansion and serialization of the CSS Rhythm block-step
// properties: `block-step-size`, `block-step-insert`, `block-step-align`,
// `block-step-round` and the `block-step` shorthand.

import { splitValueTokens } from './env';
import { normalizeLength } from './normalize-length';
import type { SvgDef } from './state';

var WIDE = /^(?:inherit|initial|unset|revert|revert-layer)$/;

var BLOCK_STEP_SIZE_DEF = {
  kind: 'length',
  allowUnitlessZero: true,
  allowPercent: false,
  nonneg: true,
  initial: 'none',
} as unknown as SvgDef;

var BLOCK_STEP_INSERTS = ['margin-box', 'padding-box', 'content-box'];
var BLOCK_STEP_ALIGNS = ['auto', 'center', 'start', 'end'];
var BLOCK_STEP_ROUNDS = ['up', 'down', 'nearest'];

var BLOCK_STEP_LONGHANDS = [
  'block-step-size',
  'block-step-insert',
  'block-step-align',
  'block-step-round',
];

function keywordValue(text: string, allowed: string[]): string | null {
  var trimmed = text.trim();
  var lower = trimmed.toLowerCase();
  if (lower === '') return null;
  if (WIDE.test(lower)) return lower;
  if (/var\(|env\(|attr\(/i.test(lower)) return trimmed;
  if (allowed.indexOf(lower) === -1) return null;
  return lower;
}

function sizeValue(text: string): string | null {
  var trimmed = text.trim();
  var lower = trimmed.toLowerCase();
  if (lower === '') return null;
  if (WIDE.test(lower)) return lower;
  if (/var\(|env\(|attr\(/i.test(lower)) return trimmed;
  if (lower === 'none') return 'none';
  return normalizeLength(BLOCK_STEP_SIZE_DEF, trimmed, 'specified');
}

function serializeBlockStep(size: string, insert: string, align: string, round: string): string {
  if (size === '' || insert === '' || align === '' || round === '') return '';
  var lowerInsert = insert.toLowerCase();
  var lowerAlign = align.toLowerCase();
  var lowerRound = round.toLowerCase();
  if (WIDE.test(size.toLowerCase())) {
    if (size === insert && size === align && size === round) return size;
    return '';
  }
  if (WIDE.test(lowerInsert) || WIDE.test(lowerAlign) || WIDE.test(lowerRound)) return '';
  var parts: string[] = [];
  if (size.toLowerCase() !== 'none') parts.push(size);
  if (lowerInsert !== 'margin-box') parts.push(insert);
  if (lowerAlign !== 'auto') parts.push(align);
  if (lowerRound !== 'up') parts.push(round);
  return parts.length === 0 ? 'none' : parts.join(' ');
}

export function blockStepShorthandValue(get: (longhand: string) => string): string {
  return serializeBlockStep(
    get('block-step-size'),
    get('block-step-insert'),
    get('block-step-align'),
    get('block-step-round'),
  );
}

export function expandBlockStepShorthand(text: string): Array<[string, string]> | null {
  var trimmed = text.trim();
  var lower = trimmed.toLowerCase();
  if (trimmed === '') return null;
  if (WIDE.test(lower)) {
    return [
      ['block-step-size', lower],
      ['block-step-insert', lower],
      ['block-step-align', lower],
      ['block-step-round', lower],
    ];
  }
  if (/var\(|env\(|attr\(/i.test(lower)) return null;
  var tokens = splitValueTokens(trimmed);
  if (tokens.length === 0 || tokens.length > 4) return null;
  var size: string | null = null;
  var insert: string | null = null;
  var align: string | null = null;
  var round: string | null = null;
  for (var index = 0; index < tokens.length; index++) {
    var token = tokens[index]!;
    var tokenLower = token.toLowerCase();
    if (BLOCK_STEP_INSERTS.indexOf(tokenLower) !== -1) {
      if (insert !== null) return null;
      insert = tokenLower;
    } else if (BLOCK_STEP_ALIGNS.indexOf(tokenLower) !== -1) {
      if (align !== null) return null;
      align = tokenLower;
    } else if (BLOCK_STEP_ROUNDS.indexOf(tokenLower) !== -1) {
      if (round !== null) return null;
      round = tokenLower;
    } else {
      if (size !== null) return null;
      var parsedSize = sizeValue(token);
      if (parsedSize === null) return null;
      size = parsedSize;
    }
  }
  return [
    ['block-step-size', size === null ? 'none' : size],
    ['block-step-insert', insert === null ? 'margin-box' : insert],
    ['block-step-align', align === null ? 'auto' : align],
    ['block-step-round', round === null ? 'up' : round],
  ];
}

export function prepareBlockStepDeclaration(name: string, text: string): string | null | undefined {
  if (name === 'block-step-size') return sizeValue(text);
  if (name === 'block-step-insert') return keywordValue(text, BLOCK_STEP_INSERTS);
  if (name === 'block-step-align') return keywordValue(text, BLOCK_STEP_ALIGNS);
  if (name === 'block-step-round') return keywordValue(text, BLOCK_STEP_ROUNDS);
  if (name === 'block-step') {
    var expansion = expandBlockStepShorthand(text);
    if (expansion === null) return null;
    var values: Record<string, string> = {};
    for (var index = 0; index < expansion.length; index++) {
      values[expansion[index]![0]] = expansion[index]![1];
    }
    return serializeBlockStep(
      values['block-step-size']!,
      values['block-step-insert']!,
      values['block-step-align']!,
      values['block-step-round']!,
    );
  }
  return undefined;
}

export { BLOCK_STEP_LONGHANDS };
