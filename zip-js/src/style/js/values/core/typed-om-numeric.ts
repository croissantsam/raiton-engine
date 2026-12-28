import {
  CSSKeywordValue,
  CSSNumericValue,
  CSSStyleValue,
  CSSUnitValue,
  CSSUnparsedValue,
  CSSVariableReferenceValue,
} from './computed-style';

interface UnitValueRecord {
  value: number;
  unit: string;
}

interface InternalType {
  base: Record<string, number>;
  percent: number;
  hint: string | null;
}

interface MathRecord {
  values?: unknown[];
  value?: unknown;
  lower?: unknown;
  upper?: unknown;
  _numericType?: InternalType;
}

interface EvalResult {
  dims: Record<string, number>;
  factor: number;
}

interface UnitInfo {
  dims: Record<string, number>;
  factor: number;
  resolvable: boolean;
}

var EMPTY_TYPE: InternalType = { base: {}, percent: 0, hint: null };

var ABSOLUTE_LENGTHS: Record<string, number> = {
  px: 1,
  in: 96,
  cm: 96 / 2.54,
  mm: 96 / 25.4,
  q: 96 / 101.6,
  pt: 96 / 72,
  pc: 16,
};

var RELATIVE_LENGTHS: Record<string, boolean> = {
  em: true,
  ex: true,
  ch: true,
  ic: true,
  rem: true,
  lh: true,
  rlh: true,
  vw: true,
  vh: true,
  vi: true,
  vb: true,
  vmin: true,
  vmax: true,
  svw: true,
  svh: true,
  lvw: true,
  lvh: true,
  dvw: true,
  dvh: true,
  cqw: true,
  cqh: true,
  cqi: true,
  cqb: true,
  cqmin: true,
  cqmax: true,
  cap: true,
};

var ANGLE_FACTORS: Record<string, number> = {
  deg: 1,
  grad: 0.9,
  rad: 180 / Math.PI,
  turn: 360,
};

var TIME_FACTORS: Record<string, number> = { s: 1, ms: 0.001 };
var FREQUENCY_FACTORS: Record<string, number> = { hz: 1, khz: 1000 };
var RESOLUTION_FACTORS: Record<string, number> = { dpi: 1, dpcm: 2.54, dppx: 96 };

function syntaxError(message: string): unknown {
  var ErrorCtor = (
    globalThis as unknown as {
      DOMException?: new (m: string, n: string) => unknown;
    }
  ).DOMException;
  if (typeof ErrorCtor === 'function') {
    try {
      return new ErrorCtor(message, 'SyntaxError');
    } catch (ignored) {}
  }
  var error = new Error(message) as Error & { name?: string };
  error.name = 'SyntaxError';
  return error;
}

function unitType(unit: string): InternalType {
  var name = unit.toLowerCase();
  if (name === 'number') return { base: {}, percent: 0, hint: null };
  if (name === 'percent') return { base: {}, percent: 1, hint: null };
  if (ABSOLUTE_LENGTHS[name] !== undefined || RELATIVE_LENGTHS[name]) {
    return { base: { length: 1 }, percent: 0, hint: null };
  }
  if (ANGLE_FACTORS[name] !== undefined) return { base: { angle: 1 }, percent: 0, hint: null };
  if (TIME_FACTORS[name] !== undefined) return { base: { time: 1 }, percent: 0, hint: null };
  if (FREQUENCY_FACTORS[name] !== undefined) {
    return { base: { frequency: 1 }, percent: 0, hint: null };
  }
  if (RESOLUTION_FACTORS[name] !== undefined) {
    return { base: { resolution: 1 }, percent: 0, hint: null };
  }
  if (name === 'fr') return { base: { flex: 1 }, percent: 0, hint: null };
  return { base: {}, percent: 0, hint: null };
}

function unitInfo(unit: string): UnitInfo {
  var name = unit.toLowerCase();
  if (ABSOLUTE_LENGTHS[name] !== undefined) {
    return { dims: { length: 1 }, factor: ABSOLUTE_LENGTHS[name]!, resolvable: true };
  }
  if (RELATIVE_LENGTHS[name]) {
    return { dims: { length: 1 }, factor: 1, resolvable: false };
  }
  if (ANGLE_FACTORS[name] !== undefined) {
    return { dims: { angle: 1 }, factor: ANGLE_FACTORS[name]!, resolvable: true };
  }
  if (TIME_FACTORS[name] !== undefined) {
    return { dims: { time: 1 }, factor: TIME_FACTORS[name]!, resolvable: true };
  }
  if (FREQUENCY_FACTORS[name] !== undefined) {
    return { dims: { frequency: 1 }, factor: FREQUENCY_FACTORS[name]!, resolvable: true };
  }
  if (RESOLUTION_FACTORS[name] !== undefined) {
    return { dims: { resolution: 1 }, factor: RESOLUTION_FACTORS[name]!, resolvable: true };
  }
  if (name === 'fr') return { dims: { flex: 1 }, factor: 1, resolvable: true };
  if (name === 'percent') return { dims: { percent: 1 }, factor: 1, resolvable: true };
  return { dims: {}, factor: 1, resolvable: true };
}

function cloneType(type: InternalType): InternalType {
  var base: Record<string, number> = {};
  for (var key in type.base) {
    if (Object.prototype.hasOwnProperty.call(type.base, key) && type.base[key] !== 0) {
      base[key] = type.base[key]!;
    }
  }
  return { base: base, percent: type.percent || 0, hint: type.hint };
}

function baseKeys(a: InternalType): string[] {
  var keys: Record<string, boolean> = {};
  for (var key in a.base) {
    if (a.base[key]) keys[key] = true;
  }
  return Object.keys(keys);
}

function addTypes(a: InternalType, b: InternalType): InternalType {
  if (a.hint !== null && b.hint !== null && a.hint !== b.hint) {
    throw new TypeError('Incompatible numeric types.');
  }
  var hasPercentA = a.percent !== 0;
  var hasPercentB = b.percent !== 0;
  var hint = a.hint !== null ? a.hint : b.hint;
  var aKeys = baseKeys(a);
  var bKeys = baseKeys(b);
  if (hint === null && (hasPercentA || hasPercentB)) {
    if (hasPercentA && hasPercentB) {
      if (aKeys.length === 0 && bKeys.length === 0) {
        var bothPercent = cloneType(a);
        bothPercent.percent = a.percent + b.percent;
        return bothPercent;
      }
      throw new TypeError('Incompatible numeric types.');
    }
    var percentSide = hasPercentA ? a : b;
    var baseSide = hasPercentA ? b : a;
    var sideKeys = baseKeys(baseSide);
    if (percentSide.hint !== null) {
      hint = percentSide.hint;
    } else if (sideKeys.length === 1 && baseSide.base[sideKeys[0]!] === 1) {
      hint = sideKeys[0]!;
    } else {
      throw new TypeError('Incompatible numeric types.');
    }
  }
  var result: InternalType = { base: {}, percent: 0, hint: hint };
  var keys: Record<string, boolean> = {};
  for (var index = 0; index < aKeys.length; index++) keys[aKeys[index]!] = true;
  for (var index = 0; index < bKeys.length; index++) keys[bKeys[index]!] = true;
  var allKeys = Object.keys(keys);
  for (var at = 0; at < allKeys.length; at++) {
    var key = allKeys[at]!;
    var ae = a.base[key] || 0;
    var be = b.base[key] || 0;
    if (hint !== null && (hasPercentA || hasPercentB)) {
      if (key === hint) {
        result.base[key] = Math.max(ae, be);
      } else if (ae !== be) {
        throw new TypeError('Incompatible numeric types.');
      } else if (ae !== 0) {
        result.base[key] = ae;
      }
    } else if (ae !== be) {
      throw new TypeError('Incompatible numeric types.');
    } else if (ae !== 0) {
      result.base[key] = ae;
    }
  }
  if (hint !== null && result.base[hint] === undefined) {
    result.base[hint] = 1;
  }
  return result;
}

