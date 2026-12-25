// form-state module of the DOM interface helpers.
import { parseDateString } from './tables-data';
import { hasTrustedEvent, makeTrustedEvent } from '../../../shared/trusted-event';

export function parseTimeString(text: string) {
  var match = /^(\d\d):(\d\d)(?::(\d\d)(?:\.(\d{1,3}))?)?$/.exec(text);
  if (match === null) return null;
  var hour = Number(match[1]);
  var minute = Number(match[2]);
  var second = match[3] === undefined ? 0 : Number(match[3]);
  if (hour > 23 || minute > 59 || second > 59) return null;
  var fraction = match[4] === undefined ? 0 : Number((match[4] + '00').slice(0, 3));
  return { hour: hour, minute: minute, second: second, millisecond: fraction };
}

export function dateTimeSeparator(text: string) {
  var index = text.indexOf('T');
  if (index < 0) index = text.indexOf(' ');
  return index;
}

export function parseDateTimeString(text: string) {
  var index = dateTimeSeparator(text);
  if (index <= 0 || index === text.length - 1) return null;
  var date = parseDateString(text.slice(0, index));
  if (date === null) return null;
  var time = parseTimeString(text.slice(index + 1));
  if (time === null) return null;
  return { date: date, time: time };
}

export function isValidFloat(text: string) {
  if (/^-?(?:\d+(?:\.\d+)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(text) === false) return false;
  return Number.isFinite(Number(text));
}

export var NON_SELECTABLE = {
  hidden: true,
  email: true,
  'datetime-local': true,
  date: true,
  month: true,
  week: true,
  time: true,
  number: true,
  range: true,
  color: true,
  checkbox: true,
  radio: true,
  file: true,
  submit: true,
  image: true,
  reset: true,
  button: true,
};

export function toUnsignedLong(value: unknown) {
  var number = Number(value);
  if (number !== number || number === 0 || number === Infinity || number === -Infinity) {
    return 0;
  }
  number = number < 0 ? Math.ceil(number) : Math.floor(number);
  number = number % 4294967296;
  if (number < 0) number += 4294967296;
  return number;
}

export function clamp(value: number, limit: number) {
  var number = toUnsignedLong(value);
  return number > limit ? limit : number;
}

export function selectionError() {
  return new DOMException('The input element type does not support selection', 'InvalidStateError');
}

export function trustedEvent(type: string, init: unknown): Event {
  if (hasTrustedEvent()) {
    return makeTrustedEvent('event', type, init) as Event;
  }
  return new Event(type, init as unknown as EventInit | undefined);
}

export var SELECT_PENDING = new WeakMap();

export var SELECT_NOTIFIED = new WeakMap();

export function selectionKey(selection: { start: number; end: number; direction: string }) {
  return selection.start + ':' + selection.end + ':' + selection.direction;
}

export var OPTION_SELECTED_DIRTY = new WeakSet();

export var OPTION_SELECTED = new WeakMap();

export var SELECT_NONE_STATE = new WeakMap();

// The selectedness of an option lives in its `selected` attribute, so a form
// reset needs the default the markup gave it before a script changed it. The
// map notes that default the first time a select or an option is written.
export var SELECT_DEFAULTS = new WeakMap();

export var OPTIONS_COLLECTIONS = new WeakMap();

export var SELECTED_OPTIONS = new WeakMap();

export function htmlLong(value: unknown, fallback: number): number {
  if (value === undefined) return fallback;
  var number = Number(value);
  if (!isFinite(number) || number === 0) return 0;
  return number < 0 ? Math.ceil(number) : Math.floor(number);
}

export function indexError(index: number, length: number) {
  return new DOMException(
    'The index provided (' + index + ') is outside the range [0, ' + length + '].',
    'IndexSizeError',
  );
}

// Zip binds no layout box to a script, so an element reads the geometry of
// one with no box: a zero rectangle. The first rectangle exists because the
// suite's driver clicks its centre and reads it without a check.
export function zeroRect() {
  return {
    x: 0,
    y: 0,
    width: 0,
    height: 0,
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    toJSON: function () {
      return { x: 0, y: 0, width: 0, height: 0, top: 0, right: 0, bottom: 0, left: 0 };
    },
  };
}

export var TEXT_CONTROLS = { input: true, textarea: true };

export var INPUT_ONLY = { input: true };

// Constraint validation. The state is kept in a WeakMap, so a clone starts
// clean, and every flag reads the tree and attributes on each access.
export var STEP_TYPES = {
  number: true,
  range: true,
  date: true,
  month: true,
  week: true,
  time: true,
  'datetime-local': true,
};

export var PATTERN_TYPES = {
  text: true,
  search: true,
  tel: true,
  url: true,
  email: true,
  password: true,
};

export var EMAIL_PATTERN =
  /^[a-zA-Z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?(?:\.[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?)*$/;

export function compilePattern(pattern: unknown) {
  var source = String(pattern).replace(/\r?\n/g, '');
  try {
    new RegExp(source, 'v');
    return new RegExp('^(?:' + source + ')$', 'v');
  } catch (error) {
    // An invalid regular expression is ignored.
    return null;
  }
}

// A quantified group that holds another quantifier can make the backtracking
// JavaScript engine run for an exponential time. Those patterns take the
// memoized matcher below instead.
export function patternIsRisky(source: unknown) {
  var text = String(source);
  var groups = /\(([^()]*)\)([*+{]|\?)/g;
  var match = groups.exec(text);
  while (match !== null) {
    if (/[*+{]/.test(match[1]!) || /\(.*\|/.test(match[1]!)) return true;
    match = groups.exec(text);
  }
  return false;
}

export interface PatternNode {
  id?: number;
  type?: string;
  text?: string;
  regex?: RegExp;
  child?: PatternNode;
  min?: number;
  max?: number;
  items?: PatternNode[];
  branches?: PatternNode[];
}
