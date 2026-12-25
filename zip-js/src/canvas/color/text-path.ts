import { PATH2D_DATA, contextData, ensureSurface } from './canvas-state';
import type { CanvasContextLike, CanvasState, SubPath } from './color-base';
import { Pen } from './effects-pen';
import { fillSubs, strokeSubs } from './element-image';
import type { FontMetrics } from './image-data';
import { fontMetrics, glyphAdvance, resolveSpacing, textLayout } from './text';

export function baselineOffset(state: CanvasState, metrics: FontMetrics): number {
  var size = metrics.size;
  var ascent = metrics.canvastest ? size * 0.75 : size * 0.8;
  var descent = metrics.canvastest ? size * 0.25 : size * 0.2;
  switch (state.textBaseline) {
    case 'top':
      return ascent;
    case 'hanging':
      return metrics.canvastest ? size * 0.5 : ascent;
    case 'middle':
      return (ascent - descent) / 2;
    case 'bottom':
      return -descent;
    case 'ideographic':
      return metrics.canvastest ? size * 0.125 : -descent;
    default:
      return 0;
  }
}

export function resolveDirection(ctx: CanvasContextLike, state: CanvasState): string {
  if (state.direction === 'ltr' || state.direction === 'rtl') return state.direction;
  var owner = contextData(ctx).owner;
  try {
    if (owner && typeof owner.getAttribute === 'function') {
      var dir = owner.getAttribute('dir');
      if (dir !== null && String(dir).toLowerCase() === 'rtl') return 'rtl';
    }
  } catch (error) {
    /* keep the default */
  }
  return 'ltr';
}

export function alignOffset(ctx: CanvasContextLike, state: CanvasState, width: number): number {
  var rtl = resolveDirection(ctx, state) === 'rtl';
  switch (state.textAlign) {
    case 'center':
      return -width / 2;
    case 'right':
      return -width;
    case 'end':
      return rtl ? 0 : -width;
    case 'start':
      return rtl ? -width : 0;
    default:
      return 0;
  }
}

export function drawText(
  ctx: CanvasContextLike,
  text: unknown,
  x: unknown,
  y: unknown,
  maxWidth: unknown,
  mode: string,
) {
  var data = ensureSurface(ctx);
  var content = String(text);
  var px = Number(x),
    py = Number(y);
  if (!isFinite(px) || !isFinite(py)) return;
  var metrics = fontMetrics(ctx);
  var layout = textLayout(metrics, data.state, content);
  var width = layout.width;
  var limit = maxWidth === undefined ? Infinity : Number(maxWidth);
  if (isNaN(limit)) limit = Infinity;
  var scaleX = 1;
  if (isFinite(limit) && limit > 0 && width > limit) scaleX = limit / width;
  var offset = alignOffset(ctx, data.state, width * scaleX);
  var base = baselineOffset(data.state, metrics);
  var m = data.matrix;
  var cos = 1,
    sin = 0;
  var size = metrics.size;
  var ascent = metrics.canvastest ? size * 0.75 : size * 0.8;
  var descent = metrics.canvastest ? size * 0.25 : size * 0.2;
  var letter = resolveSpacing(data.state.letterSpacing, metrics);
  var word = resolveSpacing(data.state.wordSpacing, metrics);
  var pen = offset;
  var subs: SubPath[] = [];
  if (metrics.ahem) {
    var count = 0;
    for (var i = 0; i < content.length; i++) {
      var code = content.charCodeAt(i);
      var ch = content.charAt(i);
      if (code === 0) continue;
      var advance = glyphAdvance(metrics, data.state, code, count) * scaleX;
      count++;
      if (ch !== ' ' && code !== 0xfe0e && code !== 0xfe0f) {
        var pts: number[] = [];
        var corners: number[][] = [
          [pen, base - ascent],
          [pen + advance, base - ascent],
          [pen + advance, base + descent],
          [pen, base + descent],
        ];
        for (var c = 0; c < 4; c++) {
          var ux = px + corners[c]![0]!,
            uy = py + corners[c]![1]!;
          pts.push(m[0]! * ux + m[2]! * uy + m[4]!, m[1]! * ux + m[3]! * uy + m[5]!);
        }
        subs.push({ closed: true, pts: pts });
      }
      pen += advance + (letter + (code === 32 ? word : 0)) * scaleX;
    }
  }
  if (subs.length === 0 || data.surface.invalid) return;
  if (mode === 'stroke') {
    strokeSubs(ctx, subs);
  } else {
    fillSubs(ctx, subs, 'nonzero');
  }
  void cos;
  void sin;
}