function multiplyTypes(a: InternalType, b: InternalType): InternalType {
  if (a.hint !== null && b.hint !== null && a.hint !== b.hint) {
    throw new TypeError('Incompatible percent hints.');
  }
  var hint = a.hint !== null ? a.hint : b.hint;
  var result: InternalType = { base: {}, percent: 0, hint: hint };
  var keys = baseKeys(a);
  var bKeys = baseKeys(b);
  for (var index = 0; index < bKeys.length; index++) {
    if (keys.indexOf(bKeys[index]!) === -1) keys.push(bKeys[index]!);
  }
  for (var at = 0; at < keys.length; at++) {
    var key = keys[at]!;
    var exponent = (a.base[key] || 0) + (b.base[key] || 0);
    if (exponent !== 0) result.base[key] = exponent;
  }
  if (hint === null && (a.percent !== 0 || b.percent !== 0)) {
    result.percent = a.percent + b.percent;
  }
  return result;
}

function invertType(type: InternalType): InternalType {
  var result: InternalType = { base: {}, percent: 0, hint: type.hint };
  for (var key in type.base) {
    if (type.base[key]) result.base[key] = -type.base[key]!;
  }
  if (type.percent) result.percent = -type.percent;
  return result;
}

function isNumeric(value: unknown): value is CSSUnitValue | MathRecord {
  return (
    value instanceof CSSUnitValue ||
    value instanceof CSSMathSum ||
    value instanceof CSSMathProduct ||
    value instanceof CSSMathMin ||
    value instanceof CSSMathMax ||
    value instanceof CSSMathClamp ||
    value instanceof CSSMathNegate ||
    value instanceof CSSMathInvert
  );
}

function numericType(value: unknown): InternalType {
  if (value instanceof CSSUnitValue) return unitType(value.unit);
  var record = value as MathRecord;
  if (record._numericType !== undefined) return cloneType(record._numericType);
  return cloneType(EMPTY_TYPE);
}

function flattenType(type: InternalType): Record<string, unknown> {
  var result: Record<string, unknown> = {};
  for (var key in type.base) {
    if (type.base[key]) result[key] = type.base[key]!;
  }
  if (type.percent) result['percent'] = type.percent;
  if (type.hint !== null) result['percentHint'] = type.hint;
  return result;
}

function toNumeric(value: unknown): CSSUnitValue | MathRecord {
  if (typeof value === 'number') {
    return new (CSSUnitValue as unknown as new (v: number, u: string) => CSSUnitValue)(
      value,
      'number',
    );
  }
  if (isNumeric(value)) return value;
  throw new TypeError('The value must be a CSSNumericValue or a number.');
}

function storeType(record: MathRecord, type: InternalType): void {
  record._numericType = cloneType(type);
}

function variadicType(values: unknown[], kind: string): InternalType {
  var type: InternalType | null = null;
  for (var index = 0; index < values.length; index++) {
    var current = numericType(values[index]);
    if (type === null) {
      type = current;
      continue;
    }
    if (kind === 'product') type = multiplyTypes(type, current);
    else type = addTypes(type, current);
  }
  return type === null ? cloneType(EMPTY_TYPE) : type;
}

function hasNewTarget(thisValue: unknown, ctor: unknown): boolean {
  return thisValue instanceof (ctor as { prototype: object });
}

function illegalConstructor(name: string): never {
  throw new TypeError("Failed to construct '" + name + "': Illegal constructor");
}

export function CSSMathValue(this: unknown): never {
  return illegalConstructor('CSSMathValue');
}

export function CSSMathSum(this: MathRecord, ...args: unknown[]) {
  if (!hasNewTarget(this, CSSMathSum)) {
    throw new TypeError("Failed to construct 'CSSMathSum': Please use the 'new' operator.");
  }
  if (args.length === 0) throw syntaxError('CSSMathSum requires at least one value.');
  var values = args.map(toNumeric);
  storeType(this, variadicType(values, 'sum'));
  this.values = values;
}

export function CSSMathProduct(this: MathRecord, ...args: unknown[]) {
  if (!hasNewTarget(this, CSSMathProduct)) {
    throw new TypeError("Failed to construct 'CSSMathProduct': Please use the 'new' operator.");
  }
  if (args.length === 0) throw syntaxError('CSSMathProduct requires at least one value.');
  var values = args.map(toNumeric);
  storeType(this, variadicType(values, 'product'));
  this.values = values;
}

export function CSSMathMin(this: MathRecord, ...args: unknown[]) {
  if (!hasNewTarget(this, CSSMathMin)) {
    throw new TypeError("Failed to construct 'CSSMathMin': Please use the 'new' operator.");
  }
  if (args.length === 0) throw syntaxError('CSSMathMin requires at least one value.');
  var values = args.map(toNumeric);
  storeType(this, variadicType(values, 'min'));
  this.values = values;
}

export function CSSMathMax(this: MathRecord, ...args: unknown[]) {
  if (!hasNewTarget(this, CSSMathMax)) {
    throw new TypeError("Failed to construct 'CSSMathMax': Please use the 'new' operator.");
  }
  if (args.length === 0) throw syntaxError('CSSMathMax requires at least one value.');
  var values = args.map(toNumeric);
  storeType(this, variadicType(values, 'max'));
  this.values = values;
}

export function CSSMathNegate(this: MathRecord, value: unknown) {
  if (!hasNewTarget(this, CSSMathNegate)) {
    throw new TypeError("Failed to construct 'CSSMathNegate': Please use the 'new' operator.");
  }
  var argument = toNumeric(value);
  storeType(this, numericType(argument));
  this.value = argument;
}

