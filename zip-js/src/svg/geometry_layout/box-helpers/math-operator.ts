// The MathML Core operator dictionary and its resolution rules.
//
// The table is project data copied from the W3C MathML Core operator
// dictionary (the spec's operator-dictionary table). It is embedded at build
// time and is never read from the upstream test suite at runtime.

import rawDictionary from './operator-dictionary.json';

export interface OperatorEntry {
  lspace?: number;
  rspace?: number;
  largeop?: boolean;
  movablelimits?: boolean;
  stretchy?: boolean;
  symmetric?: boolean;
  accent?: boolean;
  horizontal?: boolean;
}

interface OperatorDictionaryFile {
  dictionary: Record<string, OperatorEntry>;
}

const DICTIONARY = (rawDictionary as OperatorDictionaryFile).dictionary;
const OVERLAY_SUFFIXES = [0x0338, 0x20d2];

function lookupForm(text: string, form: string): OperatorEntry | null {
  const exact = text + ' ' + form;
  if (Object.prototype.hasOwnProperty.call(DICTIONARY, exact)) return DICTIONARY[exact]!;
  const points = Array.from(text);
  if (points.length === 2 && OVERLAY_SUFFIXES.indexOf(points[1]!.charCodeAt(0)) !== -1) {
    const base = points[0]! + ' ' + form;
    if (Object.prototype.hasOwnProperty.call(DICTIONARY, base)) return DICTIONARY[base]!;
  }
  return null;
}

// Reads one dictionary entry for an operator text and form. When the form has
// no entry, fall back to infix, then prefix, then postfix.
export function operatorEntryFor(text: string, form: string): OperatorEntry | null {
  if (text === '') return null;
  const order = [form, 'infix', 'prefix', 'postfix'];
  for (let index = 0; index < order.length; index++) {
    const candidate = order[index]!;
    if (index > 0 && candidate === form) continue;
    const entry = lookupForm(text, candidate);
    if (entry !== null) return entry;
  }
  return null;
}

// Reads a spacing value in MathML math units (1/18 em), with the default 5.
export function operatorSpaceUnits(entry: OperatorEntry | null, name: 'lspace' | 'rspace'): number {
  const value = entry === null ? undefined : entry[name];
  return typeof value === 'number' && isFinite(value) ? value : 5;
}
