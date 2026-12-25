export interface GeometryPoint {
  x: number;
  y: number;
}
export interface Segment {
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
  theta1: number;
  delta: number;
  phi: number;
  cosPhi?: number;
  sinPhi?: number;
}
export interface PathGeometry {
  commands?: Array<{ type: string; values: number[] }>;
  subpaths?: Array<{
    points?: GeometryPoint[];
    segments?: Segment[];
  }>;
  point?: GeometryPoint | null;
}
export interface SvgNode {
  nodeType: number;
  localName: string;
  textContent: string | null;
  childNodes: ArrayLike<SvgNode> | null | undefined;
  getAttribute(name: string): string | null;
  setAttribute(name: string, value: string): void;
  removeAttribute(name: string): void;
  ownerDocument?: Document | null;
}
export interface SvgGeometryApi {
  geometryPointAt: unknown;
  pathPointAt: unknown;
  geometryTotal: unknown;
  segmentLength: unknown;
  segmentAt: unknown;
  segmentRangeLength: unknown;
  installMethod(
    name: string,
    test: (element: SvgNode) => boolean,
    action: (this: SvgNode, ...args: unknown[]) => unknown,
  ): void;
  shapeGeometry(element: SvgNode): PathGeometry | null;
}
export interface TextChar {
  x: number;
  y: number;
  endX: number;
  endY: number;
  rotation: number;
  length?: number;
  advance?: number;
  run?: { font?: TextFont } | null;
  box: { x: number; y: number; width: number; height: number };
}
export interface TextFont {
  size: number;
  advance: number;
}
