export type MathToken =
  | { type: 'number'; number: number; unit: string }
  | { type: 'word'; word: string }
  | { type: 'op'; op: string };

export type MathNode =
  | { kind: 'num'; value: number; unit: string }
  | { kind: 'word'; word: string }
  | { kind: 'call'; name: string; args: MathNode[] }
  | { kind: 'neg'; operand: MathNode }
  | { kind: 'group'; node: MathNode }
  | { kind: 'op'; op: string; left: MathNode; right: MathNode };

export type SumTerm = { sign: number; node: CNode };

export type CNode =
  | { kind: 'num'; value: number; unit: string }
  | { kind: 'word'; word: string }
  | { kind: 'call'; name: string; args: CNode[] }
  | { kind: 'sum'; terms: SumTerm[] }
  | { kind: 'product'; factors: CNode[] }
  | { kind: 'quotient'; left: CNode; right: CNode }
  | { kind: 'group'; node: CNode }
  | { kind: 'neg'; node: CNode };

export var ABSOLUTE_LENGTHS: Record<string, number> = {
  px: 1,
  cm: 96 / 2.54,
  mm: 96 / 25.4,
  q: 96 / 101.6,
  in: 96,
  pt: 96 / 72,
  pc: 16,
};

export var ANGLE_FACTORS: Record<string, number> = {
  deg: 1,
  rad: 180 / Math.PI,
  grad: 0.9,
  turn: 360,
};

export var TIME_FACTORS: Record<string, number> = { s: 1, ms: 0.001 };

export var RESOLUTION_FACTORS: Record<string, number> = {
  dppx: 1,
  x: 1,
  dpi: 1 / 96,
  dpcm: 2.54 / 96,
};
