import { normalizeColor } from './normalize-color';
import { normalizeLength } from './normalize-length';
import { canonicalMathValue, mathValueKind } from './math-canonical';

var KEYWORD_PROPERTIES: Record<string, string> = {
  'alignment-baseline':
    'baseline text-bottom alphabetic ideographic middle central mathematical hanging text-top',
  'animation-composition': 'replace add accumulate',
  'animation-fill-mode': 'none forwards backwards both',
  'animation-play-state': 'running paused',
  'border-collapse': 'separate collapse',
  'border-block-start-style': 'none hidden dotted dashed solid double groove ridge inset outset',
  'border-top-style': 'none hidden dotted dashed solid double groove ridge inset outset',
  'border-right-style': 'none hidden dotted dashed solid double groove ridge inset outset',
  'border-bottom-style': 'none hidden dotted dashed solid double groove ridge inset outset',
  'border-left-style': 'none hidden dotted dashed solid double groove ridge inset outset',
  'border-block-end-style': 'none hidden dotted dashed solid double groove ridge inset outset',
  'border-inline-start-style': 'none hidden dotted dashed solid double groove ridge inset outset',
  'border-inline-end-style': 'none hidden dotted dashed solid double groove ridge inset outset',
  'break-after':
    'auto avoid avoid-page page left right recto verso avoid-column column avoid-region region',
  'break-before':
    'auto avoid avoid-page page left right recto verso avoid-column column avoid-region region',
  'break-inside': 'auto avoid avoid-page avoid-column avoid-region',
  'box-decoration-break': 'slice clone',
  'box-sizing': 'content-box border-box',
  'caption-side': 'top bottom',
  clear: 'none left right both inline-start inline-end',
  'column-fill': 'auto balance balance-all',
  'column-rule-style': 'none hidden dotted dashed solid double groove ridge inset outset',
  'column-span': 'none all auto',
  direction: 'ltr rtl',
  'dominant-baseline':
    'auto text-bottom alphabetic ideographic middle central mathematical hanging text-top',
  'empty-cells': 'show hide',
  'field-sizing': 'fixed content',
  'flex-direction': 'row row-reverse column column-reverse',
  'flex-wrap': 'nowrap wrap wrap-reverse',
  float: 'none left right inline-start inline-end',
  'forced-color-adjust': 'auto none preserve-parent-color',
  interactivity: 'auto inert',
  isolation: 'auto isolate',
  'list-style-position': 'inside outside',
  'mix-blend-mode':
    'normal multiply screen overlay darken lighten color-dodge color-burn hard-light soft-light difference exclusion hue saturation color luminosity plus-darker plus-lighter',
  'image-orientation': 'from-image none',
  'object-fit': 'fill contain cover none scale-down',
  'outline-style': 'auto none dotted dashed solid double groove ridge inset outset',
  'reading-flow': 'normal source-order flex-visual flex-flow grid-rows grid-columns grid-order',
  'overflow-anchor': 'auto none',
  'overflow-wrap': 'normal break-word anywhere',
  'overflow-x': 'visible hidden clip scroll auto overlay',
  'overflow-y': 'visible hidden clip scroll auto overlay',
  'overscroll-behavior-block': 'contain none auto chain',
  'overscroll-behavior-inline': 'contain none auto chain',
  'overscroll-behavior-x': 'contain none auto chain',
  'overscroll-behavior-y': 'contain none auto chain',
  position: 'static relative absolute sticky fixed',
  'print-color-adjust': 'economy exact',
  resize: 'none both horizontal vertical block inline',
  'ruby-align': 'start center space-between space-around',
  'scroll-behavior': 'auto smooth',
  'scrollbar-width': 'auto thin none',
  'text-decoration-skip-ink': 'auto none all',
  'font-synthesis': 'none weight style small-caps position',
  'font-synthesis-small-caps': 'auto none',
  'font-synthesis-style': 'auto none',
  'font-synthesis-weight': 'auto none',
  'frame-sizing': 'auto content-width content-height content-inline-size content-block-size',
  'scroll-initial-target': 'none nearest',
  'ruby-merge': 'separate merge auto',
  'ruby-overhang': 'auto spaces none',
  'ruby-position': 'over under inter-character',
  'table-layout': 'auto fixed',
  'transform-box': 'content-box border-box fill-box stroke-box view-box',
  'unicode-bidi': 'normal embed isolate bidi-override isolate-override plaintext',
  'user-select': 'auto text none contain all',
  visibility: 'visible hidden collapse',
  'word-break': 'normal break-all keep-all break-word keep-hangul manual auto-phrase',
  'word-wrap': 'normal break-word anywhere',
};

