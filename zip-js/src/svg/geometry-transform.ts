// Applying an affine matrix to SVG shape geometry.

import type { Matrix, Point, SegmentCopy, ShapeGeometry } from './geometry-types';

function pointMatrix(matrix: Matrix, x: number, y: number): Point {
  return {
    x: matrix[0] * x + matrix[2] * y + matrix[4],
    y: matrix[1] * x + matrix[3] * y + matrix[5],
  };
}
export function transformGeometry(geometry: ShapeGeometry, matrix: Matrix): ShapeGeometry {
  var subpaths = geometry.subpaths || [];
  var out: Array<{ points: Point[]; segments: SegmentCopy[]; closed: boolean | undefined }> = [];
  for (var s = 0; s < subpaths.length; s++) {
    var sub = subpaths[s]!;
    var next = { points: [] as Point[], segments: [] as SegmentCopy[], closed: sub.closed };
    for (var i = 0; i < sub.segments.length; i++) {
      var seg = sub.segments[i]!;
      var copy: SegmentCopy = { type: seg.type };
      if (seg.type === 'line') {
        var p0 = pointMatrix(matrix, seg.x0, seg.y0);
        var p1 = pointMatrix(matrix, seg.x1, seg.y1);
        copy.x0 = p0.x;
        copy.y0 = p0.y;
        copy.x1 = p1.x;
        copy.y1 = p1.y;
      } else if (seg.type === 'arc') {
        var start = { x: seg.x0, y: seg.y0 },
          end = { x: seg.x1, y: seg.y1 };
        var a0 = pointMatrix(matrix, start.x, start.y);
        var a1 = pointMatrix(matrix, end.x, end.y);
        copy.type = 'line';
        copy.x0 = a0.x;
        copy.y0 = a0.y;
        copy.x1 = a1.x;
        copy.y1 = a1.y;
      } else if (seg.type === 'quad') {
        var q0 = pointMatrix(matrix, seg.x0, seg.y0);
        var q1 = pointMatrix(matrix, seg.cx, seg.cy);
        var q2 = pointMatrix(matrix, seg.x1, seg.y1);
        copy.x0 = q0.x;
        copy.y0 = q0.y;
        copy.cx = q1.x;
        copy.cy = q1.y;
        copy.x1 = q2.x;
        copy.y1 = q2.y;
      } else {
        var c0 = pointMatrix(matrix, seg.x0, seg.y0);
        var c1 = pointMatrix(matrix, seg.c1x, seg.c1y);
        var c2 = pointMatrix(matrix, seg.c2x, seg.c2y);
        var c3 = pointMatrix(matrix, seg.x1, seg.y1);
        copy.x0 = c0.x;
        copy.y0 = c0.y;
        copy.c1x = c1.x;
        copy.c1y = c1.y;
        copy.c2x = c2.x;
        copy.c2y = c2.y;
        copy.x1 = c3.x;
        copy.y1 = c3.y;
      }
      next.segments.push(copy);
    }
    out.push(next);
  }
  return { subpaths: out } as unknown as ShapeGeometry;
}
