// Path stroke outline bounds: offset samples for lines, curves and arcs.
import { host as zipHost } from 'zip:host';
(function () {
  'use strict';

  interface StrokePoint {
    x: number;
    y: number;
  }
  interface StrokeSegment {
    type: string;
    x0: number;
    y0: number;
    x1: number;
    y1: number;
    cx: number;
    cy: number;
    c1x: number;
    c1y: number;
    c2x: number;
    c2y: number;
    rx: number;
    ry: number;
    phi: number;
    theta1: number;
    delta: number;
  }
  interface StrokeSubpath {
    segments: StrokeSegment[];
    points: StrokePoint[];
    closed?: boolean;
  }
  interface StrokeGeometry {
    subpaths?: StrokeSubpath[];
  }

  function boxOf(x: number, y: number, width: number, height: number) {
    return { x: x, y: y, width: width, height: height };
  }

  function strokePathBox(
    geometry: StrokeGeometry | null | undefined,
    half: number,
    linecap: string,
  ) {
    if (geometry === null || geometry === undefined || half <= 0) return null;
    var subpaths = geometry.subpaths || [];
    var minX = 0,
      minY = 0,
      maxX = 0,
      maxY = 0,
      has = false;
    var cap = linecap === 'round' || linecap === 'square' ? linecap : 'butt';

    function add(x: number, y: number) {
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
    function addOffset(x: number, y: number, tx: number, ty: number) {
      var len = Math.sqrt(tx * tx + ty * ty);
      if (len < 1e-12) return false;
      var nx = (-ty / len) * half;
      var ny = (tx / len) * half;
      add(x + nx, y + ny);
      add(x - nx, y - ny);
      return true;
    }
    function sampleQuad(seg: StrokeSegment) {
      var n = 32;
      for (var i = 0; i <= n; i++) {
        var t = i / n;
        var u = 1 - t;
        var x = u * u * seg.x0 + 2 * u * t * seg.cx + t * t * seg.x1;
        var y = u * u * seg.y0 + 2 * u * t * seg.cy + t * t * seg.y1;
        var tx = 2 * u * (seg.cx - seg.x0) + 2 * t * (seg.x1 - seg.cx);
        var ty = 2 * u * (seg.cy - seg.y0) + 2 * t * (seg.y1 - seg.cy);
        if (!addOffset(x, y, tx, ty)) add(x, y);
      }
    }
    function sampleCubic(seg: StrokeSegment) {
      var n = 48;
      for (var i = 0; i <= n; i++) {
        var t = i / n;
        var u = 1 - t;
        var x =
          u * u * u * seg.x0 +
          3 * u * u * t * seg.c1x +
          3 * u * t * t * seg.c2x +
          t * t * t * seg.x1;
        var y =
          u * u * u * seg.y0 +
          3 * u * u * t * seg.c1y +
          3 * u * t * t * seg.c2y +
          t * t * t * seg.y1;
        var tx =
          3 * u * u * (seg.c1x - seg.x0) +
          6 * u * t * (seg.c2x - seg.c1x) +
          3 * t * t * (seg.x1 - seg.c2x);
        var ty =
          3 * u * u * (seg.c1y - seg.y0) +
          6 * u * t * (seg.c2y - seg.c1y) +
          3 * t * t * (seg.y1 - seg.c2y);
        if (!addOffset(x, y, tx, ty)) add(x, y);
      }
    }
    function sampleArc(seg: StrokeSegment) {
      var n = 64;
      var cosPhi = Math.cos(seg.phi);
      var sinPhi = Math.sin(seg.phi);
      for (var i = 0; i <= n; i++) {
        var angle = seg.theta1 + (seg.delta * i) / n;
        var cosA = Math.cos(angle);
        var sinA = Math.sin(angle);
        var x = seg.cx + seg.rx * cosA * cosPhi - seg.ry * sinA * sinPhi;
        var y = seg.cy + seg.rx * cosA * sinPhi + seg.ry * sinA * cosPhi;
        var tx = -seg.rx * sinA * cosPhi - seg.ry * cosA * sinPhi;
        var ty = -seg.rx * sinA * sinPhi + seg.ry * cosA * cosPhi;
        if (!addOffset(x, y, tx, ty)) add(x, y);
      }
    }
    function capBox(point: StrokePoint, dx: number, dy: number) {
      if (cap === 'butt') return;
      var len = Math.sqrt(dx * dx + dy * dy);
      if (len < 1e-12) {
        add(point.x - half, point.y - half);
        add(point.x + half, point.y + half);
        return;
      }
      dx /= len;
      dy /= len;
      var nx = -dy;
      var ny = dx;
      if (cap === 'square') {
        var x = point.x + dx * half;
        var y = point.y + dy * half;
        add(x + nx * half, y + ny * half);
        add(x - nx * half, y - ny * half);
        return;
      }
      for (var k = 0; k <= 16; k++) {
        var angle = -Math.PI / 2 + (k * Math.PI) / 16;
        var c = Math.cos(angle);
        var s = Math.sin(angle);
        add(point.x + half * (c * dx + s * nx), point.y + half * (c * dy + s * ny));
      }
    }
    function startDirection(seg: StrokeSegment) {
      if (seg.type === 'line') return [seg.x1 - seg.x0, seg.y1 - seg.y0];
      if (seg.type === 'quad') return [seg.cx - seg.x0, seg.cy - seg.y0];
      if (seg.type === 'cubic') return [seg.c1x - seg.x0, seg.c1y - seg.y0];
      var cosPhi = Math.cos(seg.phi),
        sinPhi = Math.sin(seg.phi);
      var theta = seg.theta1;
      var sign = seg.delta >= 0 ? 1 : -1;
      var tx = -seg.rx * Math.sin(theta) * cosPhi - seg.ry * Math.cos(theta) * sinPhi;
      var ty = -seg.rx * Math.sin(theta) * sinPhi + seg.ry * Math.cos(theta) * cosPhi;
      return [tx * sign, ty * sign];
    }
    function endDirection(seg: StrokeSegment) {
      if (seg.type === 'line') return [seg.x1 - seg.x0, seg.y1 - seg.y0];
      if (seg.type === 'quad') return [seg.x1 - seg.cx, seg.y1 - seg.cy];
      if (seg.type === 'cubic') return [seg.x1 - seg.c2x, seg.y1 - seg.c2y];
      var cosPhi = Math.cos(seg.phi),
        sinPhi = Math.sin(seg.phi);
      var theta = seg.theta1 + seg.delta;
      var sign = seg.delta >= 0 ? 1 : -1;
      var tx = -seg.rx * Math.sin(theta) * cosPhi - seg.ry * Math.cos(theta) * sinPhi;
      var ty = -seg.rx * Math.sin(theta) * sinPhi + seg.ry * Math.cos(theta) * cosPhi;
      return [tx * sign, ty * sign];
    }

    for (var s = 0; s < subpaths.length; s++) {
      var subpath = subpaths[s]!;
      var segments = subpath.segments;
      if (segments.length === 0) continue;
      for (var index = 0; index < segments.length; index++) {
        var seg = segments[index]!;
        if (seg.type === 'line') {
          var lx = seg.x1 - seg.x0,
            ly = seg.y1 - seg.y0;
          if (Math.sqrt(lx * lx + ly * ly) < 1e-12) {
            if (cap !== 'butt') {
              add(seg.x0 - half, seg.y0 - half);
              add(seg.x0 + half, seg.y0 + half);
            }
          } else {
            addOffset(seg.x0, seg.y0, lx, ly);
            addOffset(seg.x1, seg.y1, lx, ly);
          }
        } else if (seg.type === 'quad') {
          sampleQuad(seg);
        } else if (seg.type === 'cubic') {
          sampleCubic(seg);
        } else if (seg.type === 'arc') {
          sampleArc(seg);
        }
      }
      if (!subpath.closed) {
        var firstPoint = subpath.points[0]!;
        var lastPoint = subpath.points[subpath.points.length - 1]!;
        var firstDir = startDirection(segments[0]!);
        if (cap !== 'butt') capBox(firstPoint, -firstDir[0]!, -firstDir[1]!);
        var lastDir = endDirection(segments[segments.length - 1]!);
        if (cap !== 'butt') capBox(lastPoint, lastDir[0]!, lastDir[1]!);
      }
    }
    if (!has) return null;
    return boxOf(minX, minY, maxX - minX, maxY - minY);
  }

  (
    zipHost as unknown as {
      __zipSvgStrokePathBox: (
        geometry: StrokeGeometry | null | undefined,
        half: number,
        linecap: string,
      ) => { x: number; y: number; width: number; height: number } | null;
    }
  ).__zipSvgStrokePathBox = strokePathBox;
})();
