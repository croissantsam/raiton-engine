export interface SvgGeometryApi {
  SVG_NS: string;
  XLINK_NS: string;
  parseNumberText: (text: string | null | undefined, basis?: number) => number | null;
  presentation: (element: unknown, name: string, ...rest: unknown[]) => string | null | undefined;
  unionTwo: (...args: unknown[]) => unknown;
  attributeText?: (element: unknown, name: string) => string | null;
  shapeGeometry?: (element: unknown) => SvgGeometry | null;
  elementTransform?: (element: unknown) => unknown;
  parseCssTransform?: (text: string, box: unknown) => unknown;
  transformGeometry?: (geometry: SvgGeometry, matrix: unknown) => SvgGeometry;
  geometryTotal?: (geometry: unknown) => number;
  segmentLength?: (segment: unknown) => number;
  segmentRangeLength?: (segment: unknown, from: number, to: number) => number;
  segmentAt?: (segment: unknown, t: number) => SvgPoint | null;
}
export interface SvgPoint {
  x: number;
  y: number;
}
export interface PositionState {
  x: number;
  y: number;
}
export interface TextContext {
  font: SvgFont;
  writingMode: string;
  direction: string;
  orientation: string;
}
export interface SvgSegment {
  type?: string;
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}
export interface SvgSubpath {
  points?: SvgPoint[];
  segments?: SvgSegment[];
}
export interface FontSnapshot {
  signature: string;
  snapshot: Record<string, unknown> | null;
}
export interface ComputedDecl {
  getPropertyValue(name: string): string | null | undefined;
}
export interface BoxRect {
  x: number;
  y: number;
  width: number;
  height: number;
}
export interface TextCluster {
  start: number;
  end: number;
  advance: number;
  x?: number | undefined;
  y?: number | undefined;
  endX?: number | undefined;
  endY?: number | undefined;
  rotation?: number | undefined;
  orientationRotation?: number | undefined;
  character?: string | undefined;
  spacing?: number | undefined;
  element?: Element | undefined;
  font?: SvgFont | undefined;
  writingMode?: string | undefined;
  direction?: string | undefined;
  orientation?: string | undefined;
  run?: TextRun | undefined;
  box?: BoxRect | undefined;
  visualStart?: number | undefined;
  visualEnd?: number | undefined;
  visualLeft?: number | undefined;
  char?: string | undefined;
  length?: number | undefined;
}
export interface TextChar {
  char: string;
  x: number;
  y: number;
  endX: number;
  endY: number;
  rotation: number;
  advance: number;
  length: number;
  box: BoxRect;
  run: TextRun;
}
export interface TextRun {
  node: Node;
  text: string;
  element: Element;
  font: SvgFont;
  chars: TextChar[];
  onPath: boolean;
}
export interface PathContext {
  geometry: SvgGeometry | null;
  total: number;
  distance: number;
  advance: number;
  glyphAdvance?: number | undefined;
  advances?: number[] | undefined;
  gap?: number | undefined;
}
export interface HtmlLayoutCache {
  signature: string;
  layout: {
    width: number;
    height: number;
    font: SvgFont;
    cells: Array<{ left: number; width: number } | undefined>;
  };
}
export interface TextLayout {
  root: Element;
  runs: TextRun[];
}
export interface TextLayoutCache {
  signature: string;
  layout: TextLayout;
}
export interface LayoutCounter {
  index: number;
}
export interface FontContext {
  font: SvgFont;
}
export interface SvgGeometry {
  point?: SvgPoint | null | undefined;
  subpaths?: SvgSubpath[] | undefined;
  declaredPathLength?: number | undefined;
}
export interface SvgLatoMetrics {
  advance(character: string): number;
  ligature(piece: string): number | undefined;
  kerning(left: string, right: string): number;
}

export interface SvgFont {
  size: number;
  ahem: boolean;
  lato?: boolean | undefined;
  family?: string | undefined;
  ligatures?: boolean | undefined;
  kerning?: boolean | undefined;
  letterSpacing?: number | undefined;
  wordSpacing?: number | undefined;
  advance?: number | undefined;
}

export interface ImageSize {
  width: number;
  height: number;
  noRatio?: boolean | undefined;
}
export interface Matrix {
  a: number;
  b: number;
  c: number;
  d: number;
  e: number;
  f: number;
}
export interface FetchAnswer extends Array<unknown> {
  1: number;
  4: string;
}