export function CSSMathInvert(this: MathRecord, value: unknown) {
  if (!hasNewTarget(this, CSSMathInvert)) {
    throw new TypeError("Failed to construct 'CSSMathInvert': Please use the 'new' operator.");
  }
  var argument = toNumeric(value);
  storeType(this, invertType(numericType(argument)));
  this.value = argument;
}

export function CSSMathClamp(this: MathRecord, lower: unknown, value: unknown, upper: unknown) {
  if (!hasNewTarget(this, CSSMathClamp)) {
    throw new TypeError("Failed to construct 'CSSMathClamp': Please use the 'new' operator.");
  }
  if (arguments.length < 3) throw new TypeError('CSSMathClamp requires three values.');
  var low = toNumeric(lower);
  var middle = toNumeric(value);
  var high = toNumeric(upper);
  var type = addTypes(addTypes(numericType(low), numericType(middle)), numericType(high));
  storeType(this, type);
  this.lower = low;
  this.value = middle;
  this.upper = high;
}

function setOperator(ctor: { prototype: object }, operator: string): void {
  Object.defineProperty(ctor.prototype, 'operator', {
    configurable: true,
    get: function () {
      return operator;
    },
  });
}

function inheritMath(
  ctor: {
    prototype: object;
    name?: string;
  },
  name: string,
  operator: string,
): void {
  Object.defineProperty(ctor, 'name', { value: name, configurable: true });
  ctor.prototype = Object.create(CSSMathValue.prototype);
  Object.defineProperty(ctor.prototype, 'constructor', {
    value: ctor,
    writable: true,
    configurable: true,
  });
  setOperator(ctor, operator);
}

function numberText(value: number): string {
  if (Object.is(value, -0)) return '0';
  return String(value);
}

function unitText(unit: string, value: number): string {
  if (unit === 'number') return numberText(value);
  if (unit === 'percent') return numberText(value) + '%';
  return numberText(value) + unit;
}

function valueText(value: unknown): string {
  var record = value as MathRecord & { operator?: string; unit?: string; value?: unknown };
  if (value instanceof CSSUnitValue) return unitText(value.unit, value.value);
  if (value instanceof CSSMathSum) {
    var terms: string[] = [];
    for (var index = 0; index < record.values!.length; index++) {
      terms.push(valueText(record.values![index]));
    }
    return 'calc(' + terms.join(' + ') + ')';
  }
  if (value instanceof CSSMathProduct) {
    var factors: string[] = [];
    for (var at = 0; at < record.values!.length; at++) {
      factors.push(valueText(record.values![at]));
    }
    return 'calc(' + factors.join(' * ') + ')';
  }
  if (value instanceof CSSMathMin) {
    return 'min(' + record.values!.map(valueText).join(', ') + ')';
  }
  if (value instanceof CSSMathMax) {
    return 'max(' + record.values!.map(valueText).join(', ') + ')';
  }
  if (value instanceof CSSMathClamp) {
    return (
      'clamp(' +
      valueText(record.lower) +
      ', ' +
      valueText(record.value) +
      ', ' +
      valueText(record.upper) +
      ')'
    );
  }
  if (value instanceof CSSMathNegate) return 'calc(-1 * ' + valueText(record.value) + ')';
  if (value instanceof CSSMathInvert) return 'calc(1 / ' + valueText(record.value) + ')';
  return String(value);
}

function sameDims(a: Record<string, number>, b: Record<string, number>): boolean {
  var keys: Record<string, boolean> = {};
  for (var key in a) {
    if (a[key]) keys[key] = true;
  }
  for (var other in b) {
    if (b[other]) keys[other] = true;
  }
  var list = Object.keys(keys);
  for (var index = 0; index < list.length; index++) {
    var name = list[index]!;
    if ((a[name] || 0) !== (b[name] || 0)) return false;
  }
  return true;
}

function multiplyDims(
  a: Record<string, number>,
  b: Record<string, number>,
): Record<string, number> {
  var result: Record<string, number> = {};
  var keys: Record<string, boolean> = {};
  for (var key in a) {
    if (a[key]) keys[key] = true;
  }
  for (var other in b) {
    if (b[other]) keys[other] = true;
  }
  var list = Object.keys(keys);
  for (var index = 0; index < list.length; index++) {
    var name = list[index]!;
    var exponent = (a[name] || 0) + (b[name] || 0);
    if (exponent !== 0) result[name] = exponent;
  }
  return result;
}

function invertDims(dims: Record<string, number>): Record<string, number> {
  var result: Record<string, number> = {};
  for (var key in dims) {
    if (dims[key]) result[key] = -dims[key]!;
  }
  return result;
}

function evalNumeric(value: unknown): EvalResult | null {
  if (value instanceof CSSUnitValue) {
    var info = unitInfo(value.unit);
    if (!info.resolvable) return null;
    return { dims: info.dims, factor: value.value * info.factor };
  }
  var record = value as MathRecord;
  if (value instanceof CSSMathNegate) {
    var inner = evalNumeric(record.value);
    if (inner === null) return null;
    return { dims: inner.dims, factor: -inner.factor };
  }
  if (value instanceof CSSMathInvert) {
    var target = evalNumeric(record.value);
    if (target === null || target.factor === 0) return null;
    return { dims: invertDims(target.dims), factor: 1 / target.factor };
  }
  if (value instanceof CSSMathSum || value instanceof CSSMathMin || value instanceof CSSMathMax) {
    var results: EvalResult[] = [];
    for (var index = 0; index < record.values!.length; index++) {
      var item = evalNumeric(record.values![index]);
      if (item === null) return null;
      results.push(item);
    }
    var base = results[0]!;
    for (var check = 1; check < results.length; check++) {
      if (!sameDims(base.dims, results[check]!.dims)) return null;
    }
    if (value instanceof CSSMathSum) {
      var sum = 0;
      for (var add = 0; add < results.length; add++) sum += results[add]!.factor;
      return { dims: base.dims, factor: sum };
    }
    var best = results[0]!.factor;
    for (var pick = 1; pick < results.length; pick++) {
      if (value instanceof CSSMathMin) best = Math.min(best, results[pick]!.factor);
      else best = Math.max(best, results[pick]!.factor);
    }
    return { dims: base.dims, factor: best };
  }
  if (value instanceof CSSMathProduct) {
    var dims: Record<string, number> = {};
    var factor = 1;
    for (var at = 0; at < record.values!.length; at++) {
      var part = evalNumeric(record.values![at]);
      if (part === null) return null;
      dims = multiplyDims(dims, part.dims);
      factor *= part.factor;
    }
    return { dims: dims, factor: factor };
  }
  if (value instanceof CSSMathClamp) {
    var low = evalNumeric(record.lower);
    var middle = evalNumeric(record.value);
    var high = evalNumeric(record.upper);
    if (low === null || middle === null || high === null) return null;
    if (!sameDims(low.dims, middle.dims) || !sameDims(middle.dims, high.dims)) return null;
    var clamped = Math.min(Math.max(middle.factor, low.factor), high.factor);
    return { dims: middle.dims, factor: clamped };
  }
  return null;
}

