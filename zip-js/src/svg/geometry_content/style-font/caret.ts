import type { Matrix } from './types';
import { buildTextLayout } from './text-layout';

export function invertMatrix(matrix: Matrix): Matrix | null {
  var determinant = matrix.a * matrix.d - matrix.b * matrix.c;
  if (!(Math.abs(determinant) > 1e-12)) return null;
  return {
    a: matrix.d / determinant,
    b: -matrix.b / determinant,
    c: -matrix.c / determinant,
    d: matrix.a / determinant,
    e: (matrix.c * matrix.f - matrix.d * matrix.e) / determinant,
    f: (matrix.b * matrix.e - matrix.a * matrix.f) / determinant,
  };
}
export function caretPositionFromPoint(
  clientX: number,
  clientY: number,
): { offsetNode: Node; offset: number } | null {
  var document_ = globalThis.document;
  if (!document_ || typeof document_.querySelectorAll !== 'function') return null;
  var texts = document_.querySelectorAll('text');
  for (var t = 0; t < texts.length; t++) {
    var textElement = texts[t]!;
    var layout = buildTextLayout(textElement);
    var matrix =
      typeof (textElement as Element & { getScreenCTM(): DOMMatrix | null }).getScreenCTM ===
      'function'
        ? (textElement as Element & { getScreenCTM(): DOMMatrix | null }).getScreenCTM()
        : null;
    var localX = clientX,
      localY = clientY;
    if (matrix !== null && matrix !== undefined) {
      var inverse = invertMatrix(matrix);
      if (inverse === null) continue;
      localX = inverse.a * clientX + inverse.c * clientY + inverse.e;
      localY = inverse.b * clientX + inverse.d * clientY + inverse.f;
    }
    for (var r = 0; r < layout.runs.length; r++) {
      var run = layout.runs[r]!;
      for (var c = 0; c < run.chars.length; c++) {
        var box = run.chars[c]!.box;
        if (
          localX >= box.x &&
          localX <= box.x + box.width &&
          localY >= box.y &&
          localY <= box.y + box.height
        ) {
          return { offsetNode: run.node, offset: c };
        }
      }
    }
  }
  return null;
}
