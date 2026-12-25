export interface Viewport {
  width: number;
  height: number;
}
export interface CssToken {
  kind: string;
  value?: string;
  number?: number;
  unit?: string;
  name?: string;
  open?: string;
  tokens?: CssToken[];
  raw?: string;
}
export interface CssLength {
  px: number;
  zero?: boolean;
  percent?: number;
}
export interface CalcValue {
  value: number;
  unit: string;
}
export interface SrcsetCandidate {
  url: string;
  width: number | null;
  density: number | null;
  height: number | null;
  fromSrcset?: boolean;
}
export interface ImageStyle {
  display?: string;
  getPropertyValue(name: string): string;
  [key: string]: unknown;
}
export interface ImageView {
  innerWidth?: number;
  innerHeight?: number;
  getComputedStyle?: (element: unknown) => ImageStyle | null;
}
export interface ImageDocument {
  defaultView?: ImageView | null;
  baseURI?: string;
}
export interface ImageElement {
  nodeType?: number;
  localName?: string;
  namespaceURI?: string;
  isConnected?: boolean;
  ownerDocument?: ImageDocument | null;
  parentNode?: ImageElement | null;
  parentElement?: ImageElement | null;
  firstChild?: ImageElement | null;
  nextSibling?: ImageElement | null;
  nextElementSibling?: ImageElement | null;
  getAttribute: (name: string) => string | null;
  hasAttribute: (name: string) => boolean;
}
export interface TokenPosition {
  index: number;
}
export interface MediaResult {
  valid: boolean;
  value?: boolean | string | undefined;
}
