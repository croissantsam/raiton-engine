import { fmtNum } from './normalize-length';
import { LENGTH_FACTORS } from './state';
import { find, put } from './properties';
import { fontShorthandFamily } from './mathml';
import type { StyleItem } from './computed-values-types';

export function computedMathLength(
  raw: unknown,
  fontSize: number,
  allowNormal: boolean,
): string | null {
  var text = String(raw).trim();
  var lower = text.toLowerCase();
  if (lower === 'normal') return allowNormal ? 'normal' : null;
  if (lower === 'inherit' || lower === 'unset') return null;
  var match = /^(-?(?:[0-9]+(?:\.[0-9]+)?|\.[0-9]+))([a-zA-Z%]*)$/.exec(text);
  if (match === null) return null;
  var number = Number(match[1]);
  var unit = match[2]!.toLowerCase();
  var factor = 1;
  if (unit === '' || unit === 'px') factor = 1;
  else if (unit === 'em') factor = fontSize;
  else if (unit === 'rem') factor = 16;
  else if (unit === '%') factor = fontSize / 100;
  else if (LENGTH_FACTORS[unit] !== undefined) factor = LENGTH_FACTORS[unit]!;
  else return null;
  return fmtNum(number * factor) + 'px';
}

export function mathRootProperty(name: string, raw: unknown, fontSize: number): string | null {
  var text = String(raw).trim();
  var lower = text.toLowerCase();
  if (name === 'font-family') return text === '' ? null : text;
  if (name === 'direction') return lower === 'rtl' ? 'rtl' : 'ltr';
  if (name === 'writing-mode') return 'horizontal-tb';
  if (name === 'font-style') {
    if (lower === 'italic' || lower === 'oblique' || lower === 'normal') return lower;
    return 'normal';
  }
  if (name === 'font-weight') {
    if (lower === 'bold') return '700';
    if (lower === 'normal') return '400';
    if (/^[1-9][0-9]{0,2}$/.test(lower)) return lower;
    return '400';
  }
  if (name === 'line-height') {
    if (lower === 'normal') return 'normal';
    if (/^[0-9]*\.?[0-9]+$/.test(lower)) {
      return fmtNum(Number(lower) * fontSize) + 'px';
    }
    return computedMathLength(text, fontSize, false);
  }
  return computedMathLength(text, fontSize, name === 'letter-spacing' || name === 'word-spacing');
}

export function mathRootDefaults(items: StyleItem[], fontSize: number): void {
  if (find(items, 'font-family') === -1) {
    var shorthandPosition = find(items, 'font');
    if (shorthandPosition !== -1) {
      var shorthandFamily = fontShorthandFamily(String(items[shorthandPosition]!.value));
      if (shorthandFamily !== '') put(items, 'font-family', shorthandFamily, false);
    }
  }
  var defaults: Record<string, string> = {
    direction: 'ltr',
    'writing-mode': 'horizontal-tb',
    'font-family': 'math',
    'text-indent': '0px',
    'letter-spacing': 'normal',
    'line-height': 'normal',
    'word-spacing': '0px',
    'font-style': 'normal',
    'font-weight': '400',
  };
  var names = Object.keys(defaults);
  for (var index = 0; index < names.length; index++) {
    var name = names[index];
    var value = defaults[name!];
    var position = find(items, name!);
    if (position !== -1) {
      var computed = mathRootProperty(name!, items[position]!.value, fontSize);
      if (computed !== null) value = computed;
      put(items, name!, value!, items[position]!.important);
    } else {
      put(items, name!, value!, false);
    }
  }
}
