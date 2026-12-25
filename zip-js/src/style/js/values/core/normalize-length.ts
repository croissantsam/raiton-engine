import { CMS_KEYWORDS, LENGTH_FACTORS } from './state';
import { canonicalMathValue, computedMathValue, mathValueKind } from './math-canonical';
import type { CalcValue, StyleCtx, SvgDef } from './state';

export var LARGE_COMPUTED_VALUE = 100000000;

export function fmtNum(value: number): string {
  if (!isFinite(value)) return '0';
  var rounded = Math.round(value * 1000000) / 1000000;
  if (Object.is(rounded, -0)) rounded = 0;
  return String(rounded);
}

// Formats a computed number whose math result is NaN or infinite: NaN becomes
// zero and an infinity clamps to a large finite value.
export function fmtComputedNumber(value: number): string {
  if (isNaN(value)) return '0';
  if (value === Infinity) return String(LARGE_COMPUTED_VALUE);
  if (value === -Infinity) return String(-LARGE_COMPUTED_VALUE);
  return fmtNum(value);
}

export function numericToken(text: string): RegExpExecArray | null {
  return /^([+-]?(?:\d+(?:\.\d+)?|\.\d+)(?:e[+-]?\d+)?)([a-z%]*)$/i.exec(text);
}

var RELATIVE_LENGTH_UNITS: Record<string, boolean> = {
  em: true,
  rem: true,
  ex: true,
  rex: true,
  cap: true,
  rcap: true,
  ch: true,
  rch: true,
  ic: true,
  ric: true,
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
  svi: true,
  svb: true,
  svmin: true,
  svmax: true,
  lvw: true,
  lvh: true,
  lvi: true,
  lvb: true,
  lvmin: true,
  lvmax: true,
  dvw: true,
  dvh: true,
  dvi: true,
  dvb: true,
  dvmin: true,
  dvmax: true,
  cqw: true,
  cqh: true,
  cqi: true,
  cqb: true,
  cqmin: true,
  cqmax: true,
};

export function isLengthUnit(unit: string): boolean {
  var lower = unit.toLowerCase();
  return LENGTH_FACTORS[lower] !== undefined || RELATIVE_LENGTH_UNITS[lower] === true;
}

export function lengthFactor(unit: unknown, ctx: StyleCtx | null | undefined): number | null {
  var lower = String(unit).toLowerCase();
  if (lower === '' || lower === 'px') return 1;
  if (LENGTH_FACTORS[lower] !== undefined) return LENGTH_FACTORS[lower]!;
  var font = ctx && ctx.fontSize ? ctx.fontSize : 16;
  var rootFont = ctx && ctx.rootFontSize ? ctx.rootFontSize : 16;
  if (lower === 'em') return font;
  if (lower === 'ex') return font * 0.52;
  if (lower === 'ch') return font * 0.5;
  if (lower === 'cap') return font * 0.7;
  if (lower === 'ic') return font;
  if (lower === 'rex') return rootFont * 0.52;
  if (lower === 'rch') return rootFont * 0.5;
  if (lower === 'rcap') return rootFont * 0.7;
  if (lower === 'ric') return rootFont;
  if (lower === 'lh') return ctx && ctx.lineHeight !== undefined ? ctx.lineHeight : font * 1.2;
  if (lower === 'rem') return rootFont;
  if (lower === 'rlh') {
    if (ctx && ctx.rootLineHeight !== undefined) return ctx.rootLineHeight;
    var rootForLine = ctx && ctx.rootFontSize ? ctx.rootFontSize : 16;
    return rootForLine * 1.2;
  }
  if (
    lower === 'vw' ||
    lower === 'vh' ||
    lower === 'vmin' ||
    lower === 'vmax' ||
    lower === 'cqw' ||
    lower === 'cqh' ||
    lower === 'cqi' ||
    lower === 'cqb' ||
    lower === 'cqmin' ||
    lower === 'cqmax'
  ) {
    var width = ctx && ctx.viewport ? ctx.viewport.width : globalThis.innerWidth || 1024;
    var height = ctx && ctx.viewport ? ctx.viewport.height : globalThis.innerHeight || 768;
    if (lower === 'vw' || lower === 'cqw' || lower === 'cqi') return width / 100;
    if (lower === 'vh' || lower === 'cqh' || lower === 'cqb') return height / 100;
    if (lower === 'vmin' || lower === 'cqmin') return Math.min(width, height) / 100;
    return Math.max(width, height) / 100;
  }
  return null;
}

