import type { ParsedPath } from './path';
import type { SmilElement } from './types';
import { H } from './state';
import { parsePathSegments } from './path';
import { resolvePathText } from './animation-values';
import { serializeNumbers } from './values';

export function compatiblePathSegments(
  first: ParsedPath | null,
  second: ParsedPath | null,
): boolean {
  if (first === null || second === null) return false;
  if (first.empty && second.empty) return false;
  if (first.empty || second.empty) return false;
  if (first.segments.length === second.segments.length) {
    for (var i = 0; i < first.segments.length; i++) {
      if (first!.segments[i]!.upper !== second!.segments[i]!.upper) return false;
    }
    return true;
  }
  // Pair segments after reducing each to absolute canonical forms.
  return false;
}

export function complementaryPathPair(
  first: ParsedPath | null,
  second: ParsedPath | null,
): boolean {
  if (first === null || second === null) return false;
  if (first.empty || second.empty) return false;
  if (first.segments.length !== second.segments.length) return false;
  for (var i = 0; i < first.segments.length; i++) {
    if (first!.segments[i]!.upper !== second!.segments[i]!.upper) return false;
  }
  return true;
}

export function addPathData(
  firstText: string | null,
  secondText: string | null,
  element: SmilElement,
): string | null {
  var first = parsePathSegments(firstText);
  var second = parsePathSegments(secondText);
  if (!complementaryPathPair(first, second)) return null;
  var out: string[] = [];
  var currentX = 0,
    currentY = 0;
  for (var i = 0; i < first!.segments.length; i++) {
    var a = first!.segments[i]!,
      b = second!.segments[i]!;
    var command = a.command;
    var upper = a.upper;
    if (upper === 'Z') {
      out.push('Z');
      continue;
    }
    if (upper === 'H') {
      var h = a.params[0]! + b.params[0]!;
      out.push(command + ' ' + H.formatNumber(h));
      currentX = h;
      continue;
    }
    if (upper === 'V') {
      var v = a.params[0]! + b.params[0]!;
      out.push(command + ' ' + H.formatNumber(v));
      currentY = v;
      continue;
    }
    if (upper === 'M' || upper === 'L') {
      var mx = a.params[0]! + b.params[0]!,
        my = a.params[1]! + b.params[1]!;
      out.push(command + ' ' + H.formatNumber(mx) + ' ' + H.formatNumber(my));
      currentX = mx;
      currentY = my;
      continue;
    }
    if (upper === 'Q' || upper === 'T') {
      var values: number[] = [];
      for (var q = 0; q < a.params.length; q++) values.push(a.params[q]! + b.params[q]!);
      out.push(command + ' ' + serializeNumbers(values));
      currentX = values[values.length - 2]!;
      currentY = values[values.length - 1]!;
      continue;
    }
    if (upper === 'C' || upper === 'S') {
      var list: number[] = [];
      for (var c = 0; c < a.params.length; c++) list.push(a.params[c]! + b.params[c]!);
      out.push(command + ' ' + serializeNumbers(list));
      currentX = list[list.length - 2]!;
      currentY = list[list.length - 1]!;
      continue;
    }
    if (upper === 'A') {
      var arc: number[] = [];
      arc.push(a.params[0]! + b.params[0]!);
      arc.push(a.params[1]! + b.params[1]!);
      arc.push(a.params[2]! + b.params[2]!);
      arc.push(b.params[3]!);
      arc.push(b.params[4]!);
      arc.push(a.params[5]! + b.params[5]!);
      arc.push(a.params[6]! + b.params[6]!);
      out.push(command + ' ' + serializeNumbers(arc));
      currentX = arc[5]!;
      currentY = arc[6]!;
      continue;
    }
    return null;
  }
  return out.join(' ');
}

