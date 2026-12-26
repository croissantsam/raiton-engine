// Validation and canonical serialization of <easing-function> values.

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

export function normalizeEasing(token: string): string | null {
  var lower = token.toLowerCase();
  if (EASING_KEYWORDS.indexOf(lower) !== -1) return lower;
  if (lower === 'step-start') return 'steps(1, start)';
  if (lower === 'step-end') return 'steps(1)';
  if (!balancedParens(token)) return null;
  if (lower.indexOf('cubic-bezier(') === 0) {
    if (token.charAt(token.length - 1) !== ')') return null;
    var bezierInner = token.slice(token.indexOf('(') + 1, -1).trim();
    if (bezierInner.indexOf('(') !== -1) return null;
    var coords = bezierInner.split(',').map(function (part: string): string {
      return part.trim();
    });
    if (coords.length !== 4) return null;
    for (var c = 0; c < 4; c++) {
      if (!/^[+-]?(?:\d+(?:\.\d+)?|\.\d+)$/.test(coords[c]!)) return null;
      if (!isFinite(Number(coords[c]))) return null;
    }
    var x1 = Number(coords[0]);
    var x2 = Number(coords[2]);
    if (x1 < 0 || x1 > 1 || x2 < 0 || x2 > 1) return null;
    return 'cubic-bezier(' + coords.join(', ') + ')';
  }
  if (lower.indexOf('steps(') === 0) {
    if (token.charAt(token.length - 1) !== ')') return null;
    var stepsInner = token.slice(token.indexOf('(') + 1, -1).trim();
    if (stepsInner === '') return null;
    var args: string[] = [];
    var current = '';
    var depth = 0;
    for (var s = 0; s < stepsInner.length; s++) {
      var ch = stepsInner.charAt(s);
      if (ch === '(') depth++;
      else if (ch === ')') {
        depth--;
        if (depth < 0) return null;
      }
      if (ch === ',' && depth === 0) {
        args.push(current.trim());
        current = '';
        continue;
      }
      current += ch;
    }
    if (depth !== 0) return null;
    args.push(current.trim());
    if (args.length > 2) return null;
    var countArg = args[0]!;
    var countValid =
      /^[1-9]\d*$/.test(countArg) ||
      (balancedParens(countArg) &&
        /^[a-z-]+\(/.test(countArg) &&
        countArg.charAt(countArg.length - 1) === ')');
    if (!countValid) return null;
    if (args.length === 2) {
      var pos = args[1]!.toLowerCase();
      if (STEP_POSITIONS.indexOf(pos) === -1) return null;
      if (pos === 'jump-none' && /^\d+$/.test(countArg) && Number(countArg) <= 1) return null;
      if (pos === 'end' || pos === 'jump-end') return 'steps(' + countArg + ')';
      if (pos === 'start') return 'steps(' + countArg + ', start)';
      return 'steps(' + countArg + ', ' + pos + ')';
    }
    return 'steps(' + countArg + ')';
  }
  if (lower.indexOf('linear(') === 0) {
    if (token.charAt(token.length - 1) !== ')' || token.slice(7, -1).trim() === '') return null;
    return token;
  }
  return null;
}