export function calcExpression(
  expression: unknown,
  numeric: boolean,
  ctx: StyleCtx,
): CalcValue | null {
  var tokens: (string | { literal: boolean; number: number; unit: string })[] = [];
  var index = 0;
  var source = String(expression);
  while (index < source.length) {
    var ch = source.charAt(index);
    if (ch === ' ' || ch === '\t' || ch === '\n' || ch === '\r' || ch === '\f') {
      index++;
      continue;
    }
    if (ch === '(' || ch === ')' || ch === '+' || ch === '-' || ch === '*' || ch === '/') {
      tokens.push(ch);
      index++;
      continue;
    }
    var match = /^([+-]?(?:\d+(?:\.\d+)?|\.\d+)(?:e[+-]?\d+)?)([a-z%]*)/i.exec(source.slice(index));
    if (match === null) return null;
    tokens.push({ literal: true, number: Number(match[1]!), unit: match[2]!.toLowerCase() });
    index += match[0].length;
  }
  if (tokens.length === 0) return null;
  var pos = 0;
  function scaleValue(value: CalcValue, factor: number): CalcValue {
    if (!value.length) return { length: false, num: value.num! * factor };
    return { length: true, px: value.px! * factor, pct: value.pct! * factor };
  }
  function primary(): CalcValue | null {
    var token = tokens[pos];
    if (token === undefined) return null;
    if (token === '(') {
      pos++;
      var inner = add();
      if (inner === null || tokens[pos] !== ')') return null;
      pos++;
      return inner;
    }
    if (token === '-' || token === '+') {
      pos++;
      var operand = primary();
      if (operand === null) return null;
      return token === '-' ? scaleValue(operand, -1) : operand;
    }
    if (typeof token === 'object' && token.literal === true) {
      pos++;
      if (token.unit === '') return { length: false, num: token.number };
      if (!numeric) {
        return { length: true, px: 0, pct: token.unit === '%' ? token.number : 0 };
      }
      if (token.unit === '%') return { length: true, px: 0, pct: token.number };
      var factor = lengthFactor(token.unit, ctx || { fontSize: 16 });
      if (factor === null) return null;
      return { length: true, px: token.number * factor, pct: 0 };
    }
    return null;
  }
  function multiply(): CalcValue | null {
    var value = primary();
    if (value === null) return null;
    while (tokens[pos] === '*' || tokens[pos] === '/') {
      var operator = tokens[pos++];
      var right = primary();
      if (right === null) return null;
      if (operator === '*') {
        if (!right.length) {
          value = scaleValue(value, right.num!);
          continue;
        }
        if (!value.length) {
          value = scaleValue(right, value.num!);
          continue;
        }
        return null;
      }
      if (right.length || right.num === 0) return null;
      value = scaleValue(value, 1 / right.num!);
    }
    return value;
  }
  function add(): CalcValue | null {
    var value = multiply();
    if (value === null) return null;
    while (tokens[pos] === '+' || tokens[pos] === '-') {
      var operator = tokens[pos++];
      var right = multiply();
      if (right === null || right.length !== value.length) return null;
      var sign = operator === '-' ? -1 : 1;
      if (!value.length) {
        value = { length: false, num: value.num! + sign * right.num! };
      } else {
        value = {
          length: true,
          px: value.px! + sign * right.px!,
          pct: value.pct! + sign * right.pct!,
        };
      }
    }
    return value;
  }
  var result = add();
  if (result === null || pos !== tokens.length) return null;
  return result;
}

export function formatComputedLength(
  value: CalcValue,
  def: SvgDef,
  ctx: StyleCtx | null | undefined,
): string {
  if (!value.length) return 'calc(' + fmtNum(value.num!) + ')';
  var px = value.px!;
  var pct = value.pct!;
  if (def.resolvePercent && ctx && ctx.resolvePercent && ctx.viewport) {
    var basis = def.axis === 'height' ? ctx.viewport.height : ctx.viewport.width;
    px += (pct * basis) / 100;
    pct = 0;
  }
  if (pct !== 0 && px !== 0) {
    return 'calc(' + fmtNum(pct) + '% ' + (px < 0 ? '-' : '+') + ' ' + fmtNum(Math.abs(px)) + 'px)';
  }
  if (pct !== 0) return fmtNum(pct) + '%';
  if (def.nonneg && px < 0) px = 0;
  return fmtNum(px) + 'px';
}

