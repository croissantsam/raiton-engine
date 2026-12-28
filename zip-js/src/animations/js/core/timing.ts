// ----- Timing functions -------------------------------------------------

export function cubicBezier(x1: number, y1: number, x2: number, y2: number): (x: number) => number {
  if (x1 === y1 && x2 === y2)
    return function (x: number) {
      return x;
    };
  return function (x: number) {
    if (x <= 0) {
      if (x === 0 || x1 === 0) return 0;
      return (y1 / x1) * x;
    }
    if (x >= 1) {
      if (x === 1 || x2 === 1) return 1;
      return 1 + ((1 - y2) / (1 - x2)) * (x - 1);
    }
    var low = 0,
      high = 1;
    var t = x;
    for (var i = 0; i < 40; i++) {
      var mt = 1 - t;
      var bx = 3 * mt * mt * t * x1 + 3 * mt * t * t * x2 + t * t * t;
      if (Math.abs(bx - x) < 1e-7) break;
      if (bx < x) low = t;
      else high = t;
      t = (low + high) / 2;
    }
    var m = 1 - t;
    return 3 * m * m * t * y1 + 3 * m * t * t * y2 + t * t * t;
  };
}

export function stepFunction(count: number, position: string): (x: number) => number {
  return function (x: number) {
    if (x === 1) return 1;
    if (position === 'jump-none') {
      return Math.floor(x * count) / Math.max(1, count - 1);
    }
    if (position === 'jump-both') {
      return (Math.floor(x * count) + 1) / (count + 1);
    }
    if (position === 'start' || position === 'jump-start') {
      return (Math.floor(x * count) + 1) / count;
    }
    return Math.floor(x * count) / count;
  };
}

interface LinearStop {
  value: number;
  position: number | null;
}

function parseLinearEasing(inner: string): LinearStop[] | null {
  var rawStops = inner.split(/,(?![^(]*\))/);
  var stops: LinearStop[] = [];
  for (var s = 0; s < rawStops.length; s++) {
    var tokens = rawStops[s]!.trim().split(/\s+/);
    if (tokens.length === 0 || tokens[0] === '') return null;
    var value: number | null = null;
    var positions: number[] = [];
    for (var t = 0; t < tokens.length; t++) {
      var token = tokens[t]!;
      if (/^[+-]?(?:\d+(?:\.\d+)?|\.\d+)(?:e[+-]?\d+)?%/i.test(token)) {
        positions.push(Number(token.slice(0, -1)));
      } else if (/^[+-]?(?:\d+(?:\.\d+)?|\.\d+)(?:e[+-]?\d+)?$/i.test(token)) {
        if (value !== null) return null;
        value = Number(token);
      } else {
        return null;
      }
    }
    if (value === null) return null;
    if (positions.length === 2) {
      stops.push({ value: value, position: positions[0]! });
      stops.push({ value: value, position: positions[1]! });
    } else if (positions.length === 1) {
      stops.push({ value: value, position: positions[0]! });
    } else if (positions.length === 0) {
      stops.push({ value: value, position: null });
    } else {
      return null;
    }
  }
  if (stops.length < 2) return null;
  if (stops[0]!.position === null) stops[0]!.position = 0;
  var lastPosition = stops[stops.length - 1]!.position;
  if (lastPosition === null) {
    var maxKnown = 100;
    for (var m = 0; m < stops.length - 1; m++) {
      if (stops[m]!.position !== null && stops[m]!.position! > maxKnown) {
        maxKnown = stops[m]!.position!;
      }
    }
    stops[stops.length - 1]!.position = maxKnown;
  }
  var previous = stops[0]!.position!;
  for (var i = 1; i < stops.length; i++) {
    if (stops[i]!.position === null) continue;
    if (stops[i]!.position! < previous) stops[i]!.position = previous;
    else previous = stops[i]!.position!;
  }
  // Fill missing positions between known stops with even spacing.
  var index = 0;
  while (index < stops.length) {
    if (stops[index]!.position !== null) {
      index++;
      continue;
    }
    var start = index - 1;
    var end = index;
    while (end < stops.length && stops[end]!.position === null) end++;
    var left = stops[start]!.position!;
    var right = stops[end]!.position!;
    var count = end - start;
    var step = (right - left) / count;
    for (var k = 0; k < end - index; k++) {
      stops[index + k]!.position = left + step * (k + 1);
    }
    index = end;
  }
  return stops;
}

function linearFunction(stops: LinearStop[]): (x: number) => number {
  return function (x: number) {
    var progress = x * 100;
    if (progress <= stops[0]!.position!) return stops[0]!.value;
    var last = stops[stops.length - 1]!;
    if (progress >= last.position!) return last.value;
    var index = 0;
    for (var i = 0; i < stops.length; i++) {
      if (stops[i]!.position! <= progress) index = i;
    }
    var left = stops[index]!;
    var right = stops[index + 1]!;
    if (right === undefined) return left.value;
    var span = right.position! - left.position!;
    if (span === 0) return right.value;
    return left.value + ((progress - left.position!) / span) * (right.value - left.value);
  };
}