function parseUnit(text: unknown): string {
  var source = String(text);
  var name = source.toLowerCase();
  try {
    new (CSSUnitValue as unknown as new (v: number, u: string) => CSSUnitValue)(0, name);
  } catch (ignored) {
    throw syntaxError("'" + source + "' is not a valid unit.");
  }
  return name;
}

function convertValueToUnit(value: unknown, unit: string): CSSUnitValue | null {
  if (value instanceof CSSUnitValue && value.unit.toLowerCase() === unit) {
    return new (CSSUnitValue as unknown as new (v: number, u: string) => CSSUnitValue)(
      value.value,
      unit,
    );
  }
  var source = evalNumeric(value);
  if (source === null) return null;
  var target = unitInfo(unit);
  if (!target.resolvable || !sameDims(source.dims, target.dims)) return null;
  return new (CSSUnitValue as unknown as new (v: number, u: string) => CSSUnitValue)(
    source.factor / target.factor,
    unit,
  );
}

function sameUnitFamily(a: string, b: string): boolean {
  if (a === b) return true;
  var infoA = unitInfo(a);
  var infoB = unitInfo(b);
  return infoA.resolvable && infoB.resolvable && sameDims(infoA.dims, infoB.dims);
}

function convertFactor(value: number, from: string, to: string): number {
  if (from === to) return value;
  var infoFrom = unitInfo(from);
  var infoTo = unitInfo(to);
  if (!infoFrom.resolvable || !infoTo.resolvable) return NaN;
  return (value * infoFrom.factor) / infoTo.factor;
}

function collectUnits(value: unknown, output: string[]): void {
  if (value instanceof CSSUnitValue) {
    if (output.indexOf(value.unit) === -1) output.push(value.unit);
    return;
  }
  var record = value as MathRecord;
  if (value instanceof CSSMathSum || value instanceof CSSMathProduct) {
    for (var index = 0; index < record.values!.length; index++) {
      collectUnits(record.values![index], output);
    }
    return;
  }
  if (
    value instanceof CSSMathMin ||
    value instanceof CSSMathMax ||
    value instanceof CSSMathClamp ||
    value instanceof CSSMathNegate ||
    value instanceof CSSMathInvert
  ) {
    if (record.value !== undefined) collectUnits(record.value, output);
  }
}

function flattenSumTerms(value: unknown, output: { sign: number; node: unknown }[]): boolean {
  if (value instanceof CSSMathSum) {
    for (var index = 0; index < value.values!.length; index++) {
      if (!flattenSumTerms(value.values![index], output)) return false;
    }
    return true;
  }
  if (value instanceof CSSMathNegate) {
    output.push({ sign: -1, node: value.value });
    return true;
  }
  var record = value as MathRecord;
  if (
    value instanceof CSSMathProduct ||
    value instanceof CSSMathMin ||
    value instanceof CSSMathMax ||
    value instanceof CSSMathClamp ||
    value instanceof CSSMathInvert
  ) {
    return false;
  }
  record;
  output.push({ sign: 1, node: value });
  return true;
}

function toSum(value: unknown, units: unknown[]): CSSMathSum {
  var targets: string[] = [];
  for (var index = 0; index < units.length; index++) targets.push(parseUnit(units[index]));
  if (targets.length === 0) {
    var collected: string[] = [];
    collectUnits(value, collected);
    collected.sort();
    var values: unknown[] = [];
    var expression = value as MathRecord;
    var terms: CSSUnitValue[] = [];
    if (value instanceof CSSUnitValue) {
      terms.push(value);
    } else if (value instanceof CSSMathSum) {
      for (var at = 0; at < expression.values!.length; at++) {
        var item = expression.values![at];
        if (item instanceof CSSUnitValue) terms.push(item);
      }
    }
    if (terms.length !== (value instanceof CSSMathSum ? expression.values!.length : 1)) {
      throw new TypeError('Cannot convert this numeric value to a sum.');
    }
    for (var pick = 0; pick < collected.length; pick++) {
      var found: CSSUnitValue | null = null;
      for (var scan = 0; scan < terms.length; scan++) {
        if (terms[scan]!.unit === collected[pick]) {
          if (found === null) found = terms[scan]!;
          else {
            found = new (CSSUnitValue as unknown as new (v: number, u: string) => CSSUnitValue)(
              found.value + terms[scan]!.value,
              found.unit,
            );
          }
        }
      }
      if (found === null) {
        found = new (CSSUnitValue as unknown as new (v: number, u: string) => CSSUnitValue)(
          0,
          collected[pick]!,
        );
      }
      values.push(found);
    }
    return new CSSMathSum(...values);
  }
  var firstType = addTypes(
    addTypes(numericType(value), unitType(targets[0]!)),
    unitType(targets[0]!),
  );
  for (var check = 1; check < targets.length; check++) {
    firstType = addTypes(firstType, unitType(targets[check]!));
  }
  var evaluated = evalNumeric(value);
  if (evaluated !== null) {
    var output: CSSUnitValue[] = [];
    var placed = false;
    for (var targetIndex = 0; targetIndex < targets.length; targetIndex++) {
      var unit = targets[targetIndex]!;
      var targetInfo = unitInfo(unit);
      if (!placed && targetInfo.resolvable && sameDims(evaluated.dims, targetInfo.dims)) {
        output.push(
          new (CSSUnitValue as unknown as new (v: number, u: string) => CSSUnitValue)(
            evaluated.factor / targetInfo.factor,
            unit,
          ),
        );
        placed = true;
      } else {
        output.push(
          new (CSSUnitValue as unknown as new (v: number, u: string) => CSSUnitValue)(0, unit),
        );
      }
    }
    if (!placed) throw new TypeError('Cannot convert to the requested units.');
    return new CSSMathSum(...output);
  }
  var termsList: { sign: number; node: unknown }[] = [];
  if (!flattenSumTerms(value, termsList)) {
    throw new TypeError('Cannot convert this numeric value to a sum.');
  }
  var sums: CSSUnitValue[] = [];
  for (var indexUnit = 0; indexUnit < targets.length; indexUnit++) {
    sums.push(
      new (CSSUnitValue as unknown as new (v: number, u: string) => CSSUnitValue)(
        0,
        targets[indexUnit]!,
      ),
    );
  }
  for (var termIndex = 0; termIndex < termsList.length; termIndex++) {
    var term = termsList[termIndex]!;
    var converted = false;
    for (var targetAt = 0; targetAt < targets.length; targetAt++) {
      var targetUnit = targets[targetAt]!;
      if (term.node instanceof CSSUnitValue && term.node.unit === targetUnit) {
        sums[targetAt] = new (CSSUnitValue as unknown as new (
          v: number,
          u: string,
        ) => CSSUnitValue)(sums[targetAt]!.value + term.sign * term.node.value, targetUnit);
        converted = true;
        break;
      }
      var result = convertValueToUnit(term.node, targetUnit);
      if (result !== null) {
        sums[targetAt] = new (CSSUnitValue as unknown as new (
          v: number,
          u: string,
        ) => CSSUnitValue)(sums[targetAt]!.value + term.sign * result.value, targetUnit);
        converted = true;
        break;
      }
    }
    if (!converted) throw new TypeError('Cannot convert the leftover units.');
  }
  return new CSSMathSum(...sums);
}