export function normalizeLength(
  def: SvgDef,
  raw: unknown,
  mode: string,
  ctx?: StyleCtx | null,
): string | null {
  var text = String(raw).trim();
  if (text === '') return null;
  var lower = text.toLowerCase();
  if (def.allowAuto && lower === 'auto') return 'auto';
  if (def.allowNone && lower === 'none') return 'none';
  if (CMS_KEYWORDS[lower] === true) return lower;
  if (
    /^(?:min|max|clamp|progress)\(/i.test(lower) ||
    (lower.slice(0, 5) === 'calc(' && /(?:min|max|clamp|progress)\(/i.test(lower))
  ) {
    var mathKind = mathValueKind(text);
    if (mathKind === null) return null;
    if (mathKind === 'length') {
    } else if (mathKind === 'percentage' || mathKind === 'mixed') {
      if (def.allowPercent === false) return null;
    } else {
      return null;
    }
    if (mode === 'computed') return computedMathValue(text, ctx || { fontSize: 16 });
    return canonicalMathValue(text);
  }
  if (lower.slice(0, 5) === 'calc(') {
    if (text.charAt(text.length - 1) !== ')') return null;
    if (mode !== 'computed' && def.allowPercent === false) {
      var calcText = text.slice(5, -1).trim();
      var sums: Record<string, number> = Object.create(null);
      var order: string[] = [];
      var pos = 0;
      var firstTerm = true;
      while (pos < calcText.length) {
        var beforeSpace = /\s*/.exec(calcText.slice(pos));
        pos += beforeSpace![0].length;
        if (pos >= calcText.length) break;
        var sign = 1;
        var ch = calcText.charAt(pos);
        if (ch === '+' || ch === '-') {
          if (firstTerm) {
            sign = ch === '-' ? -1 : 1;
            pos++;
          } else {
            if (pos === 0 || !/\s/.test(calcText.charAt(pos - 1))) return null;
            sign = ch === '-' ? -1 : 1;
            pos++;
          }
        } else if (!firstTerm) {
          return null;
        }
        var termRegex = /^\s*((?:\d+(?:\.\d+)?|\.\d+)(?:e[+-]?\d+)?)([a-z%]*)/i;
        var termMatch = termRegex.exec(calcText.slice(pos));
        if (termMatch === null) return null;
        pos += termMatch[0].length;
        var termUnit = termMatch[2]!.toLowerCase();
        if (
          termUnit === '' ||
          termUnit === '%' ||
          lengthFactor(termUnit, { fontSize: 16 }) === null
        )
          return null;
        var termValue = Number(termMatch[1]!) * sign;
        if (sums[termUnit] === undefined) {
          sums[termUnit] = 0;
          order.push(termUnit);
        }
        sums[termUnit] = sums[termUnit]! + termValue;
        firstTerm = false;
      }
      if (order.length === 0) return null;
      var priority: Record<string, number> = {
        em: 0,
        rem: 1,
        ex: 2,
        ch: 3,
        cap: 4,
        ic: 5,
        lh: 6,
        rlh: 7,
        vw: 8,
        vh: 9,
        vmin: 10,
        vmax: 11,
        cm: 12,
        mm: 13,
        q: 14,
        in: 15,
        pt: 16,
        pc: 17,
        px: 18,
      };
      order.sort(function (a, b) {
        var pa = priority[a] === undefined ? 50 : priority[a];
        var pb = priority[b] === undefined ? 50 : priority[b];
        return pa - pb;
      });
      var calcParts: string[] = [];
      for (var oi = 0; oi < order.length; oi++) {
        var unitName = order[oi]!;
        var amount = sums[unitName]!;
        calcParts.push(fmtNum(amount) + unitName);
      }
      return 'calc(' + calcParts.join(' + ') + ')';
    }
    var numeric = mode === 'computed';
    var value = calcExpression(text.slice(5, -1), numeric, ctx || { fontSize: 16 });
    if (value === null) return null;
    if (!numeric) {
      if (!value.length) return 'calc(' + fmtNum(value.num!) + ')';
      return text;
    }
    return formatComputedLength(value, def, ctx);
  }
  var match = numericToken(text);
  if (match === null) return null;
  var number = Number(match[1]!);
  var unit = match[2]!.toLowerCase();
  if (unit === '') {
    if (mode === 'attribute' && def.geom) {
      if (def.nonneg && number < 0) return null;
      return fmtNum(number) + 'px';
    }
    if (def.geom) {
      if (number !== 0) return null;
      unit = 'px';
    } else if (number === 0 && def.allowUnitlessZero === true) {
      unit = 'px';
    } else if (def.unitless === 'number' || def.unitless === 'zero') {
      if (def.nonneg && number < 0) return null;
      if (def.unitless === 'zero' && number !== 0) return null;
      if (mode === 'computed') return fmtNum(number) + 'px';
      return fmtNum(number);
    } else {
      return null;
    }
  }
  if (unit !== '%' && lengthFactor(unit, { fontSize: 16 }) === null) return null;
  if (def.allowPercent === false && unit === '%') return null;
  if (def.nonneg && number < 0) return null;
  if (mode !== 'computed') return fmtNum(number) + unit;
  if (unit === '%') {
    if (def.resolvePercent && ctx && ctx.resolvePercent && ctx.viewport) {
      var basis = def.axis === 'height' ? ctx.viewport.height : ctx.viewport.width;
      return fmtNum((number * basis) / 100) + 'px';
    }
    return fmtNum(number) + '%';
  }
  var px = number * lengthFactor(unit, ctx || { fontSize: 16 })!;
  if (def.nonneg && px < 0) px = 0;
  return fmtNum(px) + 'px';
}
