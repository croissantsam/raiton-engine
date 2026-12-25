export interface FontFaceRecord {
  family: string;
  style: string;
  weight: string;
  stretch: string;
  unicodeRange: string;
  variant: string;
  featureSettings: string;
  variationSettings: string;
  display: string;
  ascentOverride: string;
  descentOverride: string;
  lineGapOverride: string;
  status: string;
  loaded: Promise<FontFaceRecord>;
  __zipSource: string;
  __zipBuffer: ArrayBuffer | null;
  __zipLoading: Promise<FontFaceRecord> | undefined;
  __zipResolveLoaded: ((face: FontFaceRecord) => void) | null | undefined;
  __zipDocument?: FontDocumentLike;
}
export interface FontDescriptors {
  style?: unknown;
  weight?: unknown;
  stretch?: unknown;
  unicodeRange?: unknown;
  variant?: unknown;
  featureSettings?: unknown;
  variationSettings?: unknown;
  display?: unknown;
  ascentOverride?: unknown;
  descentOverride?: unknown;
  lineGapOverride?: unknown;
}
export interface FontDocumentLike {
  querySelectorAll?: (selector: string) => ArrayLike<{ textContent?: string | null }>;
  baseURI?: string;
  URL?: string;
}
export interface FontFaceSetRecord {
  __zipFaces: FontFaceRecord[];
  __zipReady: Promise<FontFaceSetRecord>;
  status: string;
  __zipScanDocument?: (doc: FontDocumentLike) => void;
  add: (face: FontFaceRecord) => FontFaceSetRecord;
  load: () => Promise<FontFaceRecord[]>;
}
export interface DocumentHostNode {
  nodeType: number;
  parentNode: DocumentHostNode | null;
  ownerDocument?: DocumentHostNode | null;
  __zipIsTemplateContents?: unknown;
  __zipOwner?: unknown;
}
export interface BaseElementLike {
  namespaceURI?: unknown;
  getAttribute: (name: string) => string | null;
  __zipCSPBlockedBase?: unknown;
}
export interface DocumentHostLike {
  URL: string;
  getElementsByTagName?: (name: string) => ArrayLike<BaseElementLike>;
  __zipFallbackBaseURL?: unknown;
  __zipBaseURL?: unknown;
  __zipDocumentURL?: unknown;
  __zipDomain?: unknown;
  __zipDefaultView?: unknown;
  __zipReferrer?: unknown;
  __zipAllowDeclarativeShadowRoots?: unknown;
  defaultView?: unknown;
}
