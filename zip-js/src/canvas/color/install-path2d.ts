import { PATH2D_DATA } from './canvas-state';
import { Pen, transformSubs } from './effects-pen';
import { Path2D } from './text-path';

export function installPath2d(): void {
  Path2D.prototype.moveTo = function (this: Path2D, x: number, y: number) {
    (PATH2D_DATA.get(this) as Pen).moveTo(null, x, y);
  };

  Path2D.prototype.lineTo = function (this: Path2D, x: number, y: number) {
    (PATH2D_DATA.get(this) as Pen).lineTo(null, x, y);
  };

  Path2D.prototype.closePath = function (this: Path2D) {
    (PATH2D_DATA.get(this) as Pen).closePath();
  };

  Path2D.prototype.quadraticCurveTo = function (
    this: Path2D,
    cx: number,
    cy: number,
    x: number,
    y: number,
  ) {
    (PATH2D_DATA.get(this) as Pen).quadraticCurveTo(null, cx, cy, x, y);
  };

  Path2D.prototype.bezierCurveTo = function (
    this: Path2D,
    c1x: number,
    c1y: number,
    c2x: number,
    c2y: number,
    x: number,
    y: number,
  ) {
    (PATH2D_DATA.get(this) as Pen).bezierCurveTo(null, c1x, c1y, c2x, c2y, x, y);
  };

  Path2D.prototype.arc = function (
    this: Path2D,
    x: number,
    y: number,
    radius: number,
    start: number,
    end: number,
    anticlockwise: unknown,
  ) {
    (PATH2D_DATA.get(this) as Pen).arc(null, x, y, radius, start, end, anticlockwise === true);
  };

  Path2D.prototype.arcTo = function (
    this: Path2D,
    x1: number,
    y1: number,
    x2: number,
    y2: number,
    radius: number,
  ) {
    (PATH2D_DATA.get(this) as Pen).arcTo(null, x1, y1, x2, y2, radius);
  };

  Path2D.prototype.ellipse = function (
    this: Path2D,
    x: number,
    y: number,
    rx: number,
    ry: number,
    rotation: number,
    start: number,
    end: number,
    anticlockwise: unknown,
  ) {
    (PATH2D_DATA.get(this) as Pen).ellipse(
      null,
      x,
      y,
      rx,
      ry,
      rotation,
      start,
      end,
      anticlockwise === true,
    );
  };

  Path2D.prototype.rect = function (this: Path2D, x: number, y: number, w: number, h: number) {
    (PATH2D_DATA.get(this) as Pen).rect(null, x, y, w, h);
  };

  Path2D.prototype.roundRect = function (
    this: Path2D,
    x: number,
    y: number,
    w: number,
    h: number,
    radii: unknown,
  ) {
    (PATH2D_DATA.get(this) as Pen).roundRect(null, x, y, w, h, radii);
  };

  Path2D.prototype.addPath = function (this: Path2D, path: unknown, transform: unknown) {
    var target = PATH2D_DATA.get(this) as Pen;
    var source = PATH2D_DATA.get(path as object) as Pen | undefined;
    if (source === undefined) throw new TypeError('the path is not a Path2D');
    var matrix = null;
    if (transform !== undefined && transform !== null) {
      matrix = [
        Number((transform as { a?: unknown }).a),
        Number((transform as { b?: unknown }).b),
        Number((transform as { c?: unknown }).c),
        Number((transform as { d?: unknown }).d),
        Number((transform as { e?: unknown }).e),
        Number((transform as { f?: unknown }).f),
      ];
      for (var i = 0; i < 6; i++) if (!isFinite(matrix[i]!)) return;
    }
    var subs = transformSubs(source.subs, matrix);
    for (var s = 0; s < subs.length; s++) {
      target.subs.push({
        closed: subs[s]!.closed,
        pts: subs[s]!.pts.slice(),
        start: [subs[s]!.pts[0]!, subs[s]!.pts[1]!],
        startUser: null,
      });
    }
  };
}
