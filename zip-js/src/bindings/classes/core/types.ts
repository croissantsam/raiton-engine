export interface NodeRecord {
  nodeType: number;
  parentNode: NodeRecord | null;
  firstChild: NodeRecord | null;
  lastChild: NodeRecord | null;
  nextSibling: NodeRecord | null;
  previousSibling: NodeRecord | null;
  ownerDocument: NodeRecord | null;
  contentType?: unknown;
  childNodes: { length: number };
  namespaceURI?: string | null;
  __zipData?: unknown;
  __zipStored?: unknown;
  createTextNode(text: string): NodeRecord;
  createDocumentFragment(): NodeRecord;
  insertBefore(node: NodeRecord, reference: NodeRecord | null): NodeRecord;
  appendChild(node: NodeRecord): NodeRecord;
  removeChild(node: NodeRecord): NodeRecord;
  getAttributeNS?: (ns: string | null, name: string) => string | null;
  getAttribute?: (name: string) => string | null;
}
