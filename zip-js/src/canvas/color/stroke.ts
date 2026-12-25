import type { SubPath } from './color-base';
import { TWO_PI, matScale, pointDistance } from './color-input';
import { transformSubs } from './effects-pen';
import { rasterizeInto } from './geometry';

export function circlePolygon(
  cx: number,
  cy: number,
  radius: number,
  extraScale?: number,
): SubPath {
  var scale = extraScale === undefined ? 1 : extraScale;
  var steps = Math.max(12, Math.min(180, Math.ceil(radius * scale * 4)));
  var pts: number[] = [];
  for (var i = 0; i < steps; i++) {
    var angle = (i * TWO_PI) / steps;
    pts.push(cx + Math.cos(angle) * radius, cy + Math.sin(angle) * radius);
  }
  return { closed: true, pts: pts };
}

export function rectPolygon(
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  x3: number,
  y3: number,
): SubPath {
  return { closed: true, pts: [x0, y0, x1, y1, x2, y2, x3, y3] };
}

// Transforms one stroke piece into canvas coordinates and adds it.
export function stampPiece(
  piece: SubPath[],
  matrix: number[] | null,
  coverage: Float32Array,
  width: number,
  height: number,
) {
  var subs = matrix ? transformSubs(piece, matrix) : piece;
  rasterizeInto(subs, 'nonzero', coverage, width, height, 'add');
}

// Rasterizes a stroke of the subpaths into a coverage buffer. The subpaths are
// in user coordinates and the pen shape is mapped by `matrix`.
export function rasterizeStroke(
  subs: SubPath[],
  lineWidth: number,
  cap: string,
  join: string,
  miterLimit: number,
  matrix: number[] | null,
  coverage: Float32Array,
  width: number,
  height: number,
) {
  if (!(lineWidth > 0)) return;
  var half = lineWidth / 2;
  var deviceScale = matrix ? matScale(matrix) : 1;
  var piece: SubPath[] = [null as unknown as SubPath];
  for (var i = 0; i < subs.length; i++) {
    var sub = subs[i]!;
    var pts = sub.pts;
    var count = pts.length / 2;
    if (count === 0) continue;
    // Drop repeated points so a zero-length segment adds no direction.
    var clean: number[] = [];
    for (var p = 0; p < count; p++) {
      var x = pts[p * 2]!,
        y = pts[p * 2 + 1]!;
      var n = clean.length;
      if (n >= 2 && clean[n - 2]! === x && clean[n - 1]! === y) continue;
      clean.push(x, y);
    }
    var total = clean.length / 2;
    if (total < 2) continue;
    var closed = sub.closed;
    if (
      closed &&
      total > 2 &&
      clean[0]! === clean[(total - 1) * 2]! &&
      clean[1]! === clean[(total - 1) * 2 + 1]!
    ) {
      clean.length -= 2;
      total -= 1;
    }
    var segments = closed ? total : total - 1;
    for (var s = 0; s < segments; s++) {
      var ax = clean[s * 2]!,
        ay = clean[s * 2 + 1]!;
      var bx = clean[((s + 1) % total) * 2]!,
        by = clean[((s + 1) % total) * 2 + 1]!;
      var dx = bx - ax,
        dy = by - ay;
      var length = Math.sqrt(dx * dx + dy * dy);
      if (length === 0) continue;
      var ux = dx / length,
        uy = dy / length;
      var nx = -uy * half,
        ny = ux * half;
      piece[0] = rectPolygon(
        ax + nx,
        ay + ny,
        bx + nx,
        by + ny,
        bx - nx,
        by - ny,
        ax - nx,
        ay - ny,
      );
      stampPiece(piece, matrix, coverage, width, height);
    }
    var joinStart = closed ? 0 : 1;
    var joinEnd = closed ? total : total - 1;
    for (var j = joinStart; j < joinEnd; j++) {
      var ix = clean[((j - 1 + total) % total) * 2]!,
        iy = clean[((j - 1 + total) % total) * 2 + 1]!;
      var vx = clean[j * 2]!,
        vy = clean[j * 2 + 1]!;
      var wx = clean[((j + 1) % total) * 2]!,
        wy = clean[((j + 1) % total) * 2 + 1]!;
      addJoin(
        piece,
        matrix,
        deviceScale,
        coverage,
        width,
        height,
        ix,
        iy,
        vx,
        vy,
        wx,
        wy,
        half,
        join,
        miterLimit,
      );
    }
    if (!closed) {
      var sx = clean[0]!,
        sy = clean[1]!;
      var sdx = clean[2]! - sx,
        sdy = clean[3]! - sy;
      var sl = Math.sqrt(sdx * sdx + sdy * sdy);
      // The start cap extends behind the first point, against the line.
      if (sl > 0)
        addCap(
          piece,
          matrix,
          deviceScale,
          coverage,
          width,
          height,
          sx,
          sy,
          -sdx / sl,
          -sdy / sl,
          half,
          cap,
        );
      var ex = clean[(total - 1) * 2]!,
        ey = clean[(total - 1) * 2 + 1]!;
      var edx = ex - clean[(total - 2) * 2]!,
        edy = ey - clean[(total - 2) * 2 + 1]!;
      var el = Math.sqrt(edx * edx + edy * edy);
      if (el > 0)
        addCap(
          piece,
          matrix,
          deviceScale,
          coverage,
          width,
          height,
          ex,
          ey,
          edx / el,
          edy / el,
          half,
          cap,
        );
    }
  }
}

