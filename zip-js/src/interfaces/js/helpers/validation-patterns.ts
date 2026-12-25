// validation-patterns module of the DOM interface helpers.
import { parseDateString, parseMonthString, parseWeekString } from './tables-data';
import type { PatternNode } from './form-state';
import { isValidFloat, parseDateTimeString, parseTimeString, patternIsRisky } from './form-state';

export function parseSafePattern(source: unknown): PatternNode | null {
  var chars = Array.from(String(source));
  var at = 0;
  var nextId = 1;
  function make(type: string, extra?: Record<string, unknown>): PatternNode {
    var node: { id: number; type: string; [key: string]: unknown } = { id: nextId, type: type };
    nextId += 1;
    if (extra !== undefined) {
      for (var key in extra) node[key] = extra[key];
    }
    return node;
  }
  function readQuantifier() {
    if (at >= chars.length) return null;
    var ch = chars[at];
    var min = -1;
    var max = -1;
    if (ch === '*') {
      min = 0;
      max = Infinity;
      at += 1;
    } else if (ch === '+') {
      min = 1;
      max = Infinity;
      at += 1;
    } else if (ch === '?') {
      min = 0;
      max = 1;
      at += 1;
    } else if (ch === '{') {
      var scan = at + 1;
      var first = '';
      while (scan < chars.length && /[0-9]/.test(chars[scan]!)) {
        first += chars[scan];
        scan += 1;
      }
      if (first !== '') {
        min = Number(first);
        max = min;
        if (chars[scan] === ',') {
          scan += 1;
          var second = '';
          while (scan < chars.length && /[0-9]/.test(chars[scan]!)) {
            second += chars[scan];
            scan += 1;
          }
          max = second === '' ? Infinity : Number(second);
        }
        if (chars[scan] === '}') {
          at = scan + 1;
        } else {
          min = -1;
        }
      }
    }
    if (min < 0) return null;
    if (at < chars.length && chars[at] === '?') at += 1;
    return { min: min, max: max };
  }
  function parseClass(): PatternNode | null {
    var start = at;
    at += 1;
    if (at < chars.length && chars[at] === '^') at += 1;
    if (at < chars.length && chars[at] === ']') at += 1;
    while (at < chars.length) {
      if (chars[at] === '\\') {
        at += 2;
      } else if (chars[at] === '[' && at + 1 < chars.length) {
        at += 1;
        parseClass();
      } else if (chars[at] === ']') {
        at += 1;
        var token = chars.slice(start, at).join('');
        try {
          return make('class', { regex: new RegExp('^(?:' + token + ')$', 'v') });
        } catch (error) {
          return null;
        }
      } else {
        at += 1;
      }
    }
    return null;
  }
  function parseAtom(): PatternNode | null {
    if (at >= chars.length) return null;
    var ch = chars[at];
    if (ch === '^') {
      at += 1;
      return make('start');
    }
    if (ch === '$') {
      at += 1;
      return make('end');
    }
    if (ch === '|') return null;
    var atom;
    if (ch === '(') {
      at += 1;
      if (at < chars.length && chars[at] === '?') {
        if (chars[at + 1] === ':') {
          at += 2;
        } else {
          return null;
        }
      }
      atom = parseAlternation();
      if (atom === null || chars[at] !== ')') return null;
      at += 1;
    } else if (ch === '[') {
      atom = parseClass();
      if (atom === null) return null;
    } else if (ch === '.') {
      at += 1;
      atom = make('class', { regex: /^.$/v });
    } else if (ch === '\\') {
      if (at + 1 >= chars.length) return null;
      var escaped = chars[at + 1];
      if (escaped === 'b' || escaped === 'B') return null;
      if (/[0-9]/.test(escaped!)) return null;
      var escapeStart = at;
      at += 2;
      if (escaped === 'u' && chars[at] === '{') {
        while (at < chars.length && chars[at] !== '}') at += 1;
        if (at < chars.length) at += 1;
      }
      var escapeToken = chars.slice(escapeStart, at).join('');
      try {
        atom = make('class', { regex: new RegExp('^(?:' + escapeToken + ')$', 'v') });
      } catch (error) {
        return null;
      }
    } else {
      at += 1;
      atom = make('literal', { text: ch });
    }
    var quantifier = readQuantifier();
    if (quantifier !== null) {
      atom = make('repeat', {
        child: atom,
        min: quantifier.min,
        max: quantifier.max,
      });
    }
    return atom;
  }
  function parseSequence(): PatternNode | null {
    var items: PatternNode[] = [];
    while (at < chars.length && chars[at] !== ')' && chars[at] !== '|') {
      var atom = parseAtom();
      if (atom === null) return null;
      items.push(atom);
    }
    if (items.length === 0) return make('empty');
    if (items.length === 1) return items[0]!;
    return make('seq', { items: items });
  }
  function parseAlternation(): PatternNode | null {
    var branches: (PatternNode | null)[] = [parseSequence()];
    if (branches[0] === null) return null;
    while (at < chars.length && chars[at] === '|') {
      at += 1;
      var branch = parseSequence();
      if (branch === null) return null;
      branches.push(branch);
    }
    if (branches.length === 1) return branches[0]!;
    return make('alt', { branches: branches as PatternNode[] });
  }
  var root = parseAlternation();
  if (root === null || at !== chars.length) return null;
  return root;
}

