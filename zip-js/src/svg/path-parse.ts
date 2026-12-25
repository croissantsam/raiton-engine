// Parses SVG path data into boxes, subpaths and commands.

import type { Command, Geometry, Point, Segment, Subpath } from './path-types';
import { NUMBER, boxOf } from './path-types';
import { arcSegment, curveBox, includeArc, quadBox } from './path-curves';

export function pathGeometry(data: unknown): Geometry | null {
  if (data === null || data === undefined) return null;
  var text = String(data);
  var index = 0;
  var length = text.length;
  var minX = 0,
    minY = 0,
    maxX = 0,
    maxY = 0,
    has = false;
  var subpaths: Subpath[] = [];
  var commands: Command[] = [];
  var pending: Point | null = null;
  var current: Subpath | null = null;
  var firstPoint: Point | null = null;

  function include(x: number, y: number): void {
    if (!Number.isFinite(x) || !Number.isFinite(y)) return;
    if (!has) {
      minX = maxX = x;
      minY = maxY = y;
      has = true;
      return;
    }
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
  }
  function skip(): void {
    while (index < length && /[\t\n\f\r ,]/.test(text[index]!)) index++;
  }
  function number(): number {
    skip();
    var match = NUMBER.exec(text.slice(index));
    if (match === null) throw null;
    var value = Number(match[0]!);
    if (!Number.isFinite(value)) throw null;
    index += match[0]!.length;
    return value;
  }
  function flag(): boolean {
    skip();
    if (index < length && (text[index] === '0' || text[index] === '1')) {
      var value = text[index] === '1';
      index++;
      return value;
    }
    throw null;
  }

  var cx = 0,
    cy = 0,
    startX = 0,
    startY = 0;
  var lastCommand = '';
  var lastCubicX = 0,
    lastCubicY = 0;
  var lastQuadX = 0,
    lastQuadY = 0;
  var seenMove = false;

  function record(type: string, values: number[]): void {
    commands.push({ type: type, values: values.slice() });
  }
  function ensureSubpath(): void {
    if (pending !== null) {
      current = { points: [{ x: pending.x, y: pending.y }], segments: [], closed: false };
      subpaths.push(current);
      pending = null;
    }
    if (current === null) {
      current = { points: [{ x: cx, y: cy }], segments: [], closed: false };
      subpaths.push(current);
    }
  }
  function addSegment(segment: Segment): void {
    ensureSubpath();
    current!.segments.push(segment);
    current!.points.push({ x: segment.x1, y: segment.y1 });
  }
  function lineTo(x: number, y: number): void {
    ensureSubpath();
    include(cx, cy);
    include(x, y);
    current!.segments.push({ type: 'line', x0: cx, y0: cy, x1: x, y1: y });
    current!.points.push({ x: x, y: y });
  }
  function closePath(): void {
    if (pending !== null) {
      include(pending.x, pending.y);
      pending = null;
    }
    include(startX, startY);
    if (current !== null && current.segments.length > 0) {
      var last = current.points[current.points.length - 1]!;
      if (last.x !== startX || last.y !== startY) {
        current.segments.push({ type: 'line', x0: last.x, y0: last.y, x1: startX, y1: startY });
        current.points.push({ x: startX, y: startY });
      }
      current.closed = true;
    }
    current = null;
    cx = startX;
    cy = startY;
  }
  function finish(): Geometry | null {
    if (pending !== null) include(pending.x, pending.y);
    if (!has) return null;
    return {
      box: boxOf(minX, minY, maxX - minX, maxY - minY),
      subpaths: subpaths,
      commands: commands,
      point: pending !== null ? { x: pending.x, y: pending.y } : firstPoint,
    };
  }

  try {
    while (true) {
      skip();
      if (index >= length) break;
      var letter = text[index]!;
      var command: string;
      if (/^[MmLlHhVvCcSsQqTtAaZz]$/.test(letter)) {
        command = letter;
        index++;
      } else if (lastCommand !== '') {
        command = lastCommand === 'M' ? 'L' : lastCommand === 'm' ? 'l' : lastCommand;
      } else {
        return finish();
      }
      var relative = command! === command!.toLowerCase();
      var upper = command!.toUpperCase();
      if (!seenMove && upper !== 'M') return finish();
      if (upper === 'M') {
        var mxRaw = number(),
          myRaw = number();
        var mx = mxRaw,
          my = myRaw;
        if (relative) {
          mx += cx;
          my += cy;
        }
        record(command, [mxRaw, myRaw]);
        if (firstPoint === null) firstPoint = { x: mx, y: my };
        pending = { x: mx, y: my };
        current = null;
        cx = startX = mx;
        cy = startY = my;
        seenMove = true;
        lastCommand = relative ? 'l' : 'L';
      } else if (upper === 'L') {
        var lxRaw = number(),
          lyRaw = number();
        var lx = lxRaw,
          ly = lyRaw;
        if (relative) {
          lx += cx;
          ly += cy;
        }
        record(command, [lxRaw, lyRaw]);
        lineTo(lx, ly);
        cx = lx;
        cy = ly;
        lastCommand = command;
      } else if (upper === 'H') {
        var hxRaw = number();
        var hx = hxRaw;
        if (relative) hx += cx;
        record(command, [hxRaw]);
        lineTo(hx, cy);
        cx = hx;
        lastCommand = command;
      } else if (upper === 'V') {
        var vyRaw = number();
        var vy = vyRaw;
        if (relative) vy += cy;
        record(command, [vyRaw]);
        lineTo(cx, vy);
        cy = vy;
        lastCommand = command;
      } else if (upper === 'C') {
        var c1xRaw = number(),
          c1yRaw = number();
        var c2xRaw = number(),
          c2yRaw = number();
        var exRaw = number(),
          eyRaw = number();
        var c1x = c1xRaw,
          c1y = c1yRaw,
          c2x = c2xRaw,
          c2y = c2yRaw;
        var ex = exRaw,
          ey = eyRaw;
        if (relative) {
          c1x += cx;
          c1y += cy;
          c2x += cx;
          c2y += cy;
          ex += cx;
          ey += cy;
        }
        record(command, [c1xRaw, c1yRaw, c2xRaw, c2yRaw, exRaw, eyRaw]);
        curveBox(include, cx, cy, c1x, c1y, c2x, c2y, ex, ey);
        addSegment({
          type: 'cubic',
          x0: cx,
          y0: cy,
          c1x: c1x,
          c1y: c1y,
          c2x: c2x,
          c2y: c2y,
          x1: ex,
          y1: ey,
        });
        lastCubicX = c2x;
        lastCubicY = c2y;
        cx = ex;
        cy = ey;
        lastCommand = command;
      } else if (upper === 'S') {
        var s2xRaw = number(),
          s2yRaw = number();
        var sexRaw = number(),
          seyRaw = number();
        var s2x = s2xRaw,
          s2y = s2yRaw,
          sex = sexRaw,
          sey = seyRaw;
        if (relative) {
          s2x += cx;
          s2y += cy;
          sex += cx;
          sey += cy;
        }
        record(command, [s2xRaw, s2yRaw, sexRaw, seyRaw]);
        var prevCubic =
          lastCommand === 'C' || lastCommand === 'c' || lastCommand === 'S' || lastCommand === 's';
        var s1x = prevCubic ? 2 * cx - lastCubicX : cx;
        var s1y = prevCubic ? 2 * cy - lastCubicY : cy;
        curveBox(include, cx, cy, s1x, s1y, s2x, s2y, sex, sey);
        addSegment({
          type: 'cubic',
          x0: cx,
          y0: cy,
          c1x: s1x,
          c1y: s1y,
          c2x: s2x,
          c2y: s2y,
          x1: sex,
          y1: sey,
        });
        lastCubicX = s2x;
        lastCubicY = s2y;
        cx = sex;
        cy = sey;
        lastCommand = command;
      } else if (upper === 'Q') {
        var q1xRaw = number(),
          q1yRaw = number();
        var qexRaw = number(),
          qeyRaw = number();
        var q1x = q1xRaw,
          q1y = q1yRaw,
          qex = qexRaw,
          qey = qeyRaw;
        if (relative) {
          q1x += cx;
          q1y += cy;
          qex += cx;
          qey += cy;
        }
        record(command, [q1xRaw, q1yRaw, qexRaw, qeyRaw]);
        quadBox(include, cx, cy, q1x, q1y, qex, qey);
        addSegment({ type: 'quad', x0: cx, y0: cy, cx: q1x, cy: q1y, x1: qex, y1: qey });
        lastQuadX = q1x;
        lastQuadY = q1y;
        cx = qex;
        cy = qey;
        lastCommand = command;
      } else if (upper === 'T') {
        var texRaw = number(),
          teyRaw = number();
        var tex = texRaw,
          tey = teyRaw;
        if (relative) {
          tex += cx;
          tey += cy;
        }
        record(command, [texRaw, teyRaw]);
        var prevQuad =
          lastCommand === 'Q' || lastCommand === 'q' || lastCommand === 'T' || lastCommand === 't';
        var t1x = prevQuad ? 2 * cx - lastQuadX : cx;
        var t1y = prevQuad ? 2 * cy - lastQuadY : cy;
        quadBox(include, cx, cy, t1x, t1y, tex, tey);
        addSegment({ type: 'quad', x0: cx, y0: cy, cx: t1x, cy: t1y, x1: tex, y1: tey });
        lastQuadX = t1x;
        lastQuadY = t1y;
        cx = tex;
        cy = tey;
        lastCommand = command;
      } else if (upper === 'A') {
        var rxRaw = number(),
          ryRaw = number(),
          rotRaw = number();
        var large = flag(),
          sweep = flag();
        var axRaw = number(),
          ayRaw = number();
        var ax = axRaw,
          ay = ayRaw;
        if (relative) {
          ax += cx;
          ay += cy;
        }
        record(command, [rxRaw, ryRaw, rotRaw, large ? 1 : 0, sweep ? 1 : 0, axRaw, ayRaw]);
        var arc = arcSegment(cx, cy, rxRaw, ryRaw, rotRaw, large, sweep, ax, ay);
        if (arc !== null) {
          if (arc.type === 'arc') includeArc(arc, include);
          else {
            include(cx, cy);
            include(ax, ay);
          }
          addSegment(arc);
        }
        cx = ax;
        cy = ay;
        lastCommand = command;
      } else if (upper === 'Z') {
        record('Z', []);
        closePath();
        lastCommand = '';
      }
    }
  } catch (error) {
    if (error !== null) throw error;
  }
  return finish();
}
