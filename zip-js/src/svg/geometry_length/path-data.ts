import { host as zipHost } from 'zip:host';
import type { PathGeometry, SvgNode } from './types';
import { ARITY, GEOMETRY } from './math';

export function normalizedCommands(
  geometry: PathGeometry,
): Array<{ type: string; values: number[] }> {
  var commands = geometry.commands || [];
  var result: Array<{ type: string; values: number[] }> = [];
  var cx = 0,
    cy = 0,
    sx = 0,
    sy = 0;
  var lastCubicX = 0,
    lastCubicY = 0,
    lastQuadX = 0,
    lastQuadY = 0;
  var lastType = '';
  function push(type: string, values: number[]): void {
    result.push({ type: type, values: values });
  }
  for (var index = 0; index < commands.length; index++) {
    var letter = commands[index]!.type;
    var upper = letter.toUpperCase();
    var relative = letter !== upper;
    var v = commands[index]!.values || [];
    if (upper === 'Z') {
      push('Z', []);
      cx = sx;
      cy = sy;
      lastType = 'Z';
      continue;
    }
    if (upper === 'M') {
      var mx = relative ? cx + v[0]! : v[0]!;
      var my = relative ? cy + v[1]! : v[1]!;
      push('M', [mx, my]);
      cx = sx = mx;
      cy = sy = my;
      lastType = 'M';
      continue;
    }
    if (upper === 'L') {
      var lx = relative ? cx + v[0]! : v[0]!;
      var ly = relative ? cy + v[1]! : v[1]!;
      push('L', [lx, ly]);
      cx = lx;
      cy = ly;
      lastType = 'L';
      continue;
    }
    if (upper === 'H') {
      var hx = relative ? cx + v[0]! : v[0]!;
      push('L', [hx, cy]);
      cx = hx;
      lastType = 'H';
      continue;
    }
    if (upper === 'V') {
      var vy = relative ? cy + v[0]! : v[0]!;
      push('L', [cx, vy]);
      cy = vy;
      lastType = 'V';
      continue;
    }
    if (upper === 'C') {
      var c1x = relative ? cx + v[0]! : v[0]!,
        c1y = relative ? cy + v[1]! : v[1]!;
      var c2x = relative ? cx + v[2]! : v[2]!,
        c2y = relative ? cy + v[3]! : v[3]!;
      var ex = relative ? cx + v[4]! : v[4]!,
        ey = relative ? cy + v[5]! : v[5]!;
      push('C', [c1x, c1y, c2x, c2y, ex, ey]);
      lastCubicX = c2x;
      lastCubicY = c2y;
      cx = ex;
      cy = ey;
      lastType = 'C';
      continue;
    }
    if (upper === 'S') {
      var s2x = relative ? cx + v[0]! : v[0]!,
        s2y = relative ? cy + v[1]! : v[1]!;
      var sex = relative ? cx + v[2]! : v[2]!,
        sey = relative ? cy + v[3]! : v[3]!;
      var s1x = lastType === 'C' || lastType === 'S' ? 2 * cx - lastCubicX : cx;
      var s1y = lastType === 'C' || lastType === 'S' ? 2 * cy - lastCubicY : cy;
      push('C', [s1x, s1y, s2x, s2y, sex, sey]);
      lastCubicX = s2x;
      lastCubicY = s2y;
      cx = sex;
      cy = sey;
      lastType = 'S';
      continue;
    }
    if (upper === 'Q' || upper === 'T') {
      var qx, qy, qex, qey;
      if (upper === 'Q') {
        qx = relative ? cx + v[0]! : v[0]!;
        qy = relative ? cy + v[1]! : v[1]!;
        qex = relative ? cx + v[2]! : v[2]!;
        qey = relative ? cy + v[3]! : v[3]!;
      } else {
        qx = lastType === 'Q' || lastType === 'T' ? 2 * cx - lastQuadX : cx;
        qy = lastType === 'Q' || lastType === 'T' ? 2 * cy - lastQuadY : cy;
        qex = relative ? cx + v[0]! : v[0]!;
        qey = relative ? cy + v[1]! : v[1]!;
      }
      var qc1x = cx + (2 / 3) * (qx - cx),
        qc1y = cy + (2 / 3) * (qy - cy);
      var qc2x = qex + (2 / 3) * (qx - qex),
        qc2y = qey + (2 / 3) * (qy - qey);
      push('C', [qc1x, qc1y, qc2x, qc2y, qex, qey]);
      lastQuadX = qx;
      lastQuadY = qy;
      cx = qex;
      cy = qey;
      lastType = upper;
      continue;
    }
    if (upper === 'A') {
      var ax = relative ? cx + v[5]! : v[5]!;
      var ay = relative ? cy + v[6]! : v[6]!;
      var cubics = zipHost.__zipSvgArcCubics(
        cx,
        cy,
        v[0]!,
        v[1]!,
        v[2]!,
        v[3]! ? 1 : 0,
        v[4]! ? 1 : 0,
        ax,
        ay,
      ) as Array<{
        type?: string;
        c1x: number;
        c1y: number;
        c2x: number;
        c2y: number;
        x1: number;
        y1: number;
      }>;
      for (var c = 0; c < cubics.length; c++) {
        var cubic = cubics[c]!;
        if (cubic.type === 'line') push('L', [ax, ay]);
        else push('C', [cubic.c1x, cubic.c1y, cubic.c2x, cubic.c2y, cubic.x1, cubic.y1]);
      }
      cx = ax;
      cy = ay;
      lastType = 'A';
      continue;
    }
  }
  return result;
}
export function pathCommands(
  element: SvgNode,
  options: unknown,
): Array<{ type: string; values: number[] }> {
  if (element.localName !== 'path') return [];
  var geometry = zipHost.__zipSvgPathGeometry(element.getAttribute('d')) as PathGeometry | null;
  if (geometry === null || geometry.commands === undefined) return [];
  if (options && (options as { normalize?: boolean }).normalize)
    return normalizedCommands(geometry);
  var result: Array<{ type: string; values: number[] }> = [];
  for (var index = 0; index < geometry.commands.length; index++) {
    var command = geometry.commands[index]!;
    result.push({ type: command.type, values: command.values.slice() });
  }
  return result;
}
export function sequenceOf(value: unknown, message: string): unknown[] {
  if (value === null || value === undefined) throw new TypeError(message);
  if (Array.isArray(value)) return value;
  if (typeof value === 'string') throw new TypeError(message);
  if (typeof (value as Record<symbol, unknown>)[Symbol.iterator] === 'function')
    return Array.from(value as Iterable<unknown>);
  if (typeof (value as ArrayLike<unknown>).length === 'number') {
    var copy: unknown[] = [];
    for (var index = 0; index < (value as ArrayLike<unknown>).length; index++)
      copy.push((value as ArrayLike<unknown>)[index]);
    return copy;
  }
  throw new TypeError(message);
}
export function serializePathData(input: unknown): string {
  var data = sequenceOf(input, 'The path data is not a sequence.');
  var parts: string[] = [];
  for (var index = 0; index < data.length; index++) {
    var segment = data[index];
    if (segment === null || typeof segment !== 'object') {
      throw new TypeError('The path segment is not an object.');
    }
    var type = (segment as { type?: unknown }).type;
    if (typeof type !== 'string') {
      throw new TypeError('The path segment type is invalid.');
    }
    var values = sequenceOf(
      (segment as { values?: unknown }).values,
      'The segment values are not a sequence.',
    );
    if (!Object.prototype.hasOwnProperty.call(ARITY, type)) break;
    if (values.length !== ARITY[type]) break;
    if (index === 0 && !/^[Mm]$/.test(type)) break;
    if (type === 'Z' || type === 'z') {
      parts.push('Z');
      continue;
    }
    var numbers: string[] = [];
    var valid = true;
    for (var pos = 0; pos < values.length; pos++) {
      var value = Number(values[pos]);
      if (!Number.isFinite(value) || !Number.isFinite(Math.fround(value))) {
        valid = false;
        break;
      }
      if ((type === 'A' || type === 'a') && (pos === 3 || pos === 4)) {
        if (value !== 0 && value !== 1) {
          valid = false;
          break;
        }
        value = value === 1 ? 1 : 0;
      }
      numbers.push(String(value === 0 ? 0 : value));
    }
    if (!valid) break;
    parts.push(type + ' ' + numbers.join(' '));
  }
  return parts.join(' ');
}
export function setPathData(element: SvgNode, data: unknown): void {
  var text = serializePathData(data);
  if (text === '') element.removeAttribute('d');
  else element.setAttribute('d', text);
}
export function supportedGeometry(element: SvgNode): boolean {
  return GEOMETRY[element.localName] === true;
}
