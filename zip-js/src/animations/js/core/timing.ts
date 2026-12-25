// ----- Timing functions -------------------------------------------------

export function cubicBezier(x1: number, y1: number, x2: number, y2: number): (x: number) => number {
  if (x1 === y1 && x2 === y2)
    return function (x: number) {
      return x;
    };
  return function (x: number) {
    if (x <= 0) return 0;
    if (x >= 1) return 1;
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
    if (x <= 0) {
      if (position === 'start' || position === 'jump-start') return 1 / count;
      return 0;
    }
    if (x >= 1) return 1;
    if (position === 'start' || position === 'jump-start') {
      return Math.ceil(x * count) / count;
    }
    if (position === 'jump-none') {
      return Math.min(1, Math.floor(x * count) / count);
    }
    return Math.floor(x * count) / count;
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
  var steps = /^steps\(\s*([0-9]+)\s*(?:,\s*([a-z-]+)\s*)?\)$/.exec(value);
  if (steps !== null) {
    return stepFunction(Math.max(1, Number(steps[1]!)), steps[2] || 'end');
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

export function parseTime(text: unknown): number {
  var value = String(text || '')
    .trim()
    .toLowerCase();
  if (value === '') return 0;
  var match = /^([+-]?(?:\d+(?:\.\d+)?|\.\d+))(ms|s)?$/.exec(value);
  if (match === null) return 0;
  var number = Number(match[1]);
  if (!isFinite(number)) return 0;
  return match[2] === 'ms' ? number : number * 1000;
}
