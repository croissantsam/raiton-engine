import { domError } from './canvas-state';
import type { SubPath } from './color-base';
import { appendCubic, appendQuadratic, matApply } from './color-input';
import { Pen } from './effects-pen';
import { appendArc } from './geometry';

export function installPen(): void {
  Pen.prototype.point = function (this: Pen, matrix: number[] | null, x: number, y: number) {
    return matrix ? matApply(matrix, x, y) : [x, y];
  };

  Pen.prototype.newSub = function (this: Pen, device: number[], user: number[] | null) {
    var sub: SubPath = {
      closed: false,
      pts: [device[0]!, device[1]!],
      start: [device[0]!, device[1]!],
      startUser: user ? [user[0]!, user[1]!] : null,
    };
    this.subs.push(sub);
    this.sub = sub;
  };

  Pen.prototype.moveTo = function (this: Pen, matrix: number[] | null, x: number, y: number) {
    x = Number(x);
    y = Number(y);
    if (!isFinite(x) || !isFinite(y)) return;
    var device = this.point(matrix, x, y);
    this.newSub(device, [x, y]);
    this.current = device;
    this.currentUser = [x, y];
  };

  Pen.prototype.lineTo = function (this: Pen, matrix: number[] | null, x: number, y: number) {
    x = Number(x);
    y = Number(y);
    if (!isFinite(x) || !isFinite(y)) return;
    if (this.current === null) {
      this.moveTo(matrix, x, y);
      return;
    }
    if (this.sub === null || this.sub.closed) {
      this.newSub(this.current, this.currentUser);
    }
    var device = this.point(matrix, x, y);
    (this.sub as SubPath).pts.push(device[0]!, device[1]!);
    this.current = device;
    this.currentUser = [x, y];
  };

  Pen.prototype.closePath = function (this: Pen) {
    if (this.sub === null) return;
    this.sub.closed = true;
    this.current = this.sub.start as number[];
    this.currentUser = this.sub.startUser as number[] | null;
  };

  Pen.prototype.bezierCurveTo = function (
    this: Pen,
    matrix: number[] | null,
    c1x: number,
    c1y: number,
    c2x: number,
    c2y: number,
    x: number,
    y: number,
  ) {
    c1x = Number(c1x);
    c1y = Number(c1y);
    c2x = Number(c2x);
    c2y = Number(c2y);
    x = Number(x);
    y = Number(y);
    if (
      !isFinite(c1x) ||
      !isFinite(c1y) ||
      !isFinite(c2x) ||
      !isFinite(c2y) ||
      !isFinite(x) ||
      !isFinite(y)
    )
      return;
    if (this.current === null || this.sub === null) {
      this.moveTo(matrix, c1x, c1y);
    } else if (this.sub.closed) {
      this.newSub(this.current, this.currentUser);
    }
    var from = this.currentUser as number[];
    var end = appendCubic(
      (this.sub as SubPath).pts,
      from[0]!,
      from[1]!,
      c1x,
      c1y,
      c2x,
      c2y,
      x,
      y,
      matrix,
    );
    this.current = end;
    this.currentUser = [x, y];
  };

  Pen.prototype.quadraticCurveTo = function (
    this: Pen,
    matrix: number[] | null,
    cx: number,
    cy: number,
    x: number,
    y: number,
  ) {
    cx = Number(cx);
    cy = Number(cy);
    x = Number(x);
    y = Number(y);
    if (!isFinite(cx) || !isFinite(cy) || !isFinite(x) || !isFinite(y)) return;
    if (this.current === null || this.sub === null) {
      this.moveTo(matrix, cx, cy);
    } else if (this.sub.closed) {
      this.newSub(this.current, this.currentUser);
    }
    var from = this.currentUser as number[];
    var end = appendQuadratic((this.sub as SubPath).pts, from[0]!, from[1]!, cx, cy, x, y, matrix);
    this.current = end;
    this.currentUser = [x, y];
  };

  Pen.prototype.arc = function (
    this: Pen,
    matrix: number[] | null,
    x: number,
    y: number,
    radius: number,
    start: number,
    end: number,
    anticlockwise: boolean,
  ) {
    x = Number(x);
    y = Number(y);
    radius = Number(radius);
    start = Number(start);
    end = Number(end);
    if (!isFinite(x) || !isFinite(y) || !isFinite(radius) || !isFinite(start) || !isFinite(end))
      return;
    if (radius < 0) throw domError('IndexSizeError', 'the radius is negative');
    this.ellipse(matrix, x, y, radius, radius, 0, start, end, anticlockwise);
  };

  Pen.prototype.ellipse = function (
    this: Pen,
    matrix: number[] | null,
    x: number,
    y: number,
    rx: number,
    ry: number,
    rotation: number,
    start: number,
    end: number,
    anticlockwise: boolean,
  ) {
    x = Number(x);
    y = Number(y);
    rx = Number(rx);
    ry = Number(ry);
    rotation = Number(rotation);
    start = Number(start);
    end = Number(end);
    if (
      !isFinite(x) ||
      !isFinite(y) ||
      !isFinite(rx) ||
      !isFinite(ry) ||
      !isFinite(rotation) ||
      !isFinite(start) ||
      !isFinite(end)
    )
      return;
    if (rx < 0 || ry < 0) throw domError('IndexSizeError', 'the radius is negative');
    if (this.current === null || this.sub === null) {
      var arcPoints: number[] = [];
      var first = appendArc(
        arcPoints,
        x,
        y,
        rx,
        ry,
        rotation,
        start,
        end,
        anticlockwise === true,
        matrix,
      );
      if (first === null) return;
      this.newSub(first, null);
      if (arcPoints.length > 0)
        (this.sub as SubPath).pts.push.apply((this.sub as SubPath).pts, arcPoints);
      var endPoint = this.lastPoint(first, arcPoints);
      this.current = endPoint;
      this.currentUser = this.arcEndUser(x, y, rx, ry, rotation, end);
      return;
    }
    if ((this.sub as SubPath).closed) this.newSub(this.current, this.currentUser);
    var points: number[] = [];
    var startPoint = appendArc(
      points,
      x,
      y,
      rx,
      ry,
      rotation,
      start,
      end,
      anticlockwise === true,
      matrix,
    );
    if (startPoint === null) return;
    (this.sub as SubPath).pts.push(startPoint[0]!, startPoint[1]!);
    if (points.length > 0) (this.sub as SubPath).pts.push.apply((this.sub as SubPath).pts, points);
    this.current = this.lastPoint(startPoint, points);
    this.currentUser = this.arcEndUser(x, y, rx, ry, rotation, end);
  };

  Pen.prototype.lastPoint = function (this: Pen, first: number[], rest: number[]) {
    if (rest.length >= 2) return [rest[rest.length - 2]!, rest[rest.length - 1]!];
    return first;
  };

  Pen.prototype.arcEndUser = function (
    this: Pen,
    x: number,
    y: number,
    rx: number,
    ry: number,
    rotation: number,
    end: number,
  ) {
    var cosR = Math.cos(rotation),
      sinR = Math.sin(rotation);
    var ex = rx * Math.cos(end),
      ey = ry * Math.sin(end);
    return [x + ex * cosR - ey * sinR, y + ex * sinR + ey * cosR];
  };

  Pen.prototype.arcTo = function (
    this: Pen,
    matrix: number[] | null,
    x1: number,
    y1: number,
    x2: number,
    y2: number,
    radius: number,
  ) {
    x1 = Number(x1);
    y1 = Number(y1);
    x2 = Number(x2);
    y2 = Number(y2);
    radius = Number(radius);
    if (!isFinite(x1) || !isFinite(y1) || !isFinite(x2) || !isFinite(y2) || !isFinite(radius))
      return;
    if (radius < 0) throw domError('IndexSizeError', 'the radius is negative');
    if (this.current === null || this.currentUser === null) {
      this.moveTo(matrix, x1, y1);
      return;
    }
    var x0 = this.currentUser[0]!,
      y0 = this.currentUser[1]!;
    if ((x0 === x1 && y0 === y1) || (x1 === x2 && y1 === y2)) {
      this.lineTo(matrix, x1, y1);
      return;
    }
    var u1x = x0 - x1,
      u1y = y0 - y1;
    var u2x = x2 - x1,
      u2y = y2 - y1;
    var l1 = Math.sqrt(u1x * u1x + u1y * u1y);
    var l2 = Math.sqrt(u2x * u2x + u2y * u2y);
    if (l1 === 0 || l2 === 0) {
      this.lineTo(matrix, x1, y1);
      return;
    }
    u1x /= l1;
    u1y /= l1;
    u2x /= l2;
    u2y /= l2;
    var cross = u1x * u2y - u1y * u2x;
    var dot = u1x * u2x + u1y * u2y;
    if (Math.abs(cross) < 1e-12 || radius === 0) {
      this.lineTo(matrix, x1, y1);
      return;
    }
    var angle = Math.acos(Math.max(-1, Math.min(1, dot)));
    var tangentDistance = radius / Math.tan(angle / 2);
    var t1x = x1 + u1x * tangentDistance,
      t1y = y1 + u1y * tangentDistance;
    var t2x = x1 + u2x * tangentDistance,
      t2y = y1 + u2y * tangentDistance;
    var bx = u1x + u2x,
      by = u1y + u2y;
    var bl = Math.sqrt(bx * bx + by * by);
    if (bl === 0) {
      this.lineTo(matrix, x1, y1);
      return;
    }
    var centerDistance = radius / Math.sin(angle / 2);
    var cx = x1 + (bx / bl) * centerDistance;
    var cy = y1 + (by / bl) * centerDistance;
    var startAngle = Math.atan2(t1y - cy, t1x - cx);
    var endAngle = Math.atan2(t2y - cy, t2x - cx);
    this.lineTo(matrix, t1x, t1y);
    this.arc(matrix, cx, cy, radius, startAngle, endAngle, cross > 0);
  };
}
