import type { SubPath } from './color-base';
import { Pen, parseRadii } from './effects-pen';

export function installPenRect(): void {
  Pen.prototype.rect = function (
    this: Pen,
    matrix: number[] | null,
    x: number,
    y: number,
    w: number,
    h: number,
  ) {
    x = Number(x);
    y = Number(y);
    w = Number(w);
    h = Number(h);
    if (!isFinite(x) || !isFinite(y) || !isFinite(w) || !isFinite(h)) return;
    this.moveTo(matrix, x, y);
    this.lineTo(matrix, x + w, y);
    this.lineTo(matrix, x + w, y + h);
    this.lineTo(matrix, x, y + h);
    this.closePath();
  };

  Pen.prototype.rectDevice = function (this: Pen, x: number, y: number, w: number, h: number) {
    // Adds a closed rectangle whose points are already in canvas coordinates.
    var sub: SubPath = {
      closed: true,
      pts: [x, y, x + w, y, x + w, y + h, x, y + h],
      start: [x, y],
      startUser: null,
    };
    this.subs.push(sub);
    this.sub = sub;
    this.current = [x, y];
    this.currentUser = null;
  };

  Pen.prototype.roundRect = function (
    this: Pen,
    matrix: number[] | null,
    x: number,
    y: number,
    w: number,
    h: number,
    radii: unknown,
  ) {
    x = Number(x);
    y = Number(y);
    w = Number(w);
    h = Number(h);
    if (!isFinite(x) || !isFinite(y) || !isFinite(w) || !isFinite(h)) return;
    var list = parseRadii(radii);
    for (var i = 0; i < 4; i++) {
      if (!isFinite(list[i]![0]!) || !isFinite(list[i]![1]!)) return;
      if (list[i]![0]! < 0 || list[i]![1]! < 0) {
        throw new RangeError('the radius is negative');
      }
    }
    var tl = list[0]!,
      tr = list[1]!,
      br = list[2]!,
      bl = list[3]!;
    var flip = w < 0 !== h < 0;
    if (w < 0) {
      x += w;
      w = -w;
      var swapX = tl;
      tl = tr;
      tr = swapX;
      swapX = bl;
      bl = br;
      br = swapX;
    }
    if (h < 0) {
      y += h;
      h = -h;
      var swapY = tl;
      tl = bl;
      bl = swapY;
      swapY = tr;
      tr = br;
      br = swapY;
    }
    var factor = 1;
    var sum;
    sum = tl[0]! + tr[0]!;
    if (sum > w && sum > 0) factor = Math.min(factor, w / sum);
    sum = bl[0]! + br[0]!;
    if (sum > w && sum > 0) factor = Math.min(factor, w / sum);
    sum = tl[1]! + bl[1]!;
    if (sum > h && sum > 0) factor = Math.min(factor, h / sum);
    sum = tr[1]! + br[1]!;
    if (sum > h && sum > 0) factor = Math.min(factor, h / sum);
    if (factor < 1) {
      tl = [tl[0]! * factor, tl[1]! * factor];
      tr = [tr[0]! * factor, tr[1]! * factor];
      br = [br[0]! * factor, br[1]! * factor];
      bl = [bl[0]! * factor, bl[1]! * factor];
    }
    this.moveTo(matrix, x + tl[0]!, y);
    this.lineTo(matrix, x + w - tr[0]!, y);
    if (tr[0]! > 0 || tr[1]! > 0) {
      this.ellipse(matrix, x + w - tr[0]!, y + tr[1]!, tr[0]!, tr[1]!, 0, -Math.PI / 2, 0, false);
    }
    this.lineTo(matrix, x + w, y + h - br[1]!);
    if (br[0]! > 0 || br[1]! > 0) {
      this.ellipse(
        matrix,
        x + w - br[0]!,
        y + h - br[1]!,
        br[0]!,
        br[1]!,
        0,
        0,
        Math.PI / 2,
        false,
      );
    }
    this.lineTo(matrix, x + bl[0]!, y + h);
    if (bl[0]! > 0 || bl[1]! > 0) {
      this.ellipse(
        matrix,
        x + bl[0]!,
        y + h - bl[1]!,
        bl[0]!,
        bl[1]!,
        0,
        Math.PI / 2,
        Math.PI,
        false,
      );
    }
    this.lineTo(matrix, x, y + tl[1]!);
    if (tl[0]! > 0 || tl[1]! > 0) {
      this.ellipse(
        matrix,
        x + tl[0]!,
        y + tl[1]!,
        tl[0]!,
        tl[1]!,
        0,
        Math.PI,
        Math.PI * 1.5,
        false,
      );
    }
    this.closePath();
    if (flip && this.sub !== null) {
      // A negative width or height reverses the direction of the path.
      var pts = this.sub.pts;
      var reversed: number[] = [];
      for (var p = pts.length - 2; p >= 0; p -= 2) reversed.push(pts[p]!, pts[p + 1]!);
      this.sub.pts = reversed;
      this.sub.start = [reversed[0]!, reversed[1]!];
      this.current = this.sub.start;
    }
  };
}
