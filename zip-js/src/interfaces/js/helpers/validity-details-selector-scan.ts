// Selector scanning for the dynamic pseudo-classes.
import { topLevelMask } from './core-types';

// Splits a selector into compounds and the combinators between them.
//
// The split ignores parentheses and brackets, so `:not(.a .b)` is one
// compound. Returns null when the selector has no compound.
export function parseComplex(selector: string) {
  var text = selector.trim();
  if (text === '') return null;
  var mask = topLevelMask(text);
  var compounds: string[] = [];
  var combinators: string[] = [];
  var current = '';
  var pending = '';
  function flush() {
    if (current === '') return;
    if (compounds.length > 0) combinators.push(pending === '' ? ' ' : pending);
    compounds.push(current);
    current = '';
    pending = '';
  }
  for (var index = 0; index < text.length; index++) {
    var code = text.charAt(index);
    var top = mask[index] === true;
    if (top && (code === '>' || code === '+' || code === '~')) {
      flush();
      pending = code;
      continue;
    }
    if (top && /\s/.test(code)) {
      flush();
      if (compounds.length > 0 && pending === '') pending = ' ';
      continue;
    }
    current += code;
  }
  flush();
  if (compounds.length === 0) return null;
  return { compounds: compounds, combinators: combinators };
}

var DYNAMIC_PSEUDO_NAMES: Record<string, boolean> = {
  hover: true,
  invalid: true,
  valid: true,
  'user-invalid': true,
  'user-valid': true,
  'read-only': true,
  'read-write': true,
  active: true,
  'focus-visible': true,
  'focus-within': true,
  focus: true,
  'popover-open': true,
  'placeholder-shown': true,
  'out-of-range': true,
  'in-range': true,
  indeterminate: true,
  checked: true,
  required: true,
  optional: true,
  default: true,
};

function isIdentCode(code: string) {
  return /[A-Za-z0-9_-]/.test(code);
}

function closingParen(text: string, open: number) {
  var depth = 0;
  var quote = '';
  for (var index = open; index < text.length; index++) {
    var code = text.charAt(index);
    if (quote !== '') {
      if (code === '\\') index += 1;
      else if (code === quote) quote = '';
      continue;
    }
    if (code === '"' || code === "'") {
      quote = code;
      continue;
    }
    if (code === '(') depth += 1;
    else if (code === ')') {
      depth -= 1;
      if (depth === 0) return index;
    }
  }
  return -1;
}

// Finds the dynamic pseudo-classes of a selector at the top level, including
// `:not()`, `:is()`, `:where()` and `:has()` when their arguments hold one.
export function scanCompound(compound: string) {
  var pseudos: string[] = [];
  var functions: Array<{ name: string; args: string }> = [];
  var base = '';
  var quote = '';
  var brackets = 0;
  for (var index = 0; index < compound.length; index++) {
    var code = compound.charAt(index);
    if (quote !== '') {
      base += code;
      if (code === '\\' && index + 1 < compound.length) {
        base += compound.charAt(index + 1);
        index += 1;
      } else if (code === quote) quote = '';
      continue;
    }
    if (code === '"' || code === "'") {
      quote = code;
      base += code;
      continue;
    }
    if (code === '[') {
      brackets += 1;
      base += code;
      continue;
    }
    if (code === ']') {
      brackets = Math.max(0, brackets - 1);
      base += code;
      continue;
    }
    if (code !== ':' || brackets > 0 || compound.charAt(index + 1) === ':') {
      base += code;
      continue;
    }
    var end = index + 1;
    while (end < compound.length && isIdentCode(compound.charAt(end))) end += 1;
    var name = compound.slice(index + 1, end).toLowerCase();
    if (compound.charAt(end) === '(') {
      var close = closingParen(compound, end);
      if (close < 0) {
        base += compound.slice(index);
        break;
      }
      var args = compound.slice(end + 1, close);
      if (
        (name === 'not' || name === 'is' || name === 'where' || name === 'has') &&
        containsDynamic(args)
      ) {
        functions.push({ name: name, args: args });
      } else {
        base += compound.slice(index, close + 1);
      }
      index = close;
      continue;
    }
    if (DYNAMIC_PSEUDO_NAMES[name] === true) {
      pseudos.push(name);
    } else {
      base += compound.slice(index, end);
    }
    index = end - 1;
  }
  var trimmed = base.trim();
  return {
    base: trimmed === '' ? '*' : trimmed,
    pseudos: pseudos,
    functions: functions,
    dynamic: pseudos.length > 0 || functions.length > 0,
  };
}

export function containsDynamic(text: string) {
  var quote = '';
  var brackets = 0;
  for (var index = 0; index < text.length; index++) {
    var code = text.charAt(index);
    if (quote !== '') {
      if (code === '\\') index += 1;
      else if (code === quote) quote = '';
      continue;
    }
    if (code === '"' || code === "'") {
      quote = code;
      continue;
    }
    if (code === '[') {
      brackets += 1;
      continue;
    }
    if (code === ']') {
      brackets = Math.max(0, brackets - 1);
      continue;
    }
    if (code !== ':' || brackets > 0 || text.charAt(index + 1) === ':') continue;
    var end = index + 1;
    while (end < text.length && isIdentCode(text.charAt(end))) end += 1;
    var name = text.slice(index + 1, end).toLowerCase();
    if (text.charAt(end) === '(') {
      var close = closingParen(text, end);
      if (close < 0) return false;
      var args = text.slice(end + 1, close);
      if (name === 'not' || name === 'is' || name === 'where' || name === 'has') {
        if (containsDynamic(args)) return true;
      }
      index = close;
      continue;
    }
    if (DYNAMIC_PSEUDO_NAMES[name] === true) return true;
    index = end - 1;
  }
  return false;
}
