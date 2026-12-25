// Shared types of the SVG geometry helpers.

export interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}
export type Matrix = [number, number, number, number, number, number];
export interface Point {
  x: number;
  y: number;
}
export interface ShapeItem {
  x: number;
  y: number;
}
export interface PointList {
  numberOfItems: number;
  getItem(index: number): ShapeItem;
}
export interface StyleDeclarationLike {
  getPropertyValue(name: string): string | null | undefined;
}
export interface ViewLike {
  getComputedStyle?: (element: unknown) => StyleDeclarationLike | null;
}
export interface ShapeElement {
  localName?: string;
  nodeType?: number;
  namespaceURI?: string | null;
  parentNode?: ShapeElement | null;
  getAttribute(name: string): string | null;
  points?: PointList;
  ownerDocument?: { defaultView?: ViewLike | null } | null;
}
export interface ShapeGeometry {
  box?: Box | null;
  point?: Point;
  subpaths?: unknown[];
}
export interface TransformScale {
  sx: number;
  sy: number;
  ox: number;
  oy: number;
}
