export interface RangeBoundaryPoint {
  node: Node;
  offset: number;
}
export interface RangeStateLike {
  __start: RangeBoundaryPoint;
  __end: RangeBoundaryPoint;
  __sync?: number;
}
export interface RangeLogRecord {
  kind: number;
  parent?: Node | null;
  index?: number;
  count?: number;
  node?: Node;
  offset?: number;
  added?: number;
  tail?: Node | null;
  sibling?: Node;
}
export interface TextNode extends Node {
  splitText?: (offset: number) => Node;
}
export interface DocumentNode extends Node {
  createTextNode(text: string): Node;
}

export interface RangeClientRectList extends Array<unknown> {
  item?: (index: number) => unknown;
}
export interface StaticRangeInit {
  startContainer?: unknown;
  endContainer?: unknown;
  startOffset?: unknown;
  endOffset?: unknown;
}
export interface RangeSelf extends RangeStateLike {
  setStart(node: Node, offset: number): void;
  setEnd(node: Node, offset: number): void;
  extractContents(): Node;
  insertNode(node: Node): void;
  collapsed: boolean;
  startContainer: Node;
  getBoundingClientRect(): {
    x: number;
    y: number;
    width: number;
    height: number;
    top: number;
    right: number;
    bottom: number;
    left: number;
  };
}
