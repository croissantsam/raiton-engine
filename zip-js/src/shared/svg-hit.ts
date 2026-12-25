// Shared hooks for SVG hit testing used by `Document.elementFromPoint`.
//
// The SVG fill hit-test module registers the hooks when its entry runs. The
// document module calls them when the page asks for a point. The hooks are
// per realm because the engine module registry is per realm.

export type SvgHitTest = (doc: Document, x: number, y: number) => Element | Document | null;
export type SvgHitTestAll = (doc: Document, x: number, y: number) => Array<Element | Document>;

let single: SvgHitTest | null = null;
let all: SvgHitTestAll | null = null;

/** Registers the SVG hit-test hooks of this realm. */
export function setSvgHitHooks(nextSingle: SvgHitTest, nextAll: SvgHitTestAll): void {
  single = nextSingle;
  all = nextAll;
}

/** Returns the topmost element at a point, or null when no hook is set. */
export function svgElementFromPoint(
  doc: Document,
  x: number,
  y: number,
): Element | Document | null {
  return single === null ? null : single(doc, x, y);
}

/** Returns every element at a point, or an empty list when no hook is set. */
export function svgElementsFromPoint(
  doc: Document,
  x: number,
  y: number,
): Array<Element | Document> {
  return all === null ? [] : all(doc, x, y);
}