function numericEquals(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (!isNumeric(a) || !isNumeric(b)) return false;
  if (a instanceof CSSUnitValue) {
    return b instanceof CSSUnitValue && a.value === b.value && a.unit === b.unit;
  }
  if (b instanceof CSSUnitValue) return false;
  if (a.constructor !== b.constructor) return false;
  if (a instanceof CSSMathNegate || a instanceof CSSMathInvert) {
    return numericEquals(a.value, (b as MathRecord).value);
  }
  if (a instanceof CSSMathClamp) {
    var otherClamp = b as MathRecord;
    return (
      numericEquals(a.lower, otherClamp.lower) &&
      numericEquals(a.value, otherClamp.value) &&
      numericEquals(a.upper, otherClamp.upper)
    );
  }
  var left = a.values!;
  var right = (b as MathRecord).values!;
  if (left.length !== right.length) return false;
  if (a instanceof CSSMathSum || a instanceof CSSMathProduct) {
    var used: boolean[] = [];
    for (var index = 0; index < left.length; index++) {
      var found = false;
      for (var at = 0; at < right.length; at++) {
        if (!used[at] && numericEquals(left[index], right[at])) {
          used[at] = true;
          found = true;
          break;
        }
      }
      if (!found) return false;
    }
    return true;
  }
  for (var compare = 0; compare < left.length; compare++) {
    if (!numericEquals(left[compare], right[compare])) return false;
  }
  return true;
}

function simplifyToUnit(value: unknown): CSSUnitValue | null {
  if (value instanceof CSSUnitValue) return value;
  if (value instanceof CSSMathSum || value instanceof CSSMathMin || value instanceof CSSMathMax) {
    var values = (value as MathRecord).values!;
    if (values.length === 1) return simplifyToUnit(values[0]);
    var first = simplifyToUnit(values[0]);
    if (first === null) return null;
    var total = first.value;
    for (var index = 1; index < values.length; index++) {
      var next = simplifyToUnit(values[index]);
      if (next === null || next.unit !== first.unit) return null;
      if (value instanceof CSSMathMin) total = Math.min(total, next.value);
      else if (value instanceof CSSMathMax) total = Math.max(total, next.value);
      else total += next.value;
    }
    return new (CSSUnitValue as unknown as new (v: number, u: string) => CSSUnitValue)(
      total,
      first.unit,
    );
  }
  if (value instanceof CSSMathProduct) {
    var factors = (value as MathRecord).values!;
    if (factors.length === 1) return simplifyToUnit(factors[0]);
    var firstFactor = simplifyToUnit(factors[0]);
    if (firstFactor === null) return null;
    var product = firstFactor.value;
    var unit = firstFactor.unit;
    for (var index = 1; index < factors.length; index++) {
      var factor = simplifyToUnit(factors[index]);
      if (factor === null) return null;
      product *= factor.value;
      if (factor.unit !== 'number') {
        if (unit === 'number') unit = factor.unit;
        else if (unit !== factor.unit) return null;
        else return null;
      }
    }
    return new (CSSUnitValue as unknown as new (v: number, u: string) => CSSUnitValue)(
      product,
      unit,
    );
  }
  return null;
}

function negateValue(value: unknown): unknown {
  if (value instanceof CSSUnitValue) {
    return new (CSSUnitValue as unknown as new (v: number, u: string) => CSSUnitValue)(
      -value.value,
      value.unit,
    );
  }
  if (value instanceof CSSMathNegate) return value.value;
  return new CSSMathNegate(value);
}

function invertValue(value: unknown): unknown {
  if (value instanceof CSSUnitValue) {
    if (value.unit === 'number') {
      if (value.value === 0) throw new RangeError('Cannot divide by zero.');
      return new (CSSUnitValue as unknown as new (v: number, u: string) => CSSUnitValue)(
        1 / value.value,
        'number',
      );
    }
    return new CSSMathInvert(value);
  }
  if (value instanceof CSSMathInvert) return value.value;
  return new CSSMathInvert(value);
}

function numericMethod(this: unknown, name: string, args: unknown[]): unknown {
  if (args.length === 0) return this;
  var operands = args.map(toNumeric);
  var base = simplifyToUnit(this);
  if (name === 'add' || name === 'sub' || name === 'min' || name === 'max') {
    var combined = numericType(this);
    for (var index = 0; index < operands.length; index++) {
      combined = addTypes(combined, numericType(operands[index]));
    }
    var allUnits = base !== null;
    var sameUnit = base === null ? '' : base.unit;
    if (allUnits && base !== null) {
      for (var check = 0; check < operands.length; check++) {
        if (!(operands[check] instanceof CSSUnitValue) || operands[check].unit !== sameUnit) {
          allUnits = false;
          break;
        }
      }
    }
    if (allUnits && base !== null) {
      var resultValue = base.value;
      for (var op = 0; op < operands.length; op++) {
        var operand = operands[op] as CSSUnitValue;
        if (name === 'add') resultValue += operand.value;
        else if (name === 'sub') resultValue -= operand.value;
        else if (name === 'min') resultValue = Math.min(resultValue, operand.value);
        else resultValue = Math.max(resultValue, operand.value);
      }
      return new (CSSUnitValue as unknown as new (v: number, u: string) => CSSUnitValue)(
        resultValue,
        sameUnit,
      );
    }
    var sumValues: unknown[] = [this];
    if (name === 'sub') {
      for (var minus = 0; minus < operands.length; minus++) {
        sumValues.push(negateValue(operands[minus]));
      }
    } else {
      for (var plus = 0; plus < operands.length; plus++) sumValues.push(operands[plus]);
    }
    if (name === 'min') return new CSSMathMin(...sumValues);
    if (name === 'max') return new CSSMathMax(...sumValues);
    return new CSSMathSum(...sumValues);
  }
  if (name === 'mul' || name === 'div') {
    var productType = numericType(this);
    for (var factor = 0; factor < operands.length; factor++) {
      productType = multiplyTypes(productType, numericType(operands[factor]));
    }
    var allProductUnits = base !== null;
    if (allProductUnits && base !== null) {
      for (var op2 = 0; op2 < operands.length; op2++) {
        if (!(operands[op2] instanceof CSSUnitValue)) {
          allProductUnits = false;
          break;
        }
      }
    }
    if (allProductUnits && base !== null) {
      var simplified = true;
      var value = base.value;
      var seen: Record<string, number> = {};
      if (base.unit !== 'number') seen[base.unit] = 1;
      for (var next = 0; next < operands.length; next++) {
        var unitOp = operands[next] as CSSUnitValue;
        if (name === 'mul') {
          value *= unitOp.value;
          if (unitOp.unit !== 'number') seen[unitOp.unit] = (seen[unitOp.unit] || 0) + 1;
        } else {
          if (unitOp.unit === 'number' && unitOp.value === 0) {
            throw new RangeError('Cannot divide by zero.');
          }
          value /= unitOp.value;
          if (unitOp.unit !== 'number') seen[unitOp.unit] = (seen[unitOp.unit] || 0) - 1;
        }
      }
      var unitsLeft: string[] = [];
      for (var key in seen) {
        if (seen[key] === 1) unitsLeft.push(key);
        else if (seen[key] !== 0) simplified = false;
      }
      if (simplified && unitsLeft.length <= 1) {
        return new (CSSUnitValue as unknown as new (v: number, u: string) => CSSUnitValue)(
          value,
          unitsLeft.length === 1 ? unitsLeft[0]! : 'number',
        );
      }
    }
    var productValues: unknown[] = [this];
    for (var productIndex = 0; productIndex < operands.length; productIndex++) {
      if (name === 'div') {
        if (
          operands[productIndex] instanceof CSSUnitValue &&
          operands[productIndex].unit === 'number' &&
          (operands[productIndex] as CSSUnitValue).value === 0
        ) {
          throw new RangeError('Cannot divide by zero.');
        }
        productValues.push(invertValue(operands[productIndex]));
      } else {
        productValues.push(operands[productIndex]);
      }
    }
    return new CSSMathProduct(...productValues);
  }
  throw new TypeError('Unknown numeric method.');
}

