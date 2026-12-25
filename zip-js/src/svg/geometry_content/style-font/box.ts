import type { BoxRect, Matrix } from './types';

export function transformPoint(matrix: Matrix, x: number, y: number): { x: number; y: number } {
  return {
    x: matrix.a * x + matrix.c * y + matrix.e,
    y: matrix.b * x + matrix.d * y + matrix.f,
  };
}
export function boxToClient(element: Element, box: BoxRect): BoxRect {
  var matrix =
    typeof (element as Element & { getScreenCTM(): DOMMatrix | null }).getScreenCTM === 'function'
      ? (element as Element & { getScreenCTM(): DOMMatrix | null }).getScreenCTM()
      : null;
  if (matrix === null || matrix === undefined) return box;
  var points = [
    [box.x, box.y],
    [box.x + box.width, box.y],
    [box.x, box.y + box.height],
    [box.x + box.width, box.y + box.height],
  ];
  var minX = Infinity,
    minY = Infinity,
    maxX = -Infinity,
    maxY = -Infinity;
  for (var index = 0; index < points.length; index++) {
    var point = transformPoint(matrix, points[index]![0]!, points[index]![1]!);
    if (point.x < minX) minX = point.x;
    if (point.x > maxX) maxX = point.x;
    if (point.y < minY) minY = point.y;
    if (point.y > maxY) maxY = point.y;
  }
  return { x: minX, y: minY, width: maxX - minX, height: maxY - minY };
}
