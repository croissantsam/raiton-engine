// The computed value of `zoom`.
//
// `zoom` takes `normal`, a non-negative number or percentage, or a math
// expression with `calc()` and `sign()`. The computed value is a number:
// `normal` and zero compute to 1 and percentages divide by 100. Unit values
// inside `sign()` resolve to canonical units (CSS pixels for lengths, radians
// for angles) so the sign compares them.

import { fmtNum } from './normalize-length';
import type { StyleCtx } from './state';
import { containerMetricsForUnits } from './trees';

type Quantity = {
  kind: 'number' | 'percentage' | 'length' | 'angle' | 'time' | 'resolution' | 'flex' | 'none';
  value: number;
};

type PercentMode = 'keep' | 'number' | 'length';

var TIME_UNITS: Record<string, number> = { s: 1, ms: 0.001 };
var RESOLUTION_UNITS: Record<string, number> = { dpi: 1, dpcm: 2.54, dppx: 96 };

var LENGTH_UNITS: Record<string, number> = {
  px: 1,
  cm: 96 / 2.54,
  mm: 96 / 25.4,
  q: 96 / 101.6,
  in: 96,
  pt: 96 / 72,
  pc: 16,
};

var ANGLE_UNITS: Record<string, number> = {
  deg: Math.PI / 180,
  rad: 1,
  grad: Math.PI / 200,
  turn: Math.PI * 2,
};

type ContainerMetrics = {
  width: number;
  height: number;
  inline: number;
  block: number;
};

function containerMetricsOf(element: Element | null | undefined): ContainerMetrics {
  return containerMetricsForUnits(element);
}

function containerWidthOf(element: Element | null | undefined): number {
  return containerMetricsOf(element).width;
}

function unitQuantity(
  unit: string,
  number: number,
  ctx: StyleCtx,
  container: number,
  percentMode: PercentMode,
  percentBasis: number,
  metrics?: ContainerMetrics | null,
): Quantity | null {
  if (unit === '') return { kind: 'number', value: number };
  if (unit === '%') {
    if (percentMode === 'number') return { kind: 'number', value: number / 100 };
    if (percentMode === 'length') {
      return { kind: 'length', value: (number * percentBasis) / 100 };
    }
    return { kind: 'percentage', value: number };
  }
  if (LENGTH_UNITS[unit] !== undefined) {
    return { kind: 'length', value: number * LENGTH_UNITS[unit]! };
  }
  if (ANGLE_UNITS[unit] !== undefined) {
    return { kind: 'angle', value: number * ANGLE_UNITS[unit]! };
  }
  if (TIME_UNITS[unit] !== undefined) {
    return { kind: 'time', value: number * TIME_UNITS[unit]! };
  }
  if (RESOLUTION_UNITS[unit] !== undefined) {
    return { kind: 'resolution', value: number * RESOLUTION_UNITS[unit]! };
  }
  if (unit === 'fr') return { kind: 'flex', value: number };
  var font = ctx.fontSize ?? 16;
  var rootFont = ctx.rootFontSize ?? 16;
  var line = ctx.lineHeight ?? font * 1.2;
  var rootLine = ctx.rootLineHeight ?? rootFont * 1.2;
  var width = ctx.viewport ? ctx.viewport.width : globalThis.innerWidth || 1024;
  var height = ctx.viewport ? ctx.viewport.height : globalThis.innerHeight || 768;
  if (unit === 'em') return { kind: 'length', value: number * font };
  if (unit === 'rem') return { kind: 'length', value: number * rootFont };
  if (unit === 'lh') return { kind: 'length', value: number * line };
  if (unit === 'rlh') return { kind: 'length', value: number * rootLine };
  if (unit === 'vw') return { kind: 'length', value: (number * width) / 100 };
  if (unit === 'vh') return { kind: 'length', value: (number * height) / 100 };
  if (unit === 'vmin') return { kind: 'length', value: (number * Math.min(width, height)) / 100 };
  if (unit === 'vmax') return { kind: 'length', value: (number * Math.max(width, height)) / 100 };
  var vertical = false;
  var writingMode = String(ctx.writingMode || 'horizontal-tb').toLowerCase();
  if (
    writingMode === 'vertical-rl' ||
    writingMode === 'vertical-lr' ||
    writingMode === 'sideways-rl' ||
    writingMode === 'sideways-lr'
  ) {
    vertical = true;
  }
  if (unit === 'vi') {
    return { kind: 'length', value: (number * (vertical ? height : width)) / 100 };
  }
  if (unit === 'vb') {
    return { kind: 'length', value: (number * (vertical ? width : height)) / 100 };
  }
  if (unit === 'svi' || unit === 'lvi' || unit === 'dvi') {
    return { kind: 'length', value: (number * (vertical ? height : width)) / 100 };
  }
  if (unit === 'svb' || unit === 'lvb' || unit === 'dvb') {
    return { kind: 'length', value: (number * (vertical ? width : height)) / 100 };
  }
  if (unit === 'cqw') {
    return { kind: 'length', value: (number * (metrics ? metrics.width : width)) / 100 };
  }
  if (unit === 'cqh') {
    return { kind: 'length', value: (number * (metrics ? metrics.height : height)) / 100 };
  }
  if (unit === 'cqi') {
    return { kind: 'length', value: (number * (metrics ? metrics.inline : width)) / 100 };
  }
  if (unit === 'cqb') {
    return { kind: 'length', value: (number * (metrics ? metrics.block : height)) / 100 };
  }
  if (unit === 'cqmin') {
    var minBase = metrics ? Math.min(metrics.inline, metrics.block) : Math.min(width, height);
    return { kind: 'length', value: (number * minBase) / 100 };
  }
  if (unit === 'cqmax') {
    var maxBase = metrics ? Math.max(metrics.inline, metrics.block) : Math.max(width, height);
    return { kind: 'length', value: (number * maxBase) / 100 };
  }
  if (unit === 'ex') return { kind: 'length', value: number * font * 0.52 };
  if (unit === 'ch') return { kind: 'length', value: number * font * 0.5 };
  if (unit === 'cap') return { kind: 'length', value: number * font * 0.7 };
  if (unit === 'ic') return { kind: 'length', value: number * font };
  if (unit === 'rex') return { kind: 'length', value: number * rootFont * 0.52 };
  if (unit === 'rch') return { kind: 'length', value: number * rootFont * 0.5 };
  if (unit === 'rcap') return { kind: 'length', value: number * rootFont * 0.7 };
  if (unit === 'ric') return { kind: 'length', value: number * rootFont };
  return null;
}