export function interpolatePathData(
  fromText: string,
  toText: string,
  progress: number,
  element: SmilElement,
): string | null {
  var resolvedFrom = resolvePathText(fromText, element);
  var resolvedTo = resolvePathText(toText, element);
  var first = parsePathSegments(resolvedFrom);
  var second = parsePathSegments(resolvedTo);
  if (first === null || second === null) return progress < 0.5 ? fromText : toText;
  if (first.empty || second.empty) {
    if (first.empty && second.empty) return '';
    return progress < 0.5 ? (first.empty ? '' : resolvedFrom) : second.empty ? '' : resolvedTo;
  }
  if (!complementaryPathPair(first, second)) {
    return progress < 0.5 ? resolvedFrom : resolvedTo;
  }
  var out: string[] = [];
  var currentX = 0,
    currentY = 0;
  var startX = 0,
    startY = 0;
  for (var i = 0; i < first.segments.length; i++) {
    var a = first!.segments[i]!,
      b = second!.segments[i]!;
    var upper = a.upper;
    if (upper === 'Z') {
      out.push('Z');
      currentX = startX;
      currentY = startY;
      continue;
    }
    var relative = b!.rel === true || b!.command === b!.command.toLowerCase();
    var interpolated: number[] = [];
    for (var p = 0; p < a.params.length; p++) {
      interpolated.push(a.params[p]! + (b.params[p]! - a.params[p]!) * progress);
    }
    if (upper === 'M') ((startX = interpolated[0]!), (startY = interpolated[1]!));
    if (upper === 'H') {
      var hx = interpolated[0]!;
      if (relative) out.push('h ' + H.formatNumber(hx - currentX));
      else out.push((b.command === 'H' ? 'H ' : 'h ') + H.formatNumber(hx));
      currentX = hx;
      continue;
    }
    if (upper === 'V') {
      var vy = interpolated[0]!;
      if (relative) out.push('v ' + H.formatNumber(vy - currentY));
      else out.push((b.command === 'V' ? 'V ' : 'v ') + H.formatNumber(vy));
      currentY = vy;
      continue;
    }
    if (upper === 'M' || upper === 'L') {
      var x = interpolated[0]!,
        y = interpolated[1]!;
      if (relative) {
        out.push(
          (upper === 'M' ? 'm ' : 'l ') +
            H.formatNumber(x - currentX) +
            ' ' +
            H.formatNumber(y - currentY),
        );
      } else {
        out.push((upper === 'M' ? 'M ' : 'L ') + H.formatNumber(x) + ' ' + H.formatNumber(y));
      }
      currentX = x;
      currentY = y;
      continue;
    }
    if (upper === 'S') {
      var sx2 = a.params[2]! + (b.params[2]! - a.params[2]!) * progress;
      var sy2 = a.params[3]! + (b.params[3]! - a.params[3]!) * progress;
      var sex = a.params[4]! + (b.params[4]! - a.params[4]!) * progress;
      var sey = a.params[5]! + (b.params[5]! - a.params[5]!) * progress;
      if (relative) {
        out.push(
          's ' + serializeNumbers([sx2 - currentX, sy2 - currentY, sex - currentX, sey - currentY]),
        );
      } else {
        out.push('S ' + serializeNumbers([sx2, sy2, sex, sey]));
      }
      currentX = sex;
      currentY = sey;
      continue;
    }
    if (upper === 'C') {
      if (relative) {
        var values = [
          interpolated[0]! - currentX,
          interpolated[1]! - currentY,
          interpolated[2]! - currentX,
          interpolated[3]! - currentY,
          interpolated[4]! - currentX,
          interpolated[5]! - currentY,
        ];
        out.push('c ' + serializeNumbers(values));
      } else {
        out.push('C ' + serializeNumbers(interpolated));
      }
      currentX = interpolated[4]!;
      currentY = interpolated[5]!;
      continue;
    }
    if (upper === 'Q' || upper === 'T') {
      if (upper === 'T') {
        var tx = interpolated[0]!,
          ty = interpolated[1]!;
        if (relative) {
          out.push('t ' + H.formatNumber(tx - currentX) + ' ' + H.formatNumber(ty - currentY));
        } else {
          out.push('T ' + H.formatNumber(tx) + ' ' + H.formatNumber(ty));
        }
        currentX = tx;
        currentY = ty;
      } else {
        if (relative) {
          var qvalues = [
            interpolated[0]! - currentX,
            interpolated[1]! - currentY,
            interpolated[2]! - currentX,
            interpolated[3]! - currentY,
          ];
          out.push('q ' + serializeNumbers(qvalues));
        } else {
          out.push('Q ' + serializeNumbers(interpolated));
        }
        currentX = interpolated[2]!;
        currentY = interpolated[3]!;
      }
      continue;
    }
    if (upper === 'A') {
      var arc: number[] = interpolated.slice();
      if (progress <= 0) {
        arc[3]! = a.params[3]!;
        arc[4]! = a.params[4]!;
      } else if (progress >= 1) {
        arc[3]! = b.params[3]!;
        arc[4]! = b.params[4]!;
      } else {
        arc[3]! = interpolated[3]! !== 0 ? 1 : 0;
        arc[4]! = interpolated[4]! !== 0 ? 1 : 0;
      }
      if (relative) {
        out.push(
          'a ' +
            H.formatNumber(arc[0]!) +
            ' ' +
            H.formatNumber(arc[1]!) +
            ' ' +
            H.formatNumber(arc[2]!) +
            ' ' +
            arc[3]! +
            ' ' +
            arc[4]! +
            ' ' +
            H.formatNumber(arc[5]! - currentX) +
            ' ' +
            H.formatNumber(arc[6]! - currentY),
        );
      } else {
        out.push(
          'A ' +
            H.formatNumber(arc[0]!) +
            ' ' +
            H.formatNumber(arc[1]!) +
            ' ' +
            H.formatNumber(arc[2]!) +
            ' ' +
            arc[3]! +
            ' ' +
            arc[4]! +
            ' ' +
            H.formatNumber(arc[5]!) +
            ' ' +
            H.formatNumber(arc[6]!),
        );
      }
      currentX = arc[5]!;
      currentY = arc[6]!;
      continue;
    }
    return null;
  }
  return out.join(' ');
}