export function safePatternMatch(pattern: unknown, value: unknown): boolean | null {
  var root = parseSafePattern(pattern);
  if (root === null) return null;
  var chars = Array.from(String(value));
  var length = chars.length;
  var memo = new Map<string, Set<number>>();
  function ends(node: PatternNode, position: number): Set<number> {
    var key = node.id + ':' + position;
    if (memo.has(key)) return memo.get(key)!;
    var result = new Set<number>();
    if (node['type'] === 'empty') {
      result.add(position);
    } else if (node['type'] === 'start') {
      if (position === 0) result.add(position);
    } else if (node['type'] === 'end') {
      if (position === length) result.add(position);
    } else if (node['type'] === 'literal') {
      if (position < length && chars[position] === node['text']) result.add(position + 1);
    } else if (node['type'] === 'class') {
      if (position < length && node.regex!.test(chars[position]!)) result.add(position + 1);
    } else if (node['type'] === 'alt') {
      for (var branch = 0; branch < node.branches!.length; branch++) {
        var branchEnds = ends(node.branches![branch]!, position);
        branchEnds.forEach(function (end: number) {
          result.add(end);
        });
      }
    } else if (node['type'] === 'seq') {
      var positions = new Set([position]);
      for (var item = 0; item < node.items!.length && positions.size > 0; item++) {
        var next = new Set<number>();
        positions.forEach(function (pos: number) {
          ends(node.items![item]!, pos).forEach(function (end: number) {
            next.add(end);
          });
        });
        positions = next;
      }
      positions.forEach(function (end) {
        result.add(end);
      });
    } else if (node['type'] === 'repeat') {
      var limit = node.max === Infinity ? length - position + node.min! + 2 : node.max!;
      var frontier = new Set([position]);
      for (var count = 0; count <= limit && frontier.size > 0; count++) {
        if (count >= node.min!) {
          frontier.forEach(function (end) {
            result.add(end);
          });
        }
        if (count === limit) break;
        var forward = new Set<number>();
        frontier.forEach(function (pos: number) {
          ends(node.child!, pos).forEach(function (end: number) {
            forward.add(end);
          });
        });
        if (forward.size === 1 && forward.has(position) && count > node.min!) break;
        frontier = forward;
      }
    }
    memo.set(key, result);
    return result;
  }
  return ends(root, 0).has(length);
}

export function patternMismatchValue(pattern: unknown, regex: RegExp, value: string) {
  if (patternIsRisky(pattern)) {
    var safe = safePatternMatch(pattern, value);
    if (safe !== null) return safe === false;
    if (value.length > 12) return true;
  }
  return regex.test(value) === false;
}