function toUnit(value: unknown, unitInput: unknown): CSSUnitValue {
  var unit = parseUnit(unitInput);
  if (value instanceof CSSUnitValue && value.unit === unit) {
    return new (CSSUnitValue as unknown as new (v: number, u: string) => CSSUnitValue)(
      value.value,
      unit,
    );
  }
  var source = evalNumeric(value);
  if (source === null) throw new TypeError('Cannot convert this numeric value.');
  var target = unitInfo(unit);
  if (!target.resolvable || !sameDims(source.dims, target.dims)) {
    throw new TypeError('Incompatible units for conversion.');
  }
  return new (CSSUnitValue as unknown as new (v: number, u: string) => CSSUnitValue)(
    source.factor / target.factor,
    unit,
  );
}

type ExprNode =
  | { kind: 'unit'; value: number; unit: string }
  | { kind: 'sum'; terms: { sign: number; node: ExprNode }[] }
  | { kind: 'product'; factors: ExprNode[] }
  | { kind: 'negate'; node: ExprNode }
  | { kind: 'invert'; node: ExprNode }
  | { kind: 'min' | 'max' | 'clamp'; args: ExprNode[] }
  | { kind: 'calc'; node: ExprNode };

interface Token {
  type: 'number' | 'ident' | 'op' | 'lparen' | 'rparen' | 'comma';
  text: string;
  value?: number;
}

function tokenize(source: string): Token[] {
  var tokens: Token[] = [];
  var index = 0;
  while (index < source.length) {
    var ch = source.charAt(index);
    if (/\s/.test(ch)) {
      index++;
      continue;
    }
    if (ch === '(') {
      tokens.push({ type: 'lparen', text: ch });
      index++;
      continue;
    }
    if (ch === ')') {
      tokens.push({ type: 'rparen', text: ch });
      index++;
      continue;
    }
    if (ch === ',') {
      tokens.push({ type: 'comma', text: ch });
      index++;
      continue;
    }
    if (ch === '+' || ch === '-' || ch === '*' || ch === '/') {
      tokens.push({ type: 'op', text: ch });
      index++;
      continue;
    }
    if (/[0-9.]/.test(ch)) {
      var start = index;
      while (index < source.length && /[0-9.]/.test(source.charAt(index))) index++;
      if (index < source.length && /[eE]/.test(source.charAt(index))) {
        var mark = index;
        index++;
        if (index < source.length && /[+-]/.test(source.charAt(index))) index++;
        if (index < source.length && /[0-9]/.test(source.charAt(index))) {
          while (index < source.length && /[0-9]/.test(source.charAt(index))) index++;
        } else {
          index = mark;
        }
      }
      var number = Number(source.slice(start, index));
      if (!Number.isFinite(number)) throw syntaxError('Invalid number.');
      var unit = '';
      if (index < source.length && /[a-zA-Z%]/.test(source.charAt(index))) {
        var unitStart = index;
        index++;
        while (index < source.length && /[a-zA-Z0-9%_-]/.test(source.charAt(index))) index++;
        unit = source.slice(unitStart, index);
      }
      tokens.push({
        type: 'number',
        text: source.slice(start, index),
        value: number,
      });
      if (unit !== '') {
        tokens[tokens.length - 1]!.text = String(number) + unit;
        tokens[tokens.length - 1] = {
          type: 'number',
          text: unit === '%' ? String(number) + '%' : String(number) + unit,
          value: number,
        };
        (tokens[tokens.length - 1] as Token & { unit?: string }).unit =
          unit === '%' ? 'percent' : unit;
      }
      continue;
    }
    if (/[a-zA-Z]/.test(ch)) {
      var identStart = index;
      while (index < source.length && /[a-zA-Z0-9_-]/.test(source.charAt(index))) index++;
      tokens.push({ type: 'ident', text: source.slice(identStart, index) });
      continue;
    }
    throw syntaxError('Unexpected character in numeric value.');
  }
  return tokens;
}