export function addJoin(
  piece: SubPath[],
  matrix: number[] | null,
  deviceScale: number,
  coverage: Float32Array,
  width: number,
  height: number,
  ax: number,
  ay: number,
  bx: number,
  by: number,
  cx: number,
  cy: number,
  half: number,
  join: string,
  miterLimit: number,
) {
  var u1x = bx - ax,
    u1y = by - ay;
  var u2x = cx - bx,
    u2y = cy - by;
  var l1 = Math.sqrt(u1x * u1x + u1y * u1y);
  var l2 = Math.sqrt(u2x * u2x + u2y * u2y);
  if (l1 === 0 || l2 === 0) return;
  u1x /= l1;
  u1y /= l1;
  u2x /= l2;
  u2y /= l2;
  var cross = u1x * u2y - u1y * u2x;
  if (Math.abs(cross) < 1e-9) {
    // A 180-degree reversal only draws a join when the join is round.
    var dot = u1x * u2x + u1y * u2y;
    if (dot < 0 && join === 'round') {
      piece[0] = circlePolygon(bx, by, half, deviceScale);
      stampPiece(piece, matrix, coverage, width, height);
    }
    return;
  }
  var side = cross > 0 ? -1 : 1;
  var nx1 = -u1y * side * half,
    ny1 = u1x * side * half;
  var nx2 = -u2y * side * half,
    ny2 = u2x * side * half;
  if (join === 'round') {
    piece[0] = circlePolygon(bx, by, half, deviceScale);
    stampPiece(piece, matrix, coverage, width, height);
    return;
  }
  var ox1 = bx + nx1,
    oy1 = by + ny1;
  var ox2 = bx + nx2,
    oy2 = by + ny2;
  if (join === 'miter') {
    var t = ((ox2 - ox1) * u2y - (oy2 - oy1) * u2x) / cross;
    var mx = ox1 + u1x * t,
      my = oy1 + u1y * t;
    var miterLength = pointDistance(mx, my, bx, by);
    if (miterLength <= miterLimit * half) {
      piece[0] = rectPolygon(bx, by, ox1, oy1, mx, my, ox2, oy2);
      stampPiece(piece, matrix, coverage, width, height);
      return;
    }
  }
  piece[0] = rectPolygon(bx, by, ox1, oy1, ox2, oy2, ox2, oy2);
  stampPiece(piece, matrix, coverage, width, height);
}

export function addCap(
  piece: SubPath[],
  matrix: number[] | null,
  deviceScale: number,
  coverage: Float32Array,
  width: number,
  height: number,
  x: number,
  y: number,
  ux: number,
  uy: number,
  half: number,
  cap: string,
) {
  if (cap === 'round') {
    piece[0] = circlePolygon(x, y, half, deviceScale);
    stampPiece(piece, matrix, coverage, width, height);
    return;
  }
  if (cap !== 'square') return;
  var nx = -uy * half,
    ny = ux * half;
  var ex = ux * half,
    ey = uy * half;
  piece[0] = rectPolygon(
    x + nx,
    y + ny,
    x + ex + nx,
    y + ey + ny,
    x + ex - nx,
    y + ey - ny,
    x - nx,
    y - ny,
  );
  stampPiece(piece, matrix, coverage, width, height);
}

// --- Compositing ---

export function blendChannel(mode: string, cb: number, cs: number): number {
  switch (mode) {
    case 'multiply':
      return cb * cs;
    case 'screen':
      return cb + cs - cb * cs;
    case 'overlay':
      return cb <= 0.5 ? 2 * cb * cs : 1 - 2 * (1 - cb) * (1 - cs);
    case 'darken':
      return Math.min(cb, cs);
    case 'lighten':
      return Math.max(cb, cs);
    case 'color-dodge':
      return cb === 0 ? 0 : cs >= 1 ? 1 : Math.min(1, cb / (1 - cs));
    case 'color-burn':
      return cb === 1 ? 1 : cs <= 0 ? 0 : 1 - Math.min(1, (1 - cb) / cs);
    case 'hard-light':
      return cs <= 0.5 ? 2 * cb * cs : 1 - 2 * (1 - cb) * (1 - cs);
    case 'soft-light':
      if (cs <= 0.5) return cb - (1 - 2 * cs) * cb * (1 - cb);
      return cb + (2 * cs - 1) * (cb <= 0.25 ? ((16 * cb - 12) * cb + 4) * cb : Math.sqrt(cb) - cb);
    case 'difference':
      return Math.abs(cb - cs);
    case 'exclusion':
      return cb + cs - 2 * cb * cs;
    default:
      return cs;
  }
}

export var BLEND_MODES = {
  multiply: true,
  screen: true,
  overlay: true,
  darken: true,
  lighten: true,
  'color-dodge': true,
  'color-burn': true,
  'hard-light': true,
  'soft-light': true,
  difference: true,
  exclusion: true,
  hue: true,
  saturation: true,
  color: true,
  luminosity: true,
};