export function unitsOf(kind: string, text: string) {
  if (kind === 'number' || kind === 'range') {
    if (isValidFloat(text) === false) return null;
    return Number(text);
  }
  if (kind === 'date') {
    var date = parseDateString(text);
    if (date === null) return null;
    return Date.UTC(date.year, date.month - 1, date.day);
  }
  if (kind === 'month') {
    var month = parseMonthString(text);
    if (month === null) return null;
    return (month.year - 1970) * 12 + (month.month - 1);
  }
  if (kind === 'week') {
    var week = parseWeekString(text);
    if (week === null) return null;
    var januaryFourth = Date.UTC(week.year, 0, 4);
    var weekday = new Date(januaryFourth).getUTCDay();
    var monday = januaryFourth - ((weekday + 6) % 7) * 86400000;
    return monday + (week.week - 1) * 7 * 86400000;
  }
  if (kind === 'time') {
    var time = parseTimeString(text);
    if (time === null) return null;
    return ((time.hour * 60 + time.minute) * 60 + time.second) * 1000 + time.millisecond;
  }
  if (kind === 'datetime-local') {
    var parts = parseDateTimeString(text);
    if (parts === null) return null;
    var t = parts.time;
    return (
      Date.UTC(parts.date.year, parts.date.month - 1, parts.date.day) +
      ((t.hour * 60 + t.minute) * 60 + t.second) * 1000 +
      t.millisecond
    );
  }
  return null;
}

export function stepScale(kind: string) {
  if (kind === 'date') return 86400000;
  if (kind === 'week') return 604800000;
  if (kind === 'time' || kind === 'datetime-local') return 1000;
  return 1;
}

export function defaultStep(kind: string) {
  if (kind === 'time' || kind === 'datetime-local') return 60;
  return 1;
}

export function stepBase(kind: string, minText: unknown) {
  if (minText !== null) {
    var min = unitsOf(kind, String(minText));
    if (min !== null) return min;
  }
  if (kind === 'week') return -259200000;
  return 0;
}

// The canonical text of a number of steps: a date, a month, a week, a time
// or a plain number. The setters of `valueAsNumber` and `valueAsDate`, and
// the two stepping methods, write the value of a field through it.
export function pad(value: number, width: number) {
  var text = String(Math.abs(value));
  while (text.length < width) text = '0' + text;
  return (value < 0 ? '-' : '') + text;
}

export function dateText(ms: number) {
  var date = new Date(ms);
  if (Number.isNaN(date.getTime())) return '';
  var year = date.getUTCFullYear();
  if (year < 1) return '';
  return pad(year, 4) + '-' + pad(date.getUTCMonth() + 1, 2) + '-' + pad(date.getUTCDate(), 2);
}

export function monthText(months: number) {
  var year = 1970 + Math.floor(months / 12);
  var month = months - Math.floor(months / 12) * 12 + 1;
  if (year < 1) return '';
  return pad(year, 4) + '-' + pad(month, 2);
}

// The ISO week-year and week number of a date, as a `week` field writes it.
export function weekText(ms: number) {
  var monday = ms - ((new Date(ms).getUTCDay() + 6) % 7) * 86400000;
  var thursday = monday + 3 * 86400000;
  var year = new Date(thursday).getUTCFullYear();
  if (year < 1) return '';
  var week = Math.floor((thursday - Date.UTC(year, 0, 1)) / (7 * 86400000)) + 1;
  return pad(year, 4) + '-W' + pad(week, 2);
}

export function timeText(ms: number) {
  var day = 86400000;
  var rest = ((ms % day) + day) % day;
  var second = Math.floor(rest / 1000);
  var millisecond = rest - second * 1000;
  var text = pad(Math.floor(second / 3600), 2) + ':' + pad(Math.floor((second % 3600) / 60), 2);
  var seconds = second % 60;
  if (seconds !== 0 || millisecond !== 0) {
    text += ':' + pad(seconds, 2);
    if (millisecond !== 0) text += '.' + pad(millisecond, 3).replace(/0+$/, '');
  }
  return text;
}
