export interface ConnDocument extends Document {
  __zipReferrerPolicy?: string;
  __zipContentLanguage?: string;
  __zipDefaultStyleTitle?: string;
  __zipCurrentScriptURL?: string;
  __zipCurrentScriptPosition?: unknown;
  __zipLoadEpoch?: number;
  __zipUpgradeInsecureRequests?: boolean;
}
export interface ConnView {
  eval?: (code: string) => unknown;
  reportError?: (error: unknown) => void;
  frameElement?: ConnNode | null;
  innerHeight?: number;
  getComputedStyle?: (element: ConnNode, pseudo?: string | null) => CSSStyleDeclaration;
  __zipFrameActive?: boolean;
}
export interface ConnNode {
  nodeType: number;
  localName?: string | null;
  namespaceURI?: string | null;
  isConnected?: boolean;
  ownerDocument?: ConnDocument | null;
  getAttribute(name: string): string | null;
  getAttributeNS(ns: string, name: string): string | null;
  hasAttribute(name: string): boolean;
  childNodes: ArrayLike<ConnNode>;
  data: string;
  parentNode?: ConnNode | null;
  parentElement?: ConnNode | null;
  firstChild?: ConnNode | null;
  nextSibling?: ConnNode | null;
  previousElementSibling?: ConnNode | null;
  getRootNode?(): ConnNode;
  dispatchEvent(event: Event): boolean;
  onload?: unknown;
  content?: unknown;
  __zipParserInserted?: boolean;
  __zipCSPInlinePosition?: unknown;
  __zipCSPBlockedStyleAttr?: unknown;
  __zipCSSOMStyleAttr?: unknown;
  __zipCSPPendingStack?: unknown;
}
