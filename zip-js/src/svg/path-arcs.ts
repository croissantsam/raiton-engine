// Cubic approximation of SVG path arc segments.

import type { ArcSegment, Point } from './path-types';
import { arcSegmentTop } from './path-format';

export function arcCubics(
  x1: number,
  y1: number,
  rawRx: number,
  rawRy: number,
  rotation: number,
  large: boolean,
  sweep: boolean,
  x2: number,
  y2: number,
) {
  var arc = arcSegmentTop(x1, y1, rawRx, rawRy, rotation, large, sweep, x2, y2);
  if (arc === null) return [];
  if (arc.type !== 'arc') return [{ type: 'line', x1: x2, y1: y2 }];
  var count = Math.max(1, Math.ceil(Math.abs(arc.delta) / (Math.PI / 2)));
  var step = arc.delta / count;
  var result: Array<Record<string, number | string>> = [];
  function point(angle: number): Point {
    var cosA = Math.cos(angle),
      sinA = Math.sin(angle);
    return {
      x:
        (arc as ArcSegment).cx +
        (arc as ArcSegment).rx * cosA * (arc as ArcSegment).cosPhi -
        (arc as ArcSegment).ry * sinA * (arc as ArcSegment).sinPhi,
      y:
        (arc as ArcSegment).cy +
        (arc as ArcSegment).rx * cosA * (arc as ArcSegment).sinPhi +
        (arc as ArcSegment).ry * sinA * (arc as ArcSegment).cosPhi,
    };
  }
  function derivative(angle: number): Point {
    var cosA = Math.cos(angle),
      sinA = Math.sin(angle);
    return {
      x:
        -(arc as ArcSegment).rx * sinA * (arc as ArcSegment).cosPhi -
        (arc as ArcSegment).ry * cosA * (arc as ArcSegment).sinPhi,
      y:
        -(arc as ArcSegment).rx * sinA * (arc as ArcSegment).sinPhi +
        (arc as ArcSegment).ry * cosA * (arc as ArcSegment).cosPhi,
    };
  }
  for (var index = 0; index < count; index++) {
    var a0 = arc.theta1 + step * index;
    var a1 = a0 + step;
    var p0 = point(a0),
      p1 = point(a1);
    var d0 = derivative(a0),
      d1 = derivative(a1);
    var k = (4 / 3) * Math.tan(step / 4);
    result.push({
      type: 'cubic',
      c1x: p0.x + k * d0.x,
      c1y: p0.y + k * d0.y,
      c2x: p1.x - k * d1.x,
      c2y: p1.y - k * d1.y,
      x1: p1.x,
      y1: p1.y,
    });
  }
  return result;
}