export function parseEasing(text: unknown): (x: number) => number {
  var value = String(text || '')
    .trim()
    .toLowerCase();
  if (value === '' || value === 'linear')
    return function (x: number) {
      return x;
    };
  if (value === 'ease') return cubicBezier(0.25, 0.1, 0.25, 1);
  if (value === 'ease-in') return cubicBezier(0.42, 0, 1, 1);
  if (value === 'ease-out') return cubicBezier(0, 0, 0.58, 1);
  if (value === 'ease-in-out') return cubicBezier(0.42, 0, 0.58, 1);
  if (value === 'step-start') return stepFunction(1, 'start');
  if (value === 'step-end') return stepFunction(1, 'end');
  var steps = /^steps\(\s*([0-9]+)\s*(?:,\s*([a-z-]+)\s*)?\)$/.exec(value);
  if (steps !== null) {
    return stepFunction(Math.max(1, Number(steps[1]!)), steps[2] || 'end');
  }
  if (value.indexOf('linear(') === 0 && value.charAt(value.length - 1) === ')') {
    var linearStops = parseLinearEasing(value.slice(7, -1));
    if (linearStops !== null) return linearFunction(linearStops);
  }
  var bezier = /^cubic-bezier\(\s*([^)]+)\)$/.exec(value);
  if (bezier !== null) {
    var parts = bezier[1]!.split(',');
    if (parts.length === 4) {
      var numbers = parts.map(function (item) {
        return Number(item.trim());
      });
      if (
        numbers.every(function (item) {
          return isFinite(item);
        })
      ) {
        return cubicBezier(numbers[0]!, numbers[1]!, numbers[2]!, numbers[3]!);
      }
    }
  }
  return function (x: number) {
    return x;
  };
}

function evaluateTimeMath(source: string): number | null {
  var text = source.trim().toLowerCase();
  var functionMatch = /^(calc|min|max|clamp)\(([\s\S]*)\)$/.exec(text);
  if (functionMatch === null) return null;
  var name = functionMatch[1]!;
  if (name === 'calc') return evalTimeExpression(functionMatch[2]!);
  var args: string[] = [];
  var depth = 0;
  var current = '';
  for (var i = 0; i < functionMatch[2]!.length; i++) {
    var ch = functionMatch[2]!.charAt(i);
    if (ch === '(') depth++;
    else if (ch === ')') depth--;
    if (ch === ',' && depth === 0) {
      args.push(current);
      current = '';
      continue;
    }
    current += ch;
  }
  args.push(current);
  var values: number[] = [];
  for (var a = 0; a < args.length; a++) {
    var evaluated = evaluateTimeMath(args[a]!.trim());
    if (evaluated === null) return null;
    values.push(evaluated);
  }
  if (values.length === 0) return null;
  if (name === 'min') return Math.min.apply(null, values);
  if (name === 'max') return Math.max.apply(null, values);
  if (values.length !== 3) return null;
  return Math.max(values[0]!, Math.min(values[2]!, values[1]!));
}

function evalTimeExpression(source: string): number | null {
  var position = 0;
  function skip(): void {
    while (position < source.length && /\s/.test(source.charAt(position))) position++;
  }
  function parseSum(): number | null {
    var left = parseProduct();
    if (left === null) return null;
    while (true) {
      skip();
      var ch = source.charAt(position);
      if (ch !== '+' && ch !== '-') break;
      position++;
      var right = parseProduct();
      if (right === null) return null;
      left = ch === '+' ? left + right : left - right;
    }
    return left;
  }
  function parseProduct(): number | null {
    var left = parseUnary();
    if (left === null) return null;
    while (true) {
      skip();
      var ch = source.charAt(position);
      if (ch !== '*' && ch !== '/') break;
      position++;
      var right = parseUnary();
      if (right === null) return null;
      if (ch === '/' && right === 0) return null;
      left = ch === '*' ? left * right : left / right;
    }
    return left;
  }
  function parseUnary(): number | null {
    skip();
    var ch = source.charAt(position);
    if (ch === '+' || ch === '-') {
      position++;
      var operand = parseUnary();
      if (operand === null) return null;
      return ch === '-' ? -operand : operand;
    }
    return parsePrimary();
  }
  function parsePrimary(): number | null {
    skip();
    if (source.charAt(position) === '(') {
      position++;
      var inner = parseSum();
      skip();
      if (source.charAt(position) !== ')') return null;
      position++;
      return inner;
    }
    var match = /^(?:\d+(?:\.\d+)?|\.\d+)(?:e[+-]?\d+)?(?:ms|s)?/i.exec(source.slice(position));
    if (match === null) return null;
    var token = match[0];
    position += token.length;
    if (token.slice(-2).toLowerCase() === 'ms') return Number(token.slice(0, -2)) / 1000;
    if (token.slice(-1).toLowerCase() === 's') return Number(token.slice(0, -1));
    return Number(token);
  }
  var result = parseSum();
  skip();
  if (result === null || position < source.length || !isFinite(result)) return null;
  return result;
}

export function parseTime(text: unknown): number {
  var value = String(text || '')
    .trim()
    .toLowerCase();
  if (value === '') return 0;
  var match = /^([+-]?(?:\d+(?:\.\d+)?|\.\d+))(ms|s)?$/.exec(value);
  if (match !== null) {
    var number = Number(match[1]);
    if (!isFinite(number)) return 0;
    return match[2] === 'ms' ? number : number * 1000;
  }
  if (/^(?:calc|min|max|clamp)\(/.test(value)) {
    var seconds = evaluateTimeMath(value);
    if (seconds !== null && isFinite(seconds)) return seconds * 1000;
  }
  return 0;
}
