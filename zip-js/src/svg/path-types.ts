// Shared types and helpers of SVG path geometry.

export interface Point {
  x: number;
  y: number;
}
export interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}
export interface LineSegment {
  type: 'line';
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}
export interface ArcSegment {
  type: 'arc';
  cx: number;
  cy: number;
  rx: number;
  ry: number;
  phi: number;
  cosPhi: number;
  sinPhi: number;
  theta1: number;
  delta: number;
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}
export interface CubicSegment {
  type: 'cubic';
  x0: number;
  y0: number;
  c1x: number;
  c1y: number;
  c2x: number;
  c2y: number;
  x1: number;
  y1: number;
}
export interface QuadSegment {
  type: 'quad';
  x0: number;
  y0: number;
  cx: number;
  cy: number;
  x1: number;
  y1: number;
}
export type Segment = LineSegment | ArcSegment | CubicSegment | QuadSegment;
export interface Subpath {
  points: Point[];
  segments: Segment[];
  closed: boolean;
}
export interface Command {
  type: string;
  values: number[];
}
export interface Geometry {
  box: Box;
  subpaths: Subpath[];
  commands?: Command[];
  point?: Point | null;
}

export const NUMBER = /^[+-]?(?:\d+(?:\.\d+)?|\.\d+)(?:[eE][+-]?\d+)?/;

export function boxOf(x: number, y: number, width: number, height: number): Box {
  return { x: x, y: y, width: width, height: height };
}
