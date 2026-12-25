// Shared types of the SVG layout box helpers.

export interface SideValues {
  top: number;
  right: number;
  bottom: number;
  left: number;
}
export interface SvgLayoutBox {
  kind: string;
  element: TreeNode | null;
  x: number;
  y: number;
  width: number;
  height: number;
  contentX: number;
  contentY: number;
  contentWidth: number;
  contentHeight: number;
  margin: SideValues;
  padding: SideValues;
  border: SideValues;
  paddingBox?: { x: number; y: number; width: number; height: number };
}
export interface SvgGeometryAPI {
  SVG_NS: string;
  parseNumberText: (text: string, basis?: number) => number | null;
  presentation: (element: unknown, name: string) => unknown;
  parseCssTransform: (
    text: string,
    box: unknown,
  ) => number[] | { a: number; b: number; c: number; d: number; e: number; f: number } | null;
  parseTransform: (text: string) => number[] | null;
  styleValue: (element: unknown, name: string) => string;
  parseCssLength: unknown;
  layoutBoxes: unknown;
  viewportRect: unknown;
  elementClientRect: unknown;
}
export interface ViewportSize {
  x: number;
  y: number;
  width: number;
  height: number;
}
export interface LineState {
  cursor: number;
  ascent: number;
  descent: number;
  items: TreeNode[];
}
export interface TreeNode {
  nodeType: number;
  localName: string;
  namespaceURI: string | null;
  textContent: string | null;
  data: string;
  ownerDocument: Document | null;
  parentNode: TreeNode | null;
  childNodes: ArrayLike<TreeNode> & { length: number };
  firstChild: TreeNode | null;
  nextSibling: TreeNode | null;
  shadowRoot: TreeNode | null;
  contentDocument?: (TreeNode & { documentElement?: TreeNode | null }) | null;
  isConnected?: boolean;
  style?: Record<string, string>;
  getBBox?(options?: unknown): { x: number; y: number; width: number; height: number } | null;
  getScreenCTM?(): { a: number; b: number; c: number; d: number; e: number; f: number } | null;
  getBoundingClientRect?(): {
    x: number;
    y: number;
    width: number;
    height: number;
    top: number;
    left: number;
    right: number;
    bottom: number;
  };
  offsetParent?: TreeNode | null;
  clientLeft?: number;
  clientTop?: number;
  parentElement?: TreeNode | null;
  querySelectorAll?(selector: string): ArrayLike<TreeNode>;
  documentElement?: TreeNode | null;
  children?: ArrayLike<TreeNode> & { length: number };
  getAttribute(name: string): string | null;
  hasAttribute(name: string): boolean;
  getAttributeNames?(): string[];
  assignedNodes(options?: { flatten?: boolean }): TreeNode[];
  matches(selector: string): boolean;
}
export type Matrix =
  | number[]
  | { a: number; b: number; c: number; d: number; e: number; f: number };
export interface MathFontConstants {
  axisHeight: number;
  fractionRuleThickness: number;
  fractionNumeratorGapMin: number;
  fractionDenominatorGapMin: number;
  fractionNumeratorDisplayStyleGapMin: number;
  fractionDenominatorDisplayStyleGapMin: number;
  fractionNumeratorShiftUp: number;
  fractionNumeratorDisplayStyleShiftUp: number;
  fractionDenominatorShiftDown: number;
  fractionDenominatorDisplayStyleShiftDown: number;
  stackTopShiftUp: number;
  stackTopDisplayStyleShiftUp: number;
  stackBottomShiftDown: number;
  stackBottomDisplayStyleShiftDown: number;
  stackGapMin: number;
  stackDisplayStyleGapMin: number;
  displayOperatorMinHeight: number;
  subscriptShiftDown: number;
  superscriptShiftUp: number;
  superscriptShiftUpCramped: number;
  subSuperscriptGapMin: number;
  superscriptBottomMin: number;
  subscriptTopMax: number;
  upperLimitGapMin: number;
  upperLimitBaselineRiseMin: number;
  lowerLimitGapMin: number;
  lowerLimitBaselineDropMin: number;
}
export interface MathRow {
  element: TreeNode;
  cells: MathLayoutNode[];
  ascent: number;
  descent: number;
}
export interface MathSides {
  top: number;
  right: number;
  bottom: number;
  left: number;
}
export interface MathLayoutNode {
  element: TreeNode | null;
  width: number;
  ascent: number;
  descent: number;
  children: Array<{ node: MathLayoutNode; dx: number; dy: number }>;
  hidden?: boolean;
  lspace?: number;
  rspace?: number;
  text?: string;
  centerChildren?: boolean;
  innerAscent?: number;
  innerDescent?: number;
  innerWidth?: number;
  insetLeft?: number;
  margin?: MathSides;
  padding?: MathSides;
  border?: MathSides;
  columnX?: number;
}
export interface FlowBox {
  kind: string;
  element: TreeNode | null;
  x: number;
  y: number;
  width: number;
  height: number;
  contentX: number;
  contentY: number;
  contentWidth: number;
  contentHeight: number;
  margin: MathSides;
  padding: MathSides;
  border: MathSides;
  heightFixed?: boolean;
  paddingBox?: { x: number; y: number; width: number; height: number };
}
export interface RectList extends Array<unknown> {
  item?: (index: number) => unknown;
}
