// Validation and canonical serialization of <easing-function> values.

import { canonicalMathValue, mathValueKind } from './math-canonical';
import { fmtNum } from './normalize-length';

var EASING_KEYWORDS = ['ease', 'linear', 'ease-in', 'ease-out', 'ease-in-out'];
var STEP_POSITIONS = ['start', 'end', 'jump-start', 'jump-end', 'jump-both', 'jump-none'];

function balancedParens(text: string): boolean {
  var depth = 0;
  for (var i = 0; i < text.length; i++) {
    var ch = text.charAt(i);
    if (ch === '(') depth++;
    else if (ch === ')') {
      depth--;
      if (depth < 0) return false;
    }
  }
  return depth === 0;
}

function isMathFunction(text: string): boolean {
  return /^[a-z-]+\(/i.test(text) && text.charAt(text.length - 1) === ')' && balancedParens(text);
}

function splitTopLevel(text: string, separator: string): string[] {
  var parts: string[] = [];
  var current = '';
  var depth = 0;
  var quote = '';
  for (var i = 0; i < text.length; i++) {
    var ch = text.charAt(i);
    if (quote !== '') {
      current += ch;
      if (ch === '\\' && i + 1 < text.length) {
        current += text.charAt(++i);
      } else if (ch === quote) {
        quote = '';
      }
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      current += ch;
      continue;
    }
    if (ch === '(') depth++;
    else if (ch === ')') {
      depth--;
      if (depth < 0) return [];
    }
    if (ch === separator && depth === 0) {
      parts.push(current.trim());
      current = '';
      continue;
    }
    current += ch;
  }
  if (depth !== 0 || quote !== '') return [];
  parts.push(current.trim());
  return parts;
}

function splitTopLevelWhitespace(text: string): string[] | null {
  var parts: string[] = [];
  var current = '';
  var depth = 0;
  for (var i = 0; i < text.length; i++) {
    var ch = text.charAt(i);
    if (ch === '(') depth++;
    else if (ch === ')') {
      depth--;
      if (depth < 0) return null;
    }
    if (depth === 0 && (ch === ' ' || ch === '\t' || ch === '\n' || ch === '\r' || ch === '\f')) {
      if (current !== '') {
        parts.push(current);
        current = '';
      }
      continue;
    }
    current += ch;
  }
  if (depth !== 0) return null;
  if (current !== '') parts.push(current);
  return parts;
}

var NUMBER_RE = /^[+-]?(?:\d+(?:\.\d+)?|\.\d+)(?:e[+-]?\d+)?$/i;
var PERCENT_RE = /^[+-]?(?:\d+(?:\.\d+)?|\.\d+)(?:e[+-]?\d+)?%$/i;

// Returns the canonical text of a <number> or math function, or null.
function numberValue(token: string): { text: string; math: boolean } | null {
  if (NUMBER_RE.test(token)) return { text: token, math: false };
  if (isMathFunction(token) && mathValueKind(token) === 'number') {
    var canonical = canonicalMathValue(token);
    return canonical === null ? null : { text: canonical, math: true };
  }
  return null;
}

// Returns the canonical text of a <percentage> or math function, or null.
function percentageValue(token: string): { text: string; math: boolean } | null {
  if (PERCENT_RE.test(token)) return { text: token, math: false };
  if (isMathFunction(token) && mathValueKind(token) === 'percentage') {
    var canonical = canonicalMathValue(token);
    return canonical === null ? null : { text: canonical, math: true };
  }
  return null;
}

interface BezierPart {
  text: string;
  math: boolean;
}

function parseBezierParts(inner: string): BezierPart[] | null {
  var rawParts = splitTopLevel(inner, ',');
  if (rawParts.length !== 4) return null;
  var parts: BezierPart[] = [];
  for (var i = 0; i < rawParts.length; i++) {
    var token = rawParts[i]!;
    if (token === '') return null;
    var parsed = numberValue(token);
    if (parsed === null) return null;
    if (!parsed.math) {
      var value = Number(parsed.text);
      if (!isFinite(value)) return null;
      if ((i === 0 || i === 2) && (value < 0 || value > 1)) return null;
    }
    parts.push(parsed);
  }
  return parts;
}

function serializeBezier(parts: BezierPart[]): string {
  return (
    'cubic-bezier(' +
    parts
      .map(function (part) {
        return part.text;
      })
      .join(', ') +
    ')'
  );
}

function serializeSteps(count: string, position: string): string {
  if (position === '' || position === 'end' || position === 'jump-end')
    return 'steps(' + count + ')';
  return 'steps(' + count + ', ' + position + ')';
}

function parseSteps(token: string): { count: string; countMath: boolean; position: string } | null {
  var inner = token.slice(token.indexOf('(') + 1, -1).trim();
  if (inner === '') return null;
  var args = splitTopLevel(inner, ',');
  if (args.length === 0 || args.length > 2) return null;
  var countArg = args[0]!;
  var countText: string;
  var countMath = false;
  if (/^[1-9]\d*$/.test(countArg)) {
    countText = countArg;
  } else {
    var parsedCount = numberValue(countArg);
    if (parsedCount === null || !parsedCount.math) return null;
    if (parsedCount.text.indexOf('NaN') !== -1 || parsedCount.text.indexOf('infinity') !== -1) {
      return null;
    }
    countText = parsedCount.text;
    countMath = true;
  }
  var position = '';
  if (args.length === 2) {
    position = args[1]!.toLowerCase();
    if (STEP_POSITIONS.indexOf(position) === -1) return null;
    if (position === 'jump-none' && !countMath && Number(countText) <= 1) return null;
    if (position === 'end' || position === 'jump-end') position = '';
  }
  return { count: countText, countMath: countMath, position: position };
}

interface LinearStop {
  output: string;
  outputMath: boolean;
  percentages: string[];
}

function parseLinear(token: string): LinearStop[] | null {
  var inner = token.slice(token.indexOf('(') + 1, -1).trim();
  if (inner === '') return null;
  var rawStops = splitTopLevel(inner, ',');
  if (rawStops.length < 2) return null;
  var stops: LinearStop[] = [];
  for (var s = 0; s < rawStops.length; s++) {
    var raw = rawStops[s]!;
    if (raw === '') return null;
    var tokens = splitTopLevelWhitespace(raw);
    if (tokens === null || tokens.length === 0 || tokens.length > 3) return null;
    var output: string | null = null;
    var outputMath = false;
    var percentages: string[] = [];
    var seenNumber = false;
    var seenBefore = false;
    var seenAfter = false;
    for (var t = 0; t < tokens.length; t++) {
      var tokenPart = tokens[t]!;
      var number = numberValue(tokenPart);
      if (number !== null) {
        if (seenNumber) return null;
        seenNumber = true;
        output = number.text;
        outputMath = number.math;
        continue;
      }
      var percentage = percentageValue(tokenPart);
      if (percentage === null) return null;
      if (percentages.length >= 2) return null;
      if (seenNumber) seenAfter = true;
      else seenBefore = true;
      if (seenBefore && seenAfter) return null;
      percentages.push(percentage.text);
    }
    if (output === null) return null;
    stops.push({ output: output, outputMath: outputMath, percentages: percentages });
  }
  return stops;
}

function serializeLinearSpecified(stops: LinearStop[]): string {
  var parts: string[] = [];
  for (var i = 0; i < stops.length; i++) {
    var stop = stops[i]!;
    var fields = [stop.output].concat(stop.percentages);
    parts.push(fields.join(' '));
  }
  return 'linear(' + parts.join(', ') + ')';
}

// Serializes linear() stops with their computed percentages when a constant
// math output is NaN, replacing the NaN with zero.
function normalizeLinearNaN(stops: LinearStop[]): string {
  var entries: Array<{ value: string; position: number | null }> = [];
  for (var i = 0; i < stops.length; i++) {
    var stop = stops[i]!;
    var value = stop.output === 'calc(NaN)' ? '0' : stop.output;
    if (stop.percentages.length === 2) {
      for (var p = 0; p < 2; p++) {
        entries.push({ value: value, position: parseSimplePercent(stop.percentages[p]!) });
      }
    } else if (stop.percentages.length === 1) {
      entries.push({ value: value, position: parseSimplePercent(stop.percentages[0]!) });
    } else {
      entries.push({ value: value, position: null });
    }
  }
  fillPercentages(entries);
  return (
    'linear(' +
    entries
      .map(function (entry) {
        return entry.value + ' ' + fmtNum(entry.position === null ? 0 : entry.position) + '%';
      })
      .join(', ') +
    ')'
  );
}

function parseSimplePercent(text: string): number | null {
  if (PERCENT_RE.test(text)) return Number(text.slice(0, -1));
  if (isMathFunction(text)) {
    var canonical = canonicalMathValue(text);
    if (canonical !== null && PERCENT_RE.test(canonical.replace(/^calc\((.*)\)$/, '$1'))) {
      return Number(canonical.replace(/^calc\((.*)\)$/, '$1').slice(0, -1));
    }
  }
  return null;
}

function fillPercentages(entries: Array<{ value: string; position: number | null }>): void {
  if (entries.length === 0) return;
  if (entries[0]!.position === null) entries[0]!.position = 0;
  if (entries[entries.length - 1]!.position === null) entries[entries.length - 1]!.position = 100;
  var index = 0;
  while (index < entries.length) {
    if (entries[index]!.position !== null) {
      index++;
      continue;
    }
    var start = index - 1;
    var end = index;
    while (end < entries.length && entries[end]!.position === null) end++;
    var left = entries[start]!.position === null ? 0 : entries[start]!.position!;
    var right = entries[end]!.position === null ? 100 : entries[end]!.position!;
    var count = end - start;
    var step = (right - left) / count;
    for (var k = 0; k < end - index; k++) {
      entries[index + k]!.position = left + step * (k + 1);
    }
    index = end;
  }
}

export function normalizeEasing(token: string): string | null {
  var lower = token.toLowerCase();
  if (EASING_KEYWORDS.indexOf(lower) !== -1) return lower;
  if (lower === 'step-start') return 'steps(1, start)';
  if (lower === 'step-end') return 'steps(1)';
  if (!balancedParens(token)) return null;
  if (lower.indexOf('cubic-bezier(') === 0) {
    if (token.charAt(token.length - 1) !== ')') return null;
    var bezierParts = parseBezierParts(token.slice(token.indexOf('(') + 1, -1).trim());
    if (bezierParts === null) return null;
    return serializeBezier(bezierParts);
  }
  if (lower.indexOf('steps(') === 0) {
    if (token.charAt(token.length - 1) !== ')') return null;
    var steps = parseSteps(token);
    if (steps === null) return null;
    return serializeSteps(steps.count, steps.position);
  }
  if (lower.indexOf('linear(') === 0) {
    if (token.charAt(token.length - 1) !== ')') return null;
    var stops = parseLinear(token);
    if (stops === null) return null;
    for (var i = 0; i < stops.length; i++) {
      if (stops[i]!.output === 'calc(NaN)') return normalizeLinearNaN(stops);
    }
    return serializeLinearSpecified(stops);
  }
  return null;
}

export type EasingNumberEval = (text: string) => number | null;

// Returns the computed serialization of one canonical easing function list,
// evaluating math functions with the supplied evaluators.
export function computedEasing(
  text: string,
  evaluateNumber: EasingNumberEval,
  evaluatePercent: EasingNumberEval,
): string | null {
  var parts = splitTopLevel(text, ',');
  if (parts.length === 0) return null;
  var out: string[] = [];
  for (var p = 0; p < parts.length; p++) {
    var token = parts[p]!.trim();
    var lower = token.toLowerCase();
    if (EASING_KEYWORDS.indexOf(lower) !== -1) {
      out.push(lower);
      continue;
    }
    if (lower.indexOf('cubic-bezier(') === 0) {
      var bezierParts = parseBezierParts(token.slice(token.indexOf('(') + 1, -1).trim());
      if (bezierParts === null) return null;
      var coords: string[] = [];
      var bezierFailed = false;
      for (var b = 0; b < bezierParts.length; b++) {
        var part = bezierParts[b]!;
        var value: number;
        if (part.math) {
          var evaluated = evaluateNumber(part.text);
          if (evaluated === null) {
            bezierFailed = true;
            break;
          }
          value = evaluated;
        } else {
          value = Number(part.text);
        }
        if (b === 0 || b === 2) value = Math.min(1, Math.max(0, value));
        coords.push(fmtNum(value));
      }
      if (bezierFailed) return null;
      out.push('cubic-bezier(' + coords.join(', ') + ')');
      continue;
    }
    if (lower.indexOf('steps(') === 0) {
      var steps = parseSteps(token);
      if (steps === null) return null;
      var count = steps.countMath ? evaluateNumber(steps.count) : Number(steps.count);
      if (count === null || !isFinite(count)) count = 1;
      var rounded = Math.round(count);
      if (rounded < 1) rounded = 1;
      if (steps.position === 'jump-none' && rounded < 2) rounded = 2;
      out.push(serializeSteps(fmtNum(rounded), steps.position));
      continue;
    }
    if (lower.indexOf('linear(') === 0) {
      var stops = parseLinear(token);
      if (stops === null) return null;
      var entries: Array<{ value: string; position: number | null }> = [];
      for (var s = 0; s < stops.length; s++) {
        var stop = stops[s]!;
        var output: number;
        if (stop.outputMath) {
          var evaluatedOutput = evaluateNumber(stop.output);
          output = evaluatedOutput === null || isNaN(evaluatedOutput) ? 0 : evaluatedOutput;
        } else {
          output = Number(stop.output);
        }
        var valueText = fmtNum(output);
        if (stop.percentages.length === 2) {
          for (var q = 0; q < 2; q++) {
            entries.push({
              value: valueText,
              position: evaluatePercentToken(stop.percentages[q]!, evaluatePercent),
            });
          }
        } else if (stop.percentages.length === 1) {
          entries.push({
            value: valueText,
            position: evaluatePercentToken(stop.percentages[0]!, evaluatePercent),
          });
        } else {
          entries.push({ value: valueText, position: null });
        }
      }
      fillPercentages(entries);
      out.push(
        'linear(' +
          entries
            .map(function (entry) {
              return entry.value + ' ' + fmtNum(entry.position === null ? 0 : entry.position) + '%';
            })
            .join(', ') +
          ')',
      );
      continue;
    }
    return null;
  }
  return out.join(', ');
}

function evaluatePercentToken(text: string, evaluatePercent: EasingNumberEval): number | null {
  if (PERCENT_RE.test(text)) return Number(text.slice(0, -1));
  var value = evaluatePercent(text);
  if (value === null) return null;
  return value;
}