// Color properties. `single` takes one color, `list` takes one to four
// colors for the border sides, and `caret` also takes the two-value form
// `<color> [auto | <color>]?` plus a lone `auto`.
var COLOR_PROPERTIES: Record<string, string> = {
  color: 'single',
  'background-color': 'single',
  'border-bottom-color': 'single',
  'border-color': 'list',
  'border-left-color': 'single',
  'border-right-color': 'single',
  'border-top-color': 'single',
  'border-block-start-color': 'single',
  'border-block-end-color': 'single',
  'border-inline-start-color': 'single',
  'border-inline-end-color': 'single',
  'caret-color': 'caret',
  'column-rule-color': 'single',
  'scrollbar-color': 'scrollbar',
};

var MODERN_COLOR_FUNCTION = /^(?:lab|lch|oklab|oklch|color|color-mix|light-dark|device-cmyk)\(/i;

// Size properties. Each accepts a non-negative length, percentage, calc() or
// a content keyword. `allowAuto` adds `auto`, `allowNone` adds `none`,
// `allowBox` adds one `content-box` or `border-box` word, and
// `allowAvailable` adds the `available` and bare `fit-content` keywords.
export var SIZE_PROPERTIES: Record<
  string,
  { allowAuto: boolean; allowNone: boolean; allowBox: boolean; allowAvailable: boolean }
> = {
  width: { allowAuto: true, allowNone: false, allowBox: false, allowAvailable: true },
  height: { allowAuto: true, allowNone: false, allowBox: false, allowAvailable: true },
  'block-size': { allowAuto: true, allowNone: false, allowBox: false, allowAvailable: false },
  'inline-size': { allowAuto: true, allowNone: false, allowBox: false, allowAvailable: false },
  'min-block-size': { allowAuto: true, allowNone: false, allowBox: false, allowAvailable: false },
  'min-inline-size': { allowAuto: true, allowNone: false, allowBox: false, allowAvailable: false },
  'min-height': { allowAuto: true, allowNone: false, allowBox: false, allowAvailable: false },
  'min-width': { allowAuto: true, allowNone: false, allowBox: false, allowAvailable: false },
  'max-block-size': { allowAuto: false, allowNone: true, allowBox: false, allowAvailable: false },
  'max-inline-size': { allowAuto: false, allowNone: true, allowBox: false, allowAvailable: false },
  'max-height': { allowAuto: false, allowNone: true, allowBox: true, allowAvailable: true },
  'max-width': { allowAuto: false, allowNone: true, allowBox: true, allowAvailable: true },
};

var SIZE_LENGTH = {
  kind: 'length',
  allowUnitlessZero: true,
  allowPercent: true,
  nonneg: true,
  initial: 'auto',
} as const;

export function isSizeProperty(name: string): boolean {
  return SIZE_PROPERTIES[name] !== undefined;
}

export var WIDE_KEYWORDS: Record<string, boolean> = {
  inherit: true,
  initial: true,
  unset: true,
  revert: true,
  'revert-rule': true,
  'revert-layer': true,
};

// Grammars of number properties. `integer` rejects fractional values;
// `allowAuto` accepts the `auto` keyword; `minOne` rejects zero and negatives.
var NUMBER_PROPERTIES: Record<string, { integer: boolean; allowAuto: boolean; minOne: boolean }> = {
  'column-count': { integer: true, allowAuto: true, minOne: true },
  'flex-grow': { integer: false, allowAuto: false, minOne: false },
  'flex-shrink': { integer: false, allowAuto: false, minOne: false },
  order: { integer: true, allowAuto: false, minOne: false },
  orphans: { integer: true, allowAuto: false, minOne: true },
  widows: { integer: true, allowAuto: false, minOne: true },
  'z-index': { integer: true, allowAuto: true, minOne: false },
};

var NUMBER_SYNTAX = /^[+]?(?:\d+(?:\.\d+)?|\.\d+)(?:e[+-]?\d+)?$/;
var INTEGER_SYNTAX = /^[+-]?\d+$/;
export var MATH_FUNCTION =
  /^(?:calc|min|max|clamp|progress|round|mod|rem|abs|sign|pow|sqrt|hypot|log|exp|sin|cos|tan|asin|acos|atan|atan2)\(.*\)$/;

// Length properties that accept a math function in their value. The table
// records whether a percentage is allowed and leaves non-math values to the
// later passes.
export var LENGTH_MATH_PROPERTIES: Record<string, { allowPercent: boolean }> = {
  'margin-top': { allowPercent: true },
  'margin-right': { allowPercent: true },
  'margin-bottom': { allowPercent: true },
  'margin-left': { allowPercent: true },
  'margin-block-start': { allowPercent: true },
  'margin-block-end': { allowPercent: true },
  'margin-inline-start': { allowPercent: true },
  'margin-inline-end': { allowPercent: true },
  'padding-top': { allowPercent: true },
  'padding-right': { allowPercent: true },
  'padding-bottom': { allowPercent: true },
  'padding-left': { allowPercent: true },
  'padding-block-start': { allowPercent: true },
  'padding-block-end': { allowPercent: true },
  'padding-inline-start': { allowPercent: true },
  'padding-inline-end': { allowPercent: true },
  'border-top-width': { allowPercent: false },
  'border-right-width': { allowPercent: false },
  'border-bottom-width': { allowPercent: false },
  'border-left-width': { allowPercent: false },
  'border-block-start-width': { allowPercent: false },
  'border-block-end-width': { allowPercent: false },
  'border-inline-start-width': { allowPercent: false },
  'border-inline-end-width': { allowPercent: false },
  'text-indent': { allowPercent: true },
  'word-spacing': { allowPercent: true },
};

export function checkKeyword(name: string, text: string): string | null | undefined {
  var allowed = KEYWORD_PROPERTIES[name];
  if (allowed === undefined) return undefined;
  var lower = text.toLowerCase();
  if (WIDE_KEYWORDS[lower] === true) return lower;
  if (/var\(|env\(|attr\(/.test(lower)) return text;
  var words = allowed.split(' ');
  for (var index = 0; index < words.length; index++) {
    if (words[index] === lower) return lower;
  }
  return null;
}

export function balanced(text: string): boolean {
  var depth = 0;
  for (var index = 0; index < text.length; index++) {
    var ch = text.charAt(index);
    if (ch === '(') depth++;
    else if (ch === ')') {
      depth--;
      if (depth < 0) return false;
    }
  }
  return depth === 0;
}

export function colorTokens(text: string): string[] {
  var parts: string[] = [];
  var current = '';
  var depth = 0;
  for (var index = 0; index < text.length; index++) {
    var ch = text.charAt(index);
    if (ch === '(') depth++;
    else if (ch === ')' && depth > 0) depth--;
    if (depth === 0 && /[ \t\n\r\f]/.test(ch)) {
      if (current !== '') {
        parts.push(current);
        current = '';
      }
      continue;
    }
    current += ch;
  }
  if (current !== '') parts.push(current);
  return parts;
}

function modernColorTokens(inner: string): string[] | null {
  var tokens: string[] = [];
  var current = '';
  var depth = 0;
  for (var index = 0; index < inner.length; index++) {
    var ch = inner.charAt(index);
    if (ch === '(') depth++;
    else if (ch === ')') {
      depth--;
      if (depth < 0) return null;
    }
    if (depth === 0 && ch === ',') return null;
    if (depth === 0 && (ch === ' ' || ch === '\t' || ch === '\n' || ch === '\r' || ch === '\f')) {
      if (current !== '') {
        tokens.push(current);
        current = '';
      }
      continue;
    }
    if (depth === 0 && ch === '/') {
      if (current !== '') {
        tokens.push(current);
        current = '';
      }
      tokens.push('/');
      continue;
    }
    current += ch;
  }
  if (depth !== 0) return null;
  if (current !== '') tokens.push(current);
  return tokens;
}

function colorComponent(token: string, angle: boolean): boolean {
  if (token === 'none') return true;
  if (/^[a-z-]+\(/i.test(token)) return balanced(token);
  if (/^[+-]?(?:\d+(?:\.\d+)?|\.\d+)(?:e[+-]?\d+)?%$/i.test(token)) return true;
  if (/^[+-]?(?:\d+(?:\.\d+)?|\.\d+)(?:e[+-]?\d+)?$/i.test(token)) return true;
  if (angle && /^[+-]?(?:\d+(?:\.\d+)?|\.\d+)(?:e[+-]?\d+)?(?:deg|rad|grad|turn)$/i.test(token)) {
    return true;
  }
  return false;
}

function validModernColor(name: string, inner: string): boolean {
  var tokens = modernColorTokens(inner);
  if (tokens === null || (tokens.length !== 3 && tokens.length !== 5)) return false;
  if (tokens.length === 5 && tokens[3] !== '/') return false;
  if (!colorComponent(tokens[0]!, name === 'hwb' || name === 'lch' || name === 'oklch')) {
    return false;
  }
  var secondAngle = false;
  var thirdAngle = name === 'lch' || name === 'oklch';
  if (!colorComponent(tokens[1]!, secondAngle)) return false;
  if (!colorComponent(tokens[2]!, thirdAngle)) return false;
  if (tokens.length === 5 && !colorComponent(tokens[4]!, false)) return false;
  return true;
}

export function checkColorToken(token: string): string | null {
  if (!balanced(token)) return null;
  var normalized = normalizeColor(token);
  if (normalized !== null) return normalized;
  if (/^(?:rgba?|hsla?)\(/i.test(token)) {
    if (/^(?:rgba?|hsla?)\(\s*from\b/i.test(token)) return token;
    return null;
  }
  var fnMatch = /^([a-z-]+)\(/.exec(token);
  if (fnMatch !== null) {
    var fnName = fnMatch[1]!.toLowerCase();
    if (
      fnName === 'hwb' ||
      fnName === 'lab' ||
      fnName === 'lch' ||
      fnName === 'oklab' ||
      fnName === 'oklch'
    ) {
      if (/^[a-z-]+\(\s*from\b/i.test(token)) return token;
      return validModernColor(fnName, token.slice(fnMatch[0].length, -1)) ? token : null;
    }
    if (fnName === 'color' && /^color\(\s*from\b/i.test(token)) return token;
    if (fnName === 'color-mix' || fnName === 'light-dark' || fnName === 'device-cmyk') return token;
  }
  if (/^contrast-color\(/i.test(token)) {
    return /^contrast-color\(\s*(?!(?:max|min)\b)(?:#[0-9a-fA-F]{3,8}|[a-zA-Z]+(?:\([^()]*\))?)\s*\)$/.test(
      token,
    )
      ? token
      : null;
  }
  return null;
}

export function checkColor(name: string, text: string): string | null | undefined {
  var mode = COLOR_PROPERTIES[name];
  if (mode === undefined) return undefined;
  var lower = text.toLowerCase();
  if (WIDE_KEYWORDS[lower] === true) return lower;
  if (/var\(|env\(|attr\(/.test(lower)) return text;
  if (mode === 'single') return checkColorToken(text);
  var tokens = colorTokens(text);
  if (tokens.length === 0) return null;
  if (mode === 'scrollbar') {
    if (tokens.length === 1) return tokens[0]!.toLowerCase() === 'auto' ? 'auto' : null;
    if (tokens.length !== 2) return null;
    var track = checkColorToken(tokens[0]!);
    if (track === null) return null;
    var thumb = checkColorToken(tokens[1]!);
    if (thumb === null) return null;
    return track + ' ' + thumb;
  }
  if (mode === 'caret') {
    if (tokens.length > 2) return null;
    if (tokens[0]!.toLowerCase() === 'auto') {
      return tokens.length === 1 ? 'auto' : null;
    }
    var first = checkColorToken(tokens[0]!);
    if (first === null) return null;
    if (tokens.length === 1) return first;
    if (tokens[1]!.toLowerCase() === 'auto') return first + ' auto';
    var second = checkColorToken(tokens[1]!);
    return second === null ? null : first + ' ' + second;
  }
  if (tokens.length > 4) return null;
  var parts: string[] = [];
  for (var index = 0; index < tokens.length; index++) {
    var value = checkColorToken(tokens[index]!);
    if (value === null) return null;
    parts.push(value);
  }
  return parts.join(' ');
}

function normalizeSizeInner(inner: string): string | null {
  if (inner === '') return null;
  if (/^(?:calc|min|max|clamp|progress)\(/i.test(inner)) {
    if (!balanced(inner) || inner.charAt(inner.length - 1) !== ')') return null;
    var kind = mathValueKind(inner);
    if (kind !== 'length' && kind !== 'percentage' && kind !== 'mixed') return null;
    return canonicalMathValue(inner);
  }
  return normalizeLength(SIZE_LENGTH, inner, 'specified');
}

export function checkSizeToken(
  token: string,
  grammar: { allowAuto: boolean; allowNone: boolean; allowBox: boolean; allowAvailable: boolean },
): string | null {
  if (token === 'content-box' || token === 'border-box') {
    return grammar.allowBox ? token : null;
  }
  if (token === 'auto') return grammar.allowAuto ? token : null;
  if (token === 'none') return grammar.allowNone ? token : null;
  if (token === 'min-content' || token === 'max-content') return token;
  if (token === 'fit-content') return grammar.allowAvailable ? token : null;
  if (token === 'available') return grammar.allowAvailable ? token : null;
  if (token.slice(0, 12) === 'fit-content(' && token.charAt(token.length - 1) === ')') {
    if (!balanced(token)) return null;
    var inner = token.slice(12, -1).trim();
    var normalizedInner = normalizeSizeInner(inner);
    return normalizedInner === null ? null : 'fit-content(' + normalizedInner + ')';
  }
  if (token.slice(0, 8) === 'stretch(' && token.charAt(token.length - 1) === ')') {
    if (!balanced(token)) return null;
    var stretchInner = token.slice(8, -1).trim();
    if (stretchInner === '') return null;
    var normalizedStretch = normalizeSizeInner(stretchInner);
    return normalizedStretch === null ? null : 'stretch(' + normalizedStretch + ')';
  }
  if (/^(?:calc|min|max|clamp|progress)\(/i.test(token)) {
    if (!balanced(token) || token.charAt(token.length - 1) !== ')') return null;
    var mathKind = mathValueKind(token);
    if (mathKind !== 'length' && mathKind !== 'percentage' && mathKind !== 'mixed') return null;
    return canonicalMathValue(token);
  }
  return normalizeLength(SIZE_LENGTH, token, 'specified');
}

export function checkSize(name: string, text: string): string | null | undefined {
  var grammar = SIZE_PROPERTIES[name];
  if (grammar === undefined) return undefined;
  var lower = text.toLowerCase();
  if (WIDE_KEYWORDS[lower] === true) return lower;
  if (/var\(|env\(|attr\(/.test(lower)) return text;
  var tokens = colorTokens(lower);
  if (tokens.length === 0 || tokens.length > 2) return null;
  var size: string | null = null;
  var box: string | null = null;
  for (var index = 0; index < tokens.length; index++) {
    var token = tokens[index]!;
    if (token === 'content-box' || token === 'border-box') {
      if (box !== null || !grammar.allowBox) return null;
      box = token;
      continue;
    }
    if (size !== null) return null;
    size = checkSizeToken(token, grammar);
    if (size === null) return null;
  }
  if (size === null) return null;
  return box === null ? size : size + ' ' + box;
}

export function checkNumber(name: string, text: string): string | null | undefined {
  var grammar = NUMBER_PROPERTIES[name];
  if (grammar === undefined) return undefined;
  var lower = text.toLowerCase();
  if (WIDE_KEYWORDS[lower] === true) return lower;
  if (/var\(|env\(|attr\(/.test(lower)) return text;
  if (MATH_FUNCTION.test(lower)) {
    var closed = text;
    var openParens = 0;
    for (var charIndex = 0; charIndex < closed.length; charIndex++) {
      if (closed.charAt(charIndex) === '(') openParens++;
      else if (closed.charAt(charIndex) === ')') openParens--;
    }
    while (openParens-- > 0) closed += ')';
    if (!balanced(closed)) return null;
    var numberKind = mathValueKind(closed);
    if (numberKind !== 'number') return null;
    return canonicalMathValue(closed);
  }
  if (lower === 'auto') return grammar.allowAuto ? lower : null;
  if (grammar.integer) {
    if (!INTEGER_SYNTAX.test(lower)) return null;
    var whole = parseInt(lower, 10);
    if (grammar.minOne && whole < 1) return null;
    return String(whole);
  }
  if (!NUMBER_SYNTAX.test(lower)) return null;
  var parsed = Number(lower);
  return isFinite(parsed) ? String(parsed) : null;
}

// `opacity` takes a number or percentage, and a `calc()` of one of those.