function parseExpression(source: string): ExprNode {
  var tokens = tokenize(source);
  var position = 0;
  function peek(): Token | undefined {
    return tokens[position];
  }
  function consume(): Token {
    return tokens[position++]!;
  }
  function parsePrimary(): ExprNode {
    var token = peek();
    if (token === undefined) throw syntaxError('Unexpected end of expression.');
    if (token.type === 'number') {
      consume();
      var record = token as Token & { unit?: string };
      var unit = record.unit || 'number';
      try {
        new (CSSUnitValue as unknown as new (v: number, u: string) => CSSUnitValue)(
          0,
          unit.toLowerCase(),
        );
      } catch (ignored) {
        throw syntaxError('Unknown unit.');
      }
      return { kind: 'unit', value: token.value!, unit: unit.toLowerCase() };
    }
    if (token.type === 'lparen') {
      consume();
      var inner = parseSum();
      if (peek() === undefined || peek()!.type !== 'rparen') {
        throw syntaxError('Missing closing parenthesis.');
      }
      consume();
      return inner;
    }
    if (token.type === 'ident') {
      consume();
      var name = token.text.toLowerCase();
      if (peek() === undefined || peek()!.type !== 'lparen') {
        throw syntaxError('Expected a function call.');
      }
      consume();
      if (name === 'calc') {
        var child = parseSum();
        if (peek() === undefined || peek()!.type !== 'rparen') {
          throw syntaxError('Missing closing parenthesis.');
        }
        consume();
        return { kind: 'calc', node: child };
      }
      if (name !== 'min' && name !== 'max' && name !== 'clamp') {
        throw syntaxError("Unsupported function '" + name + "'.");
      }
      var args: ExprNode[] = [];
      if (peek() !== undefined && peek()!.type === 'rparen') {
        throw syntaxError('Missing function arguments.');
      }
      for (;;) {
        args.push(parseSum());
        var next = peek();
        if (next !== undefined && next.type === 'comma') {
          consume();
          continue;
        }
        break;
      }
      if (peek() === undefined || peek()!.type !== 'rparen') {
        throw syntaxError('Missing closing parenthesis.');
      }
      consume();
      if (name === 'clamp' && args.length !== 3) throw syntaxError('clamp() needs three values.');
      return { kind: name as 'min' | 'max' | 'clamp', args: args };
    }
    throw syntaxError('Unexpected token in expression.');
  }
  function parseUnary(): ExprNode {
    var token = peek();
    if (token !== undefined && token.type === 'op' && (token.text === '-' || token.text === '+')) {
      consume();
      var child = parseUnary();
      return token.text === '-' ? { kind: 'negate', node: child } : child;
    }
    return parsePrimary();
  }
  function parseProduct(): ExprNode {
    var factors: ExprNode[] = [parseUnary()];
    for (;;) {
      var token = peek();
      if (
        token === undefined ||
        token.type !== 'op' ||
        (token.text !== '*' && token.text !== '/')
      ) {
        break;
      }
      consume();
      var rhs = parseUnary();
      if (token.text === '/') factors.push({ kind: 'invert', node: rhs });
      else factors.push(rhs);
    }
    if (factors.length === 1) return factors[0]!;
    return { kind: 'product', factors: factors };
  }
  function parseSum(): ExprNode {
    var terms: { sign: number; node: ExprNode }[] = [{ sign: 1, node: parseProduct() }];
    for (;;) {
      var token = peek();
      if (
        token === undefined ||
        token.type !== 'op' ||
        (token.text !== '+' && token.text !== '-')
      ) {
        break;
      }
      consume();
      terms.push({ sign: token.text === '-' ? -1 : 1, node: parseProduct() });
    }
    if (terms.length === 1) return terms[0]!.node;
    return { kind: 'sum', terms: terms };
  }
  var result = parseSum();
  if (position !== tokens.length) throw syntaxError('Unexpected trailing tokens.');
  return result;
}

function simplifySum(node: ExprNode): ExprNode {
  if (node.kind !== 'sum') return node;
  var flat: { sign: number; node: ExprNode }[] = [];
  for (var index = 0; index < node.terms.length; index++) {
    var term = node.terms[index]!;
    if (term.node.kind === 'calc') {
      flat.push({ sign: term.sign, node: simplifySum(term.node.node) });
    } else if (term.node.kind === 'sum') {
      var inner = simplifySum(term.node) as {
        kind: 'sum';
        terms: { sign: number; node: ExprNode }[];
      };
      for (var at = 0; at < inner.terms.length; at++) {
        flat.push({ sign: term.sign * inner.terms[at]!.sign, node: inner.terms[at]!.node });
      }
    } else {
      flat.push(term);
    }
  }
  var combined: { sign: number; node: ExprNode }[] = [];
  for (var termIndex = 0; termIndex < flat.length; termIndex++) {
    var current = flat[termIndex]!;
    var matched = false;
    if (current.node.kind === 'unit') {
      for (var check = 0; check < combined.length; check++) {
        var existing = combined[check]!;
        if (existing.sign !== current.sign || existing.node.kind !== 'unit') continue;
        var left = existing.node;
        var right = current.node;
        if (
          left.unit === right.unit ||
          (sameUnitFamily(left.unit, right.unit) && unitInfo(left.unit).resolvable)
        ) {
          var converted = convertFactor(right.value, right.unit, left.unit);
          if (Number.isFinite(converted)) {
            existing.node = { kind: 'unit', value: left.value + converted, unit: left.unit };
            matched = true;
            break;
          }
        }
      }
    }
    if (!matched) combined.push({ sign: current.sign, node: current.node });
  }
  return { kind: 'sum', terms: combined };
}

function buildNode(node: ExprNode): unknown {
  if (node.kind === 'unit') {
    return new (CSSUnitValue as unknown as new (v: number, u: string) => CSSUnitValue)(
      node.value,
      node.unit,
    );
  }
  if (node.kind === 'calc') {
    var child = simplifySum(node.node);
    if (child.kind === 'sum') {
      var calcTerms = child.terms.map(function (term) {
        var built = buildNode(term.node);
        return term.sign < 0 ? new CSSMathNegate(built) : built;
      });
      return new CSSMathSum(...calcTerms);
    }
    if (child.kind === 'unit') return new CSSMathSum(buildNode(child));
    return buildNode(child);
  }
  if (node.kind === 'sum') {
    var simplified = simplifySum(node);
    if (simplified.kind !== 'sum') return buildNode(simplified);
    var terms = simplified.terms.map(function (term) {
      var built = buildNode(term.node);
      return term.sign < 0 ? new CSSMathNegate(built) : built;
    });
    return new CSSMathSum(...terms);
  }
  if (node.kind === 'product') {
    var factors = node.factors.map(buildNode);
    return new CSSMathProduct(...factors);
  }
  if (node.kind === 'negate') return new CSSMathNegate(buildNode(node.node));
  if (node.kind === 'invert') return new CSSMathInvert(buildNode(node.node));
  if (node.kind === 'min') return new CSSMathMin(...node.args.map(buildNode));
  if (node.kind === 'max') return new CSSMathMax(...node.args.map(buildNode));
  if (node.kind === 'clamp') return new CSSMathClamp(...node.args.map(buildNode));
  throw syntaxError('Invalid numeric expression.');
}

function parseNumeric(text: unknown): unknown {
  var source = String(text).trim();
  if (source === '') throw syntaxError('Empty numeric value.');
  try {
    var node = parseExpression(source);
    return buildNode(node);
  } catch (error) {
    var record = error as { name?: string };
    if (record && record.name === 'SyntaxError') throw error;
    throw syntaxError(String((error as { message?: string }).message || 'Invalid numeric value.'));
  }
}