type Token =
  | { type: 'number'; number: number; unit: string }
  | { type: 'word'; word: string }
  | { type: 'op'; op: string };

function tokenize(source: string): Token[] | null {
  var tokens: Token[] = [];
  var index = 0;
  while (index < source.length) {
    var ch = source.charAt(index);
    if (/\s/.test(ch)) {
      index++;
      continue;
    }
    if (
      ch === '(' ||
      ch === ')' ||
      ch === '+' ||
      ch === '-' ||
      ch === '*' ||
      ch === '/' ||
      ch === ','
    ) {
      tokens.push({ type: 'op', op: ch });
      index++;
      continue;
    }
    var numberMatch = /^(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?/i.exec(source.slice(index));
    if (numberMatch !== null) {
      index += numberMatch[0].length;
      var unitMatch = /^[a-z%]*/i.exec(source.slice(index));
      var unit = unitMatch === null ? '' : unitMatch[0].toLowerCase();
      index += unit.length;
      tokens.push({ type: 'number', number: Number(numberMatch[0]), unit: unit });
      continue;
    }
    var wordMatch = /^[a-z][a-z0-9-]*/i.exec(source.slice(index));
    if (wordMatch !== null) {
      tokens.push({ type: 'word', word: wordMatch[0].toLowerCase() });
      index += wordMatch[0].length;
      continue;
    }
    return null;
  }
  return tokens;
}

function siblingIndexFor(element: Element | null | undefined): number {
  if (element === null || element === undefined) return 1;
  var parent = element.parentNode;
  if (parent === null || parent === undefined) return 1;
  var count = 0;
  var children = parent.childNodes;
  for (var index = 0; index < children.length; index++) {
    var child = children[index]!;
    if (child.nodeType !== 1) continue;
    count++;
    if (child === element) return count;
  }
  return 1;
}

function evaluate(
  source: string,
  ctx: StyleCtx,
  container: () => number,
  siblingIndex: number = 1,
  percentMode: PercentMode = 'keep',
  percentBasis: number = 0,
  metrics?: () => ContainerMetrics | null,
): Quantity | null {
  var tokens = tokenize(source);
  if (tokens === null || tokens.length === 0) return null;
  var position = 0;
  function peek(): Token | undefined {
    return tokens![position];
  }
  function isOp(token: Token | undefined, op: string): boolean {
    return token !== undefined && token.type === 'op' && token.op === op;
  }
  function primary(): Quantity | null {
    var token = peek();
    if (token === undefined) return null;
    if (token.type === 'number') {
      position++;
      return unitQuantity(
        token.unit,
        token.number,
        ctx,
        container(),
        percentMode,
        percentBasis,
        metrics ? metrics() : null,
      );
    }
    if (token.type === 'op' && (token.op === '(' || token.op === '-' || token.op === '+')) {
      if (token.op !== '(') {
        if (token.op === '+') return null;
        position++;
        var operand = primary();
        if (operand === null) return null;
        return token.op === '-' ? { kind: operand.kind, value: -operand.value } : operand;
      }
      position++;
      var inner = sum();
      if (inner === null || !isOp(peek(), ')')) return null;
      position++;
      return inner;
    }
    if (token.type === 'word') {
      position++;
      if (token.word === 'infinity') return { kind: 'number', value: Infinity };
      if (token.word === 'nan') return { kind: 'number', value: NaN };
      if (token.word === 'pi') return { kind: 'number', value: Math.PI };
      if (token.word === 'e') return { kind: 'number', value: Math.E };
      if (token.word === 'none') return { kind: 'none', value: 0 };
      if (!isOp(peek(), '(')) return null;
      position++;
      var word = token.word;
      var progressNoClamp = false;
      if (word === 'progress') {
        var progressKeyword = peek();
        if (
          progressKeyword !== undefined &&
          progressKeyword.type === 'word' &&
          progressKeyword.word === 'no-clamp'
        ) {
          position++;
          progressNoClamp = true;
        }
      }
      var roundStrategy = 'nearest';
      var hasRoundStrategy = false;
      if (word === 'round' && peek() !== undefined && peek()!.type === 'word') {
        var strategyWord = (peek() as { type: 'word'; word: string }).word;
        if (
          strategyWord === 'nearest' ||
          strategyWord === 'up' ||
          strategyWord === 'down' ||
          strategyWord === 'to-zero'
        ) {
          roundStrategy = strategyWord;
          position++;
          hasRoundStrategy = true;
        }
      }
      if (hasRoundStrategy && isOp(peek(), ',')) position++;
      var args: Quantity[] = [];
      if (!isOp(peek(), ')')) {
        for (;;) {
          var argument = sum();
          if (argument === null) return null;
          args.push(argument);
          if (isOp(peek(), ',')) {
            position++;
            continue;
          }
          break;
        }
      }
      if (!isOp(peek(), ')')) return null;
      position++;
      if (word === 'sibling-index') return { kind: 'number', value: siblingIndex };
      if (word === 'calc') return args.length === 1 ? args[0]! : null;
      if (word === 'abs' && args.length === 1) {
        return { kind: args[0]!.kind, value: Math.abs(args[0]!.value) };
      }
      if (word === 'sign' && args.length === 1) {
        var signed = args[0]!.value;
        if (isNaN(signed)) return { kind: 'number', value: NaN };
        if (Object.is(signed, -0)) return { kind: 'number', value: -0 };
        return { kind: 'number', value: signed < 0 ? -1 : signed > 0 ? 1 : 0 };
      }
      if (word === 'pow' && args.length === 2) {
        if (args[0]!.kind !== 'number' || args[1]!.kind !== 'number') return null;
        if (isNaN(args[0]!.value) || isNaN(args[1]!.value)) return { kind: 'number', value: NaN };
        return { kind: 'number', value: Math.pow(args[0]!.value, args[1]!.value) };
      }
      if (word === 'exp' && args.length === 1) {
        if (args[0]!.kind !== 'number') return null;
        return { kind: 'number', value: Math.exp(args[0]!.value) };
      }
      if (word === 'log' && (args.length === 1 || args.length === 2)) {
        if (args[0]!.kind !== 'number') return null;
        if (args.length === 2 && args[1]!.kind !== 'number') return null;
        var logValues = args[0]!.value;
        var logBase = args.length === 2 ? args[1]!.value : Math.E;
        if (isNaN(logValues) || isNaN(logBase) || logValues < 0 || logBase <= 0 || logBase === 1) {
          return { kind: 'number', value: NaN };
        }
        if (logValues === 0) return { kind: 'number', value: -Infinity };
        if (logValues === 1) return { kind: 'number', value: 0 };
        return { kind: 'number', value: Math.log(logValues) / Math.log(logBase) };
      }
      if (word === 'sqrt' && args.length === 1) {
        if (args[0]!.kind !== 'number') return null;
        var sqrtArg = args[0]!.value;
        if (isNaN(sqrtArg) || sqrtArg < 0) return { kind: 'number', value: NaN };
        if (sqrtArg === 0) return { kind: 'number', value: sqrtArg };
        return { kind: 'number', value: Math.sqrt(sqrtArg) };
      }
      if (word === 'hypot' && args.length > 0) {
        var hypotKind = args[0]!.kind;
        var hypotAnyNaN = false;
        var hypotAnyInf = false;
        var hypotSum = 0;
        for (var hypotIndex = 0; hypotIndex < args.length; hypotIndex++) {
          if (args[hypotIndex]!.kind !== hypotKind) return null;
          var hypotValue = args[hypotIndex]!.value;
          if (isNaN(hypotValue)) hypotAnyNaN = true;
          else if (!isFinite(hypotValue)) hypotAnyInf = true;
          else hypotSum += hypotValue * hypotValue;
        }
        if (hypotAnyNaN) return { kind: hypotKind, value: NaN };
        if (hypotAnyInf) return { kind: hypotKind, value: Infinity };
        return { kind: hypotKind, value: Math.sqrt(hypotSum) };
      }
      if ((word === 'sin' || word === 'cos' || word === 'tan') && args.length === 1) {
        var trigArg = args[0]!;
        if (trigArg.kind !== 'number' && trigArg.kind !== 'angle') return null;
        var trigValue =
          word === 'sin'
            ? Math.sin(trigArg.value)
            : word === 'cos'
              ? Math.cos(trigArg.value)
              : Math.tan(trigArg.value);
        return { kind: 'number', value: trigValue };
      }
      if ((word === 'asin' || word === 'acos' || word === 'atan') && args.length === 1) {
        if (args[0]!.kind !== 'number') return null;
        var inverseValue = args[0]!.value;
        var inverseAngle =
          word === 'asin'
            ? Math.asin(inverseValue)
            : word === 'acos'
              ? Math.acos(inverseValue)
              : Math.atan(inverseValue);
        return { kind: 'angle', value: inverseAngle };
      }
      if (word === 'atan2' && args.length === 2) {
        if (args[0]!.kind !== args[1]!.kind) return null;
        return { kind: 'angle', value: Math.atan2(args[0]!.value, args[1]!.value) };
      }
      if ((word === 'min' || word === 'max') && args.length > 0) {
        var kind = args[0]!.kind;
        if (kind === 'none') return null;
        var best = args[0]!.value;
        for (var argIndex = 0; argIndex < args.length; argIndex++) {
          if (args[argIndex]!.kind !== kind) return null;
          if (word === 'min') best = Math.min(best, args[argIndex]!.value);
          else best = Math.max(best, args[argIndex]!.value);
        }
        return { kind: kind, value: best };
      }
      if (word === 'clamp' && args.length === 3) {
        var minNone = args[0]!.kind === 'none';
        var maxNone = args[2]!.kind === 'none';
        if (args[1]!.kind === 'none') return null;
        if (minNone && maxNone) return args[1]!;
        if (minNone) {
          if (args[1]!.kind !== args[2]!.kind) return null;
          return { kind: args[1]!.kind, value: Math.min(args[1]!.value, args[2]!.value) };
        }
        if (maxNone) {
          if (args[0]!.kind !== args[1]!.kind) return null;
          return { kind: args[0]!.kind, value: Math.max(args[0]!.value, args[1]!.value) };
        }
        if (args[0]!.kind !== args[1]!.kind || args[0]!.kind !== args[2]!.kind) return null;
        var clamped = Math.max(args[0]!.value, Math.min(args[1]!.value, args[2]!.value));
        return { kind: args[0]!.kind, value: clamped };
      }
      if (word === 'progress' && args.length === 3) {
        if (
          args[0]!.kind === 'none' ||
          args[0]!.kind !== args[1]!.kind ||
          args[0]!.kind !== args[2]!.kind
        ) {
          return null;
        }
        var progressSpan = args[2]!.value - args[1]!.value;
        var progressOffset = args[0]!.value - args[1]!.value;
        var progressResult: number;
        if (progressSpan === 0) {
          if (!progressNoClamp) progressResult = 0;
          else if (progressOffset > 0) progressResult = Infinity;
          else if (progressOffset < 0) progressResult = -Infinity;
          else progressResult = 0;
        } else {
          progressResult = progressOffset / progressSpan;
          if (!progressNoClamp) progressResult = Math.min(1, Math.max(0, progressResult));
        }
        return { kind: 'number', value: progressResult };
      }
      if (word === 'round' && (args.length === 1 || args.length === 2)) {
        if (args.length === 2 && args[0]!.kind !== args[1]!.kind) return null;
        var roundKind = args[0]!.kind;
        var roundValue = args[0]!.value;
        var roundStep = args.length === 2 ? args[1]!.value : 1;
        if (roundStep === 0 || isNaN(roundValue) || isNaN(roundStep)) {
          return { kind: roundKind, value: NaN };
        }
        if (!isFinite(roundStep)) {
          if (!isFinite(roundValue)) return { kind: roundKind, value: NaN };
          if (roundStrategy === 'up') {
            if (roundValue > 0) return { kind: roundKind, value: Infinity };
            if (roundValue === 0) return { kind: roundKind, value: roundValue };
            return { kind: roundKind, value: -0 };
          }
          if (roundStrategy === 'down') {
            if (roundValue < 0) return { kind: roundKind, value: -Infinity };
            if (roundValue === 0) return { kind: roundKind, value: roundValue };
            return { kind: roundKind, value: 0 };
          }
          return {
            kind: roundKind,
            value: roundValue < 0 || Object.is(roundValue, -0) ? -0 : 0,
          };
        }
        if (!isFinite(roundValue)) return { kind: roundKind, value: roundValue };
        var quotient = roundValue / roundStep;
        var roundedQuotient =
          roundStrategy === 'up'
            ? Math.ceil(quotient)
            : roundStrategy === 'down'
              ? Math.floor(quotient)
              : roundStrategy === 'to-zero'
                ? Math.trunc(quotient)
                : Math.round(quotient);
        return { kind: roundKind, value: roundedQuotient * roundStep };
      }
      if ((word === 'mod' || word === 'rem') && args.length === 2) {
        if (args[0]!.kind !== args[1]!.kind) return null;
        var dividend = args[0]!.value;
        var divisor = args[1]!.value;
        if (divisor === 0 || isNaN(dividend) || isNaN(divisor)) {
          return { kind: args[0]!.kind, value: NaN };
        }
        var modValue =
          word === 'mod'
            ? dividend - divisor * Math.floor(dividend / divisor)
            : dividend - divisor * Math.trunc(dividend / divisor);
        return { kind: args[0]!.kind, value: modValue };
      }
      return null;
    }
    return null;
  }
  function product(): Quantity | null {
    var value = primary();
    if (value === null) return null;
    while (isOp(peek(), '*') || isOp(peek(), '/')) {
      var op = (peek() as { type: 'op'; op: string }).op;
      position++;
      var right = primary();
      if (right === null) return null;
      if (op === '/') {
        if (right.kind === 'number') {
          value = { kind: value.kind, value: value.value / right.value };
        } else if (value.kind === right.kind) {
          value = { kind: 'number', value: value.value / right.value };
        } else {
          return null;
        }
      } else if (value.kind === 'number') {
        value = { kind: right.kind, value: value.value * right.value };
      } else if (right.kind === 'number') {
        value = { kind: value.kind, value: value.value * right.value };
      } else {
        return null;
      }
    }
    return value;
  }
  function sum(): Quantity | null {
    var value = product();
    if (value === null) return null;
    while (isOp(peek(), '+') || isOp(peek(), '-')) {
      var op = (peek() as { type: 'op'; op: string }).op;
      position++;
      var right = product();
      if (right === null || right.kind !== value.kind) return null;
      value = {
        kind: value.kind,
        value: op === '+' ? value.value + right.value : value.value - right.value,
      };
    }
    return value;
  }
  var result = sum();
  if (result === null || position !== tokens.length) return null;
  return result;
}

function closeParensText(text: string): string {
  var depth = 0;
  for (var index = 0; index < text.length; index++) {
    var ch = text.charAt(index);
    if (ch === '(') depth++;
    else if (ch === ')') depth--;
  }
  while (depth > 0) {
    text += ')';
    depth--;
  }
  return text;
}

function evaluateWithMode(
  raw: string,
  ctx: StyleCtx,
  element: Element | null | undefined,
  percentMode: PercentMode,
): Quantity | null {
  var metrics = containerMetricsOf(element);
  var container = metrics.width;
  return evaluate(
    closeParensText(String(raw).trim()),
    ctx,
    function () {
      return container;
    },
    siblingIndexFor(element),
    percentMode,
    container,
    function () {
      return metrics;
    },
  );
}

export function evaluateLengthText(
  raw: string,
  ctx: StyleCtx,
  element?: Element | null,
): number | null {
  var result = evaluateWithMode(raw, ctx, element, 'length');
  if (result === null) return null;
  if (result.kind === 'length') return result.value;
  if (result.kind === 'number' && result.value === 0) return 0;
  return null;
}

var CONSTANT_UNITS: Record<string, boolean> = { deg: true, rad: true, grad: true, turn: true };

// Simplifies a numeric math function for specified serialization, folding
// constant arguments to one number in a `calc()` wrapper. Context-dependent
// tokens such as `sibling-index()` and length units stay unresolved.
export function simplifyMathNumberText(raw: string): string | null {
  var text = closeParensText(String(raw).trim());
  var tokens = tokenize(text);
  if (tokens === null || tokens.length === 0) return null;
  var result = evaluate(text, { fontSize: 16 }, function () {
    return 0;
  });
  if (result === null || result.kind !== 'number') return null;
  var constant = true;
  for (var tokenIndex = 0; tokenIndex < tokens.length; tokenIndex++) {
    var token = tokens[tokenIndex]!;
    if (token.type === 'word' && token.word === 'sibling-index') constant = false;
    if (
      token.type === 'number' &&
      token.unit !== '' &&
      token.unit !== '%' &&
      CONSTANT_UNITS[token.unit] !== true
    ) {
      constant = false;
    }
  }
  if (!constant) return text;
  return 'calc(' + formatMathNumber(result.value) + ')';
}

// Reports whether a math expression is a valid length value, without
// requiring a finite result.
export function isValidLengthMath(raw: string, ctx: StyleCtx): boolean {
  var result = evaluateWithMode(raw, ctx, null, 'keep');
  return result !== null && result.kind === 'length';
}

export function evaluateAngleDegrees(
  raw: string,
  ctx: StyleCtx,
  element?: Element | null,
): number | null {
  var result = evaluateWithMode(raw, ctx, element, 'keep');
  if (result === null || result.kind !== 'angle') return null;
  return (result.value * 180) / Math.PI;
}

export function evaluateTimeSeconds(
  raw: string,
  ctx: StyleCtx,
  element?: Element | null,
): number | null {
  var result = evaluateWithMode(raw, ctx, element, 'keep');
  if (result === null || result.kind !== 'time') return null;
  return result.value;
}

export function evaluateResolutionDpi(
  raw: string,
  ctx: StyleCtx,
  element?: Element | null,
): number | null {
  var result = evaluateWithMode(raw, ctx, element, 'keep');
  if (result === null || result.kind !== 'resolution') return null;
  return result.value;
}

export function evaluateFlexNumber(
  raw: string,
  ctx: StyleCtx,
  element?: Element | null,
): number | null {
  var result = evaluateWithMode(raw, ctx, element, 'keep');
  if (result === null || result.kind !== 'flex') return null;
  return result.value;
}

export function formatMathNumber(value: number): string {
  if (isNaN(value)) return 'NaN';
  if (value === Infinity) return 'infinity';
  if (value === -Infinity) return '-infinity';
  return fmtNum(value);
}

// Evaluates one math function argument to a CSS number, including `abs()`
// and `sign()` with infinity and NaN.
export function evaluateMathNumberText(
  raw: string,
  ctx: StyleCtx,
  element?: Element | null,
  allowPercent: boolean = false,
): number | null {
  var metrics = containerMetricsOf(element);
  var container = metrics.width;
  var result = evaluate(
    closeParensText(String(raw).trim()),
    ctx,
    function () {
      return container;
    },
    siblingIndexFor(element),
    'keep',
    container,
    function () {
      return metrics;
    },
  );
  if (result === null) return null;
  if (result.kind === 'number') return result.value;
  if (result.kind === 'percentage' && allowPercent) return result.value / 100;
  return null;
}

// Evaluates one `calc()` value to a CSS number, with `sign()` resolved and
// container query units measured against the nearest sized ancestor.
export function evaluateCalcNumber(
  raw: string,
  ctx: StyleCtx,
  element?: Element | null,
): number | null {
  var text = String(raw).trim().toLowerCase();
  if (text.slice(0, 5) !== 'calc(' || text.charAt(text.length - 1) !== ')') return null;
  var container: number | null = null;
  var metrics = containerMetricsOf(element);
  var result = evaluate(
    text.slice(5, -1),
    ctx,
    function () {
      if (container === null) container = containerWidthOf(element);
      return container;
    },
    siblingIndexFor(element),
    'keep',
    0,
    function () {
      return metrics;
    },
  );
  if (result === null || result.kind !== 'number' || !isFinite(result.value)) return null;
  return result.value;
}

// Evaluates one `calc()` value to a CSS length in pixels, with `sign()`
// resolved against the element context.
export function evaluateCalcLength(
  raw: string,
  ctx: StyleCtx,
  element?: Element | null,
): number | null {
  var text = String(raw).trim().toLowerCase();
  if (text.slice(0, 5) !== 'calc(' || text.charAt(text.length - 1) !== ')') return null;
  var container: number | null = null;
  var metrics = containerMetricsOf(element);
  var result = evaluate(
    text.slice(5, -1),
    ctx,
    function () {
      if (container === null) container = containerWidthOf(element);
      return container;
    },
    siblingIndexFor(element),
    'keep',
    0,
    function () {
      return metrics;
    },
  );
  if (result === null || result.kind !== 'length' || !isFinite(result.value)) return null;
  return result.value;
}

export function computedZoomValue(
  raw: unknown,
  ctx: StyleCtx,
  element?: Element | null,
): string | null {
  var text = String(raw).trim().toLowerCase();
  if (text === 'normal' || text === 'inherit' || text === 'initial' || text === 'unset') {
    return '1';
  }
  var value: number | null = null;
  if (text.slice(0, 5) === 'calc(' && text.charAt(text.length - 1) === ')') {
    var container: number | null = null;
    var zoomMetrics = containerMetricsOf(element);
    var result = evaluate(
      text.slice(5, -1),
      ctx,
      function () {
        if (container === null) container = containerWidthOf(element);
        return container;
      },
      siblingIndexFor(element),
      'keep',
      0,
      function () {
        return zoomMetrics;
      },
    );
    if (result === null) return null;
    if (result.kind === 'number') value = result.value;
    else if (result.kind === 'percentage') value = result.value / 100;
    else if (result.kind === 'length' && result.value === 0) value = 0;
    else return null;
  } else {
    var match = /^([+]?(?:\d+(?:\.\d*)?|\.\d+))(%?)$/.exec(text);
    if (match === null) return null;
    value = Number(match[1]);
    if (match[2] === '%') value = value / 100;
  }
  if (value === null || !isFinite(value) || value < 0) return null;
  if (value === 0) value = 1;
  return fmtNum(value);
}
