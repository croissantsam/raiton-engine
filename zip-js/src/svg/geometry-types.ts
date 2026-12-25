// Shared types of the SVG geometry marker and hit-test modules.

export interface Point {
  x: number;
  y: number;
}
export type Matrix = [number, number, number, number, number, number];
export interface SvgElement {
  namespaceURI: string | null;
  localName: string;
  children: SvgElement[] | null | undefined;
  getAttribute(name: string): string | null;
}
export interface ShapeSegment {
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
  cosPhi: number;
  sinPhi: number;
}
export interface ShapeSubpath {
  segments: ShapeSegment[];
  points: Point[];
  closed?: boolean;
}
export interface ShapeGeometry {
  subpaths?: ShapeSubpath[];
}
export interface SegmentCopy {
  type: string;
  x0?: number;
  y0?: number;
  x1?: number;
  y1?: number;
  cx?: number;
  cy?: number;
  c1x?: number;
  c1y?: number;
  c2x?: number;
  c2y?: number;
}
export interface SvgBox {
  x: number;
  y: number;
  width: number;
  height: number;
}
export interface BBoxOptions {
  fill?: boolean;
  stroke?: boolean;
  markers?: boolean;
  clipped?: boolean;
}
export interface ComputeOptions {
  fill: boolean;
  stroke: boolean;
  markers: boolean;
  clipped: boolean;
}
export interface Env {
  useDepth: number;
}
export interface SvgGeometryApi {
  SVG_NS: string;
  NUMBER: RegExp;
  boxOf: (x: number, y: number, width: number, height: number) => SvgBox;
  parseNumberText: (text: unknown) => number | null;
  attrLength: (element: unknown, name: string, fallback: number) => number;
  presentation: (element: unknown, name: string) => unknown;
  isDisplayNone: (element: unknown) => boolean;
  unionTwo: (a: SvgBox | null | undefined, b: SvgBox | null | undefined) => SvgBox | null;
  translateBox: (box: SvgBox, x: number, y: number) => SvgBox | null;
  transformBox: (box: SvgBox, matrix: Matrix) => SvgBox;
  elementTransform: (element: unknown) => Matrix | null;
  shapeGeometry: (element: unknown) => ShapeGeometry | null;
  shapeFillBox: (element: unknown) => SvgBox | null;
  imageBox: (element: unknown) => SvgBox | null;
  foreignObjectBox: (element: unknown) => SvgBox | null;
  shapeStrokeBox: (element: unknown, fillBox?: unknown) => SvgBox | null;
  parseNumbers: (text: unknown) => number[];
  parseUrlId: (value: unknown) => string | null;
  findByPrefix: (href: string) => string | null;
  hrefOf: (element: unknown) => string;
  findById: (element: unknown, id: string) => SvgElement | null | undefined;
  applyClipping: (element: unknown, ...args: unknown[]) => SvgBox | null;
  transformGeometry: (geometry: ShapeGeometry, matrix: Matrix) => ShapeGeometry;
}