export function matScaleMatrix(sx: number, sy: number, tx: number, ty: number): number[] {
  return [sx, 0, 0, sy, tx, ty];
}

// --- Path2D ---

export interface Path2D {}

export function Path2D(this: Path2D, argument: unknown) {
  if (!(this instanceof Path2D)) throw new TypeError("Failed to construct 'Path2D': use new");
  var pen = new (Pen as unknown as new () => Pen)();
  PATH2D_DATA.set(this, pen);
  if (argument === undefined) return;
  if (argument instanceof Path2D) {
    var source = PATH2D_DATA.get(argument) as Pen;
    for (var i = 0; i < source.subs.length; i++) {
      var sub = source.subs[i]!;
      pen.subs.push({
        closed: sub.closed,
        pts: sub.pts.slice(),
        start: sub.start ? sub.start.slice() : [sub.pts[0]!, sub.pts[1]!],
        startUser: sub.startUser ? sub.startUser.slice() : null,
      });
    }
    return;
  }
  parseSvgPath(pen, String(argument));
}

export function parseSvgPath(pen: Pen, text: string) {
  var index = 0;
  var length = text.length;
  var command: string | null = null;
  var cx = 0,
    cy = 0,
    startX = 0,
    startY = 0;
  var lastControlX = 0,
    lastControlY = 0,
    lastCommand = '';
  function skipSeparators() {
    while (index < length && (/\s/.test(text.charAt(index)) || text.charAt(index) === ',')) index++;
  }
  function readNumber(): number | null {
    skipSeparators();
    var match = /^[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?/.exec(text.slice(index));
    if (match === null) return null;
    index += match[0]!.length;
    return Number(match[0]!);
  }
  function flag(): number | null {
    skipSeparators();
    var ch = text.charAt(index);
    if (ch === '0' || ch === '1') {
      index++;
      return ch === '1' ? 1 : 0;
    }
    return null;
  }
  while (true) {
    skipSeparators();
    if (index >= length) break;
    var ch = text.charAt(index);
    if (/[A-Za-z]/.test(ch)) {
      command = ch;
      index++;
    } else if (command === null) break;
    if (command === 'Z' || command === 'z') {
      pen.closePath();
      cx = startX;
      cy = startY;
      command = null;
      lastCommand = 'Z';
      continue;
    }
    var relative: boolean = command === command.toLowerCase();
    var upper = command.toUpperCase();
    var x: number | null, y: number | null;
    if (upper === 'M') {
      x = readNumber();
      y = readNumber();
      if (y === null) break;
      if (relative) {
        x = (x as number) + cx;
        y += cy;
      }
      pen.moveTo(null, x as number, y);
      cx = x as number;
      cy = y;
      startX = x as number;
      startY = y;
      command = relative ? 'l' : 'L';
      lastCommand = 'M';
    } else if (upper === 'L') {
      x = readNumber();
      y = readNumber();
      if (y === null) break;
      if (relative) {
        x = (x as number) + cx;
        y += cy;
      }
      pen.lineTo(null, x as number, y);
      cx = x as number;
      cy = y;
      lastCommand = 'L';
    } else if (upper === 'H') {
      x = readNumber();
      if (x === null) break;
      if (relative) x += cx;
      pen.lineTo(null, x, cy);
      cx = x;
      lastCommand = 'H';
    } else if (upper === 'V') {
      y = readNumber();
      if (y === null) break;
      if (relative) y += cy;
      pen.lineTo(null, cx, y);
      cy = y;
      lastCommand = 'V';
    } else if (upper === 'C' || upper === 'S') {
      var c1x: number, c1y: number;
      if (upper === 'C') {
        c1x = readNumber() as number;
        c1y = readNumber() as number;
        if (c1y === null) break;
        if (relative) {
          c1x += cx;
          c1y += cy;
        }
      } else {
        if (lastCommand === 'C' || lastCommand === 'S') {
          c1x = 2 * cx - lastControlX;
          c1y = 2 * cy - lastControlY;
        } else {
          c1x = cx;
          c1y = cy;
        }
      }
      var c2x = readNumber() as number,
        c2y = readNumber() as number;
      x = readNumber();
      y = readNumber();
      if (y === null) break;
      if (relative) {
        c2x += cx;
        c2y += cy;
        x = (x as number) + cx;
        y += cy;
      }
      pen.bezierCurveTo(null, c1x, c1y, c2x, c2y, x as number, y);
      lastControlX = c2x;
      lastControlY = c2y;
      cx = x as number;
      cy = y;
      lastCommand = upper;
    } else if (upper === 'Q' || upper === 'T') {
      var qx: number, qy: number;
      if (upper === 'Q') {
        qx = readNumber() as number;
        qy = readNumber() as number;
        if (qy === null) break;
        if (relative) {
          qx += cx;
          qy += cy;
        }
      } else {
        if (lastCommand === 'Q' || lastCommand === 'T') {
          qx = 2 * cx - lastControlX;
          qy = 2 * cy - lastControlY;
        } else {
          qx = cx;
          qy = cy;
        }
      }
      x = readNumber();
      y = readNumber();
      if (y === null) break;
      if (relative) {
        x = (x as number) + cx;
        y += cy;
      }
      pen.quadraticCurveTo(null, qx, qy, x as number, y);
      lastControlX = qx;
      lastControlY = qy;
      cx = x as number;
      cy = y;
      lastCommand = upper;
    } else if (upper === 'A') {
      var rx = readNumber() as number,
        ry = readNumber() as number,
        rotation = readNumber();
      if (rotation === null) break;
      var largeArc = flag(),
        sweep = flag();
      if (sweep === null) break;
      x = readNumber();
      y = readNumber();
      if (y === null) break;
      if (relative) {
        x = (x as number) + cx;
        y += cy;
      }
      svgArcTo(pen, cx, cy, rx, ry, rotation, largeArc === 1, sweep === 1, x as number, y);
      cx = x as number;
      cy = y;
      lastCommand = 'A';
    } else {
      break;
    }
  }
}

export function svgArcTo(
  pen: Pen,
  x1: number,
  y1: number,
  rx: number,
  ry: number,
  rotation: number,
  largeArc: boolean,
  sweep: boolean,
  x2: number,
  y2: number,
) {
  rx = Math.abs(rx);
  ry = Math.abs(ry);
  if (rx === 0 || ry === 0) {
    pen.lineTo(null, x2, y2);
    return;
  }
  var angle = (rotation * Math.PI) / 180;
  var cos = Math.cos(angle),
    sin = Math.sin(angle);
  var dx = (x1 - x2) / 2,
    dy = (y1 - y2) / 2;
  var x1p = cos * dx + sin * dy;
  var y1p = -sin * dx + cos * dy;
  var lambda = (x1p * x1p) / (rx * rx) + (y1p * y1p) / (ry * ry);
  if (lambda > 1) {
    var factor = Math.sqrt(lambda);
    rx *= factor;
    ry *= factor;
  }
  var numerator = rx * rx * ry * ry - rx * rx * y1p * y1p - ry * ry * x1p * x1p;
  var denominator = rx * rx * y1p * y1p + ry * ry * x1p * x1p;
  var coefficient = denominator === 0 ? 0 : Math.sqrt(Math.max(0, numerator / denominator));
  if (largeArc === sweep) coefficient = -coefficient;
  var cxp = (coefficient * rx * y1p) / ry;
  var cyp = (-coefficient * ry * x1p) / rx;
  var centerX = cos * cxp - sin * cyp + (x1 + x2) / 2;
  var centerY = sin * cxp + cos * cyp + (y1 + y2) / 2;
  function angleOf(ux: number, uy: number, vx: number, vy: number) {
    var dot = ux * vx + uy * vy;
    var length = Math.sqrt((ux * ux + uy * uy) * (vx * vx + vy * vy));
    var value = length === 0 ? 1 : Math.max(-1, Math.min(1, dot / length));
    var sign = ux * vy - uy * vx < 0 ? -1 : 1;
    return sign * Math.acos(value);
  }
  var startAngle = angleOf(1, 0, (x1p - cxp) / rx, (y1p - cyp) / ry);
  var sweepAngle = angleOf(
    (x1p - cxp) / rx,
    (y1p - cyp) / ry,
    (-x1p - cxp) / rx,
    (-y1p - cyp) / ry,
  );
  if (!sweep && sweepAngle > 0) sweepAngle -= 2 * Math.PI;
  else if (sweep && sweepAngle < 0) sweepAngle += 2 * Math.PI;
  pen.ellipse(null, centerX, centerY, rx, ry, angle, startAngle, startAngle + sweepAngle, !sweep);
}
