// validity-state module of the DOM interface helpers.
import { dateText, monthText, timeText, weekText } from './validation-patterns';

export function unitsText(kind: string, number: unknown) {
  if (kind === 'number' || kind === 'range') return String(number);
  if (kind === 'date') return dateText(number as unknown as number);
  if (kind === 'month') return monthText(number as unknown as number);
  if (kind === 'week') return weekText(number as unknown as number);
  if (kind === 'time') return timeText(number as unknown as number);
  if (kind === 'datetime-local') {
    var date = dateText(number as unknown as number);
    return date === '' ? '' : date + 'T' + timeText(number as unknown as number);
  }
  return '';
}

export var DATE_KINDS = { date: true, month: true, week: true, time: true };

export function stepError() {
  return new DOMException('The input type does not support stepping', 'InvalidStateError');
}

export function parseDecimal(text: string) {
  var match = /^([+-]?)(\d*)(?:\.(\d*))?(?:[eE]([+-]?\d+))?$/.exec(String(text).trim());
  if (match === null) return null;
  var whole = match[2] || '';
  var fraction = match[3] || '';
  if (whole === '' && fraction === '') return null;
  var digits = (whole + fraction).replace(/^0+(?=\d)/, '');
  var exponent = (match[4] === undefined ? 0 : Number(match[4])) - fraction.length;
  var value = BigInt(digits === '' ? '0' : digits);
  if (match[1] === '-') value = -value;
  return { value: value, exponent: exponent };
}

// Checks that `value - base` is an integral multiple of `step * scale`,
// using exact decimal arithmetic so a tiny step does not lose precision.
export function stepAligned(
  valueText: string | null,
  baseText: string | null,
  stepText: string | null,
  scale: number,
) {
  var value = parseDecimal(valueText as unknown as string);
  var base = parseDecimal(baseText as unknown as string);
  var step = parseDecimal(stepText as unknown as string);
  if (value === null || base === null || step === null) return null;
  var divisor = step.value * BigInt(scale as unknown as string | number | bigint | boolean);
  if (divisor === 0n) return null;
  var exponent = Math.min(value.exponent, base.exponent, step.exponent);
  var valueInt = value.value * 10n ** BigInt(value.exponent - exponent);
  var baseInt = base.value * 10n ** BigInt(base.exponent - exponent);
  var stepInt = divisor * 10n ** BigInt(step.exponent - exponent);
  var difference = valueInt - baseInt;
  if (stepInt < 0n) {
    difference = -difference;
    stepInt = -stepInt;
  }
  return difference % stepInt === 0n;
}

export function ValidityState() {
  throw new TypeError('Illegal constructor');
}

export var VALIDITY_OWNERS = new WeakMap();

export var VALIDITY_STATES = new WeakMap();

export function validityElementOf(state: unknown) {
  var element = VALIDITY_OWNERS.get(state as unknown as WeakKey);
  if (element === undefined) throw new TypeError('Illegal invocation');
  return element;
}

export function validityFlag(name: string, read: Function) {
  Object.defineProperty(ValidityState.prototype, name, {
    get: function () {
      return read(validityElementOf(this));
    },
    enumerable: true,
    configurable: true,
  });
}

// A parsed element keeps `Element.prototype`, so `click()` goes there as
// `focus` and `blur` do.
export interface FormNode extends Element {
  __zipCSSOMStyleAttr?: string;
}

export var CLICKING = new WeakSet();

// The dialog element: open state, return value, closedby reflection, the
// modal flag and the cancel/close/toggle events.
export var DIALOG_RETURN = new WeakMap();

export var DIALOG_MODAL = new WeakSet();
