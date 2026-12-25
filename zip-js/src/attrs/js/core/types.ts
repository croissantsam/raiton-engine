export interface AttrLike {
  __zipOwner?: unknown;
}
export interface ElementLike extends Element {
  __zipOwner?: unknown;
}
export interface AttrState {
  element: Element | null;
  name: string;
  value: string;
  localName: string | null | undefined;
  prefix: string | null | undefined;
  namespaceURI: string | null | undefined;
}
export interface AttrInfo {
  name: string;
  localName: string | null | undefined;
  prefix: string | null | undefined;
  namespaceURI: string | null | undefined;
}
export interface NameParts {
  localName: string;
  prefix: string | null;
  namespaceURI: string | null;
}
export interface RealmBridge {
  __zipAttributeFor?: (element: unknown, row: unknown, delegated?: boolean) => AttrLike | null;
}
export interface NamedMapTarget {
  __zipAttrMap?: boolean;
}

export type AttributeRow = [
  string,
  string,
  string | null | undefined,
  string,
  string | null | undefined,
];
export type AttributeRows = AttributeRow[];
