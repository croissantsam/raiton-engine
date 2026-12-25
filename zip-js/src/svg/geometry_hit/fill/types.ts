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
export type Matrix = [number, number, number, number, number, number];
export interface HitElement extends Element {
  getBBox?: () => Box | null;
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
  cosPhi: number;
  sinPhi: number;
}
export interface Subpath {
  segments?: Segment[];
  points?: Point[];
  closed?: boolean;
}
export interface ShapeGeometry {
  subpaths?: Subpath[];
  box?: Box;
}
export type SvgGeometryAPI = {
  SVG_NS: string;
  presentation: (element: unknown, name: string) => string | null | undefined;
  styleValue: (element: unknown, name: string) => string | null | undefined;
  isDisplayNone: (element: unknown) => boolean;
  screenMatrixFor: (element: unknown, boxes: unknown) => Matrix | null | undefined;
  elementTransform: (element: unknown) => Matrix | null | undefined;
  shapeGeometry: (element: unknown) => ShapeGeometry | null;
  parseUrlId: (value: unknown) => string | null | undefined;
  findById: (element: unknown, id: string | null | undefined) => Element | null | undefined;
  layoutBoxes: (root: unknown) => Map<Element, Box>;
  pointInStrokeArea: (element: unknown, local: unknown) => boolean;
  installMethod: (name: string, covered: Function, fn: Function) => void;
  hitSupported?: Function;
  hitProperty?: Function;
  hitReadPoint?: Function;
  hitPointSegmentDistanceSquared?: Function;
};
