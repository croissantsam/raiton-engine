import type { RepeatInfo, SmilElement } from './types';

// ----- Time parsing -----------------------------------------------------

export function parseClock(text: string | null): number | null {
  if (text === null || text === undefined) return null;
  var source = String(text).trim();
  if (source === '') return null;
  if (source === 'indefinite') return Infinity;
  if (source.indexOf(':') !== -1) {
    var parts = source.split(':');
    if (parts.length === 3) {
      if (!/^[0-9]+$/.test(parts[0]!)) return null;
      if (!/^[0-9]{2}$/.test(parts[1]!)) return null;
      if (!/^[0-9]{2}(?:\.[0-9]+)?$/.test(parts[2]!)) return null;
      var hours = Number(parts[0]);
      var minutes = Number(parts[1]);
      var seconds = Number(parts[2]);
      if (minutes > 59 || seconds >= 60) return null;
      return hours * 3600 + minutes * 60 + seconds;
    }
    if (parts.length === 2) {
      if (!/^[0-9]{2}$/.test(parts[0]!)) return null;
      if (!/^[0-9]{2}(?:\.[0-9]+)?$/.test(parts[1]!)) return null;
      var mins = Number(parts[0]);
      var secs = Number(parts[1]);
      if (mins > 59 || secs >= 60) return null;
      return mins * 60 + secs;
    }
    return null;
  }
  var match = /^([+-]?(?:\d+(?:\.\d+)?|\.\d+))(h|min|s|ms)?$/.exec(source);
  if (match === null) return null;
  var value = Number(match[1]);
  if (!isFinite(value)) return null;
  var unit = match[2] || 's';
  if (unit === 'ms') return value / 1000;
  if (unit === 'min') return value * 60;
  if (unit === 'h') return value * 3600;
  return value;
}

export function parseBeginList(text: string | null): string[] {
  if (text === null || text === undefined) return ['0s'];
  var parts = String(text).split(/[;,]/);
  var list: string[] = [];
  for (var i = 0; i < parts.length; i++) {
    var part = parts[i]!.trim();
    if (part !== '') list.push(part);
  }
  return list.length === 0 ? ['0s'] : list;
}

export function parseEndList(animation: SmilElement): string[] {
  var text = animation.getAttribute('end');
  if (text === null || text === undefined) return [];
  var parts = String(text).split(/[;,]/);
  var list: string[] = [];
  for (var i = 0; i < parts.length; i++) {
    var part = parts[i]!.trim();
    if (part !== '') list.push(part);
  }
  return list;
}

export function parseDuration(animation: SmilElement): number {
  var text = animation.getAttribute('dur');
  if (text === null || text === undefined) return Infinity;
  var value = parseClock(text);
  if (value === null) return -1;
  if (value < 0) return 0;
  return value;
}

export function parseRepeat(animation: SmilElement): RepeatInfo {
  var count = 1;
  var countText = animation.getAttribute('repeatCount');
  var indefiniteCount = false;
  if (countText !== null && countText !== undefined) {
    var trimmed = String(countText).trim();
    if (trimmed === 'indefinite') {
      indefiniteCount = true;
      count = Infinity;
    } else {
      var number = Number(trimmed);
      if (isFinite(number) && number > 0) count = number;
      else if (number === 0) count = 0;
    }
  }
  var repeatDur = Infinity;
  var durText = animation.getAttribute('repeatDur');
  if (durText !== null && durText !== undefined) {
    var parsed = parseClock(durText);
    if (parsed !== null) repeatDur = parsed;
  }
  if (repeatDur < Infinity && (countText === null || countText === undefined)) {
    count = Infinity;
    indefiniteCount = true;
  }
  return { count: count, indefiniteCount: indefiniteCount, repeatDur: repeatDur };
}
