export interface CollectionNode {
  nodeType: number;
  namespaceURI: string | null;
  localName: string;
  prefix?: string | null;
  firstChild: CollectionNode | null;
  nextSibling: CollectionNode | null;
  previousSibling?: CollectionNode | null;
  parentNode?: CollectionNode | null;
  ownerDocument?: CollectionNode | null;
  getAttribute(name: string): string | null;
  hasAttribute(name: string): boolean;
  contentType?: string;
  contentWindow?: unknown;
}
export interface CollectionLookup {
  (list: CollectionNode[], name: string): CollectionNode | null;
}
export interface CollectionIterator {
  next(): { value: CollectionNode | undefined; done: boolean };
  [Symbol.iterator]?: () => CollectionIterator;
}
