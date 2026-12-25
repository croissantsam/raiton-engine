export interface ZipCspPolicy {
  raw: string;
  disposition: string;
  directives: Record<string, string[]>;
}
export interface ZipCspPosition {
  sourceFile?: string | undefined;
  lineNumber?: number | undefined;
  columnNumber?: number | undefined;
  sourceText?: string | undefined;
}
export interface ZipCspReportPosition {
  sourceFile: string | null;
  lineNumber: number | null;
  columnNumber: number | null;
}
export interface ZipCspFields {
  documentURI: string;
  referrer: string;
  effectiveDirective: string;
  blockedURI: string;
  sourceFile?: string | undefined;
  lineNumber?: number | undefined;
  columnNumber?: number | undefined;
  sample?: string | undefined;
  disposition: string;
  dedupeSample?: string | undefined;
}
export interface ZipCspExtra {
  effective?: string | undefined;
  element?: ZipCspNode | null | undefined;
  lineNumber?: number | undefined;
  columnNumber?: number | undefined;
  sourceFile?: string | undefined;
  noPosition?: boolean | undefined;
  sample?: string | undefined;
  directiveName?: string | undefined;
  urlHash?: string | undefined;
  evalHash?: string | undefined;
  blockedURI?: string | undefined;
  stack?: string | undefined;
  rawURL?: string | undefined;
  requireWebTransportHashes?: boolean | undefined;
}
export interface ZipCspNode {
  nodeType?: number;
  localName?: string;
  namespaceURI?: string | null;
  ownerDocument?: ZipCspDocument | null;
  getAttribute?: (name: string) => string | null;
  getAttributeNames?: () => string[];
  __zipCSPInlinePosition?: unknown;
  __zipParserInserted?: boolean;
  __zipCSPHandlers?: Record<string, string | boolean> | undefined;
  nonce?: string | undefined;
  isConnected?: boolean;
  dispatchEvent?: (event: Event) => boolean;
  shadowRoot?: ZipCspNode | null;
  firstChild?: ZipCspNode | null;
  nextSibling?: ZipCspNode | null;
  parentNode?: ZipCspNode | null;
  value?: unknown;
}
export interface ZipCspDocument extends Document {
  __zipCSPHasHeaderPolicy?: boolean;
  __zipUpgradeInsecureRequests?: boolean;
  __zipBlockAllMixedContent?: boolean;
  __zipCSPNotifyObservers?: (
    policy: ZipCspPolicy,
    fields: ZipCspFields,
    position: ZipCspReportPosition,
  ) => void;
  __zipCurrentScriptPosition?:
    | (ZipCspPosition & { sourceText?: string; sourceFile?: string })
    | null
    | undefined;
  __zipCurrentScriptURL?: string;
  __zipSourceHTML?: string;
  __zipSourceCursor?: number;
  __zipCSPPolicies?: ZipCspPolicy[];
  __zipCSPSentReports?: Record<string, boolean>;
  __zipReportingEndpoints?: string;
  __zipReportTo?: string;
  __zipReferrerPolicy?: string;
}
export type ZipCspDoc = Partial<ZipCspDocument>;
export type ZipCspGlobals = {
  __zipCSPClasses?: boolean | undefined;
  __zipCSPViolationInstalled?: boolean | undefined;
  __zipCSPBypassOnce?: boolean | undefined;
  __zipCSPParse?: (text: unknown, disposition: unknown) => ZipCspPolicy[];
  __zipCSPAddPolicy?: (
    document_: unknown,
    text: unknown,
    disposition: unknown,
    source?: unknown,
  ) => void;
  __zipCSPInlinePosition?: (document_: unknown, text: unknown) => ZipCspPosition;
  __zipCSPAllowFetch?: (document_: unknown, kind: unknown, url: unknown, extra: unknown) => boolean;
  __zipCSPAllowInline?: (
    document_: unknown,
    kind: unknown,
    node: unknown,
    text: unknown,
    extra: unknown,
  ) => boolean;
  __zipCSPAllowScript?: (node: unknown, url: unknown, text: unknown) => boolean;
  __zipCSPAllowStyle?: (node: unknown, url: unknown, text: unknown, kind: unknown) => boolean;
  __zipCSPInherit?: (parentDocument: unknown, childDocument: unknown) => void;
  __zipCSPHasPolicies?: (document_: unknown) => boolean;
  __zipCSPAllowModule?: (url: unknown, kind: unknown) => boolean;
  document?: Document;
  Event?: typeof Event;
  parent?: (Window & { document?: ZipCspDocument }) | null;
  location?: Location;
  __zipCSPDigest?: (algorithm: string, text: string) => unknown;
  __zipFetchSync?: (...args: unknown[]) => unknown;
  __zipShadowRootOf?: (node: unknown) => ZipCspNode | null;
  __zipEvalScriptSource?: (source: string) => unknown;
  ReportingObserver?: unknown;
  SecurityPolicyViolationEvent?: unknown;
};
export interface ZipCspAssign {
  __zipCSPParse: unknown;
  __zipCSPAddPolicy: unknown;
  __zipCSPInlinePosition: unknown;
  __zipCSPAllowFetch: unknown;
  __zipCSPAllowInline: unknown;
  __zipCSPAllowScript: unknown;
  __zipCSPAllowStyle: unknown;
  __zipCSPInherit: unknown;
  __zipCSPHandlerAllowed: unknown;
  __zipCSPHandlerAttributeChanged: unknown;
  __zipCSPCheckElementHandlers: unknown;
  __zipCSPCheckDocumentHandlers: unknown;
  __zipCSPAllowEval: unknown;
  __zipCSPAllowWasmEval: unknown;
  __zipEvalTrusted: unknown;
  __zipCSPInstallViolationEvent: unknown;
  __zipCSPHasPolicies: unknown;
  __zipCSPAllowModule: unknown;
  __zipCSPReportFrameAncestors: unknown;
  __zipCSPFrameAncestorsAllowed: unknown;
}

export interface CSPInlineExtra {
  lineNumber?: number | undefined;
  columnNumber?: number | undefined;
  element?: unknown | undefined;
}

export interface ZipReport {
  type: string;
  url: string;
  body: Record<string, unknown>;
}
export interface ZipReportingObserverInstance {
  __zipCallback: (reports: ZipReport[], observer: ZipReportingObserverInstance) => void;
  __zipObserved: boolean;
  __zipQueue: ZipReport[];
  __zipTypes: string[] | null;
}
