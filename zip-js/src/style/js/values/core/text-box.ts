// Parsing and serialization of `text-box-trim`, `text-box-edge` and the
// `text-box` shorthand.

import { splitValueTokens } from './env';
import { WIDE_KEYWORDS } from './declaration-grammars';

var TRIM_KEYWORDS: Record<string, boolean> = {
  none: true,
  'trim-start': true,
  'trim-end': true,
  'trim-both': true,
};

var SHARED_EDGES: Record<string, boolean> = {
  text: true,
  ideographic: true,
  'ideographic-ink': true,
};

var OVER_EDGES: Record<string, boolean> = {
  text: true,
  cap: true,
  ex: true,
  ideographic: true,
  'ideographic-ink': true,
};

var UNDER_EDGES: Record<string, boolean> = {
  text: true,
  alphabetic: true,
  ideographic: true,
  'ideographic-ink': true,
};

var SINGLE_EDGES: Record<string, boolean> = {
  cap: true,
  ex: true,
  alphabetic: true,
};

function canonicalEdgePair(over: string, under: string): string | null {
  if (OVER_EDGES[over] !== true || UNDER_EDGES[under] !== true) return null;
  if (over === under) return over;
  if (under === 'text' && (over === 'cap' || over === 'ex')) return over;
  if (over === 'text' && under === 'alphabetic') return under;
  return over + ' ' + under;
}

export function prepareTextBoxEdgeValue(text: string): string | null {
  var lower = text.trim().toLowerCase();
  if (lower === '') return null;
  if (WIDE_KEYWORDS[lower] === true) return lower;
  var tokens = lower.split(/\s+/);
  if (tokens.length === 1) {
    var single = tokens[0]!;
    if (single === 'auto') return 'auto';
    if (SHARED_EDGES[single] === true || SINGLE_EDGES[single] === true) return single;
    return null;
  }
  if (tokens.length !== 2) return null;
  return canonicalEdgePair(tokens[0]!, tokens[1]!);
}

export function prepareTextBoxTrimValue(text: string): string | null {
  var lower = text.trim().toLowerCase();
  if (lower === '') return null;
  if (WIDE_KEYWORDS[lower] === true) return lower;
  return TRIM_KEYWORDS[lower] === true ? lower : null;
}

function parseTextBoxShorthand(text: string): [string, string] | null {
  var trimmed = text.trim();
  var lower = trimmed.toLowerCase();
  if (lower === '') return null;
  if (WIDE_KEYWORDS[lower] === true) return [lower, lower];
  if (lower === 'normal') return ['none', 'auto'];
  var tokens = splitValueTokens(trimmed);
  if (tokens.length === 0 || tokens.length > 3) return null;
  for (var i = 0; i < tokens.length; i++) tokens[i] = tokens[i]!.toLowerCase();
  var trimValue: string | null = null;
  var trimIndex = -1;
  for (var t = 0; t < tokens.length; t++) {
    if (tokens[t] === 'normal') return null;
    if (TRIM_KEYWORDS[tokens[t]!] === true) {
      if (trimValue !== null) return null;
      trimValue = tokens[t]!;
      trimIndex = t;
    }
  }
  if (trimValue !== null && trimIndex !== 0 && trimIndex !== tokens.length - 1) return null;
  var edgeTokens: string[] = [];
  for (var e = 0; e < tokens.length; e++) {
    if (e !== trimIndex) edgeTokens.push(tokens[e]!);
  }
  var edgeValue: string;
  if (edgeTokens.length === 0) {
    edgeValue = 'auto';
  } else {
    var edgeParsed = prepareTextBoxEdgeValue(edgeTokens.join(' '));
    if (edgeParsed === null) return null;
    edgeValue = edgeParsed;
  }
  if (trimValue === null) trimValue = 'trim-both';
  return [trimValue, edgeValue];
}

export function expandTextBoxShorthand(text: string): Array<[string, string]> | null {
  var parsed = parseTextBoxShorthand(text);
  if (parsed === null) return null;
  return [
    ['text-box-trim', parsed[0]],
    ['text-box-edge', parsed[1]],
  ];
}

export function textBoxShorthandValue(get: (longhand: string) => string): string {
  var trim = get('text-box-trim');
  var edge = get('text-box-edge');
  if (trim === '' || edge === '') return '';
  if (WIDE_KEYWORDS[trim.toLowerCase()] === true || WIDE_KEYWORDS[edge.toLowerCase()] === true) {
    return '';
  }
  if (trim === 'none' && edge === 'auto') return 'normal';
  if (edge === 'auto') return trim;
  if (trim === 'trim-both') return edge;
  return trim + ' ' + edge;
}