export function installTypedOmNumeric(): void {
  inheritMath(CSSMathSum, 'CSSMathSum', 'sum');
  inheritMath(CSSMathProduct, 'CSSMathProduct', 'product');
  inheritMath(CSSMathMin, 'CSSMathMin', 'min');
  inheritMath(CSSMathMax, 'CSSMathMax', 'max');
  inheritMath(CSSMathNegate, 'CSSMathNegate', 'negate');
  inheritMath(CSSMathInvert, 'CSSMathInvert', 'invert');
  inheritMath(CSSMathClamp, 'CSSMathClamp', 'clamp');
  Object.setPrototypeOf(CSSMathSum.prototype, CSSMathValue.prototype);
  Object.setPrototypeOf(CSSMathProduct.prototype, CSSMathValue.prototype);
  Object.setPrototypeOf(CSSMathMin.prototype, CSSMathValue.prototype);
  Object.setPrototypeOf(CSSMathMax.prototype, CSSMathValue.prototype);
  Object.setPrototypeOf(CSSMathNegate.prototype, CSSMathValue.prototype);
  Object.setPrototypeOf(CSSMathInvert.prototype, CSSMathValue.prototype);
  Object.setPrototypeOf(CSSMathClamp.prototype, CSSMathValue.prototype);
  Object.setPrototypeOf(CSSMathValue.prototype, CSSNumericValue.prototype);
  Object.setPrototypeOf(CSSNumericValue.prototype, CSSStyleValue.prototype);
  Object.setPrototypeOf(CSSKeywordValue.prototype, CSSStyleValue.prototype);
  Object.setPrototypeOf(CSSUnparsedValue.prototype, CSSStyleValue.prototype);
  Object.setPrototypeOf(CSSVariableReferenceValue.prototype, CSSStyleValue.prototype);

  Object.defineProperty(CSSNumericValue.prototype, 'type', {
    configurable: true,
    writable: true,
    value: function (this: unknown) {
      return flattenType(numericType(this));
    },
  });
  Object.defineProperty(CSSNumericValue.prototype, 'add', {
    configurable: true,
    writable: true,
    value: function (this: unknown, ...args: unknown[]) {
      return numericMethod.call(this, 'add', args);
    },
  });
  Object.defineProperty(CSSNumericValue.prototype, 'sub', {
    configurable: true,
    writable: true,
    value: function (this: unknown, ...args: unknown[]) {
      return numericMethod.call(this, 'sub', args);
    },
  });
  Object.defineProperty(CSSNumericValue.prototype, 'mul', {
    configurable: true,
    writable: true,
    value: function (this: unknown, ...args: unknown[]) {
      return numericMethod.call(this, 'mul', args);
    },
  });
  Object.defineProperty(CSSNumericValue.prototype, 'div', {
    configurable: true,
    writable: true,
    value: function (this: unknown, ...args: unknown[]) {
      return numericMethod.call(this, 'div', args);
    },
  });
  Object.defineProperty(CSSNumericValue.prototype, 'min', {
    configurable: true,
    writable: true,
    value: function (this: unknown, ...args: unknown[]) {
      return numericMethod.call(this, 'min', args);
    },
  });
  Object.defineProperty(CSSNumericValue.prototype, 'max', {
    configurable: true,
    writable: true,
    value: function (this: unknown, ...args: unknown[]) {
      return numericMethod.call(this, 'max', args);
    },
  });
  Object.defineProperty(CSSNumericValue.prototype, 'equals', {
    configurable: true,
    writable: true,
    value: function (this: unknown, ...args: unknown[]) {
      for (var index = 0; index < args.length; index++) {
        if (!numericEquals(this, args[index])) return false;
      }
      return true;
    },
  });
  Object.defineProperty(CSSNumericValue.prototype, 'to', {
    configurable: true,
    writable: true,
    value: function (this: unknown, unit: unknown) {
      return toUnit(this, unit);
    },
  });
  Object.defineProperty(CSSNumericValue.prototype, 'toSum', {
    configurable: true,
    writable: true,
    value: function (this: unknown, ...units: unknown[]) {
      return toSum(this, units);
    },
  });
  Object.defineProperty(CSSNumericValue, 'parse', {
    configurable: true,
    writable: true,
    value: function (text: unknown) {
      return parseNumeric(text);
    },
  });
  Object.defineProperty(CSSUnitValue.prototype, 'toString', {
    configurable: true,
    writable: true,
    value: function (this: CSSUnitValue) {
      return unitText(this.unit, this.value);
    },
  });
  for (var ctor of [
    CSSMathValue,
    CSSMathSum,
    CSSMathProduct,
    CSSMathMin,
    CSSMathMax,
    CSSMathClamp,
    CSSMathNegate,
    CSSMathInvert,
  ]) {
    Object.defineProperty(ctor.prototype, Symbol.toStringTag, {
      value: ctor.name,
      configurable: true,
    });
  }
  for (var pair of [
    [
      CSSMathSum,
      function (this: unknown) {
        return valueText(this);
      },
    ],
    [
      CSSMathProduct,
      function (this: unknown) {
        return valueText(this);
      },
    ],
    [
      CSSMathMin,
      function (this: unknown) {
        return valueText(this);
      },
    ],
    [
      CSSMathMax,
      function (this: unknown) {
        return valueText(this);
      },
    ],
    [
      CSSMathClamp,
      function (this: unknown) {
        return valueText(this);
      },
    ],
    [
      CSSMathNegate,
      function (this: unknown) {
        return valueText(this);
      },
    ],
    [
      CSSMathInvert,
      function (this: unknown) {
        return valueText(this);
      },
    ],
  ] as [unknown, (this: unknown) => string][]) {
    Object.defineProperty((pair[0] as { prototype: object }).prototype, 'toString', {
      configurable: true,
      writable: true,
      value: pair[1],
    });
  }
  Object.assign(globalThis, {
    CSSMathValue,
    CSSMathSum,
    CSSMathProduct,
    CSSMathMin,
    CSSMathMax,
    CSSMathClamp,
    CSSMathNegate,
    CSSMathInvert,
  });
  var cssObject = (globalThis as unknown as { CSS: Record<string, unknown> }).CSS;
  var units = [
    'number',
    'percent',
    'em',
    'ex',
    'ch',
    'ic',
    'rem',
    'lh',
    'rlh',
    'vw',
    'vh',
    'vi',
    'vb',
    'vmin',
    'vmax',
    'cm',
    'mm',
    'Q',
    'in',
    'pt',
    'pc',
    'px',
    'deg',
    'grad',
    'rad',
    'turn',
    's',
    'ms',
    'Hz',
    'kHz',
    'dpi',
    'dpcm',
    'dppx',
    'fr',
  ];
  for (var unitIndex = 0; unitIndex < units.length; unitIndex++) {
    var unitName = units[unitIndex]!;
    if (typeof cssObject[unitName] !== 'function') {
      cssObject[unitName] = (function (fixedUnit: string) {
        return function (value: unknown) {
          return new (CSSUnitValue as unknown as new (v: unknown, u: string) => CSSUnitValue)(
            Number(value),
            fixedUnit,
          );
        };
      })(unitName.toLowerCase());
    }
  }
}
