// HTML attributes of the reflection list are the null-namespace ones;
// a namespaced attribute of the same name is not the HTML attribute.
export interface UrlLike {
  href: string;
  origin: string;
  protocol: string;
  host: string;
  hostname: string;
  port: string;
  pathname: string;
  search: string;
  hash: string;
}

export interface NavigationTransfer {
  mode?: unknown;
  targetIndex?: unknown;
  targetUrl?: unknown;
  hasReloadState?: unknown;
  reloadState?: unknown;
}

export interface FrameHistoryEntry {
  url: string;
  source: unknown;
  window: FrameWindow;
  document: Document | null | undefined;
  root: unknown;
  seq: number;
}

export interface FrameHistory {
  entries: FrameHistoryEntry[];
  index: number;
}

export interface NavigateFrameOptions {
  mode?: string;
  targetIndex?: unknown;
  formSubmission?: unknown;
  referrerPolicy?: unknown;
  historyPolicy?: unknown;
  referrerUrl?: unknown;
  hasState?: boolean;
  state?: unknown;
  historySrcdoc?: unknown;
  [key: string]: unknown;
}

export interface FrameDocument extends Document {
  __zipContentType?: string;
  __zipCharset?: string;
  __zipCurrentScriptPosition?: unknown;
  __zipReadyState?: string;
  __zipRefreshHeader?: string;
  __zipAllowDeclarativeShadowRoots?: unknown;
  __zipBaseURL?: unknown;
  __zipCompatMode?: unknown;
  __zipEntryReferrerPolicy?: unknown;
  __zipFallbackBaseURL?: unknown;
  __zipReferrer?: unknown;
  __zipReferrerPolicy?: unknown;
  __zipReportTo?: unknown;
  __zipReportingEndpoints?: unknown;
  __zipRequiredCSP?: unknown;
  __zipSecureContext?: unknown;
  __zipSourceHTML?: unknown;
}

export interface ScriptElement extends HTMLScriptElement {
  __zipParserInserted?: boolean;
}

export interface FrameElement extends HTMLIFrameElement {
  __zipJavascriptBlocked?: boolean;
  __zipCspBlocked?: boolean;
  __zipCspBlockedSource?: string;
  __zipCspOpaqueBlocked?: boolean;
  __zipNavigationSrcdoc?: (url: string) => unknown;
  __zipNavigationAbort?: () => void;
  __zipPopupOpener?: unknown;
  __zipMixedBlocked?: boolean;
  __zipPopup?: boolean;
  __zipBuiltOnce?: boolean;
  __zipPopupPolicy?: unknown;
  __zipPopupReferrer?: unknown;
  __zipNavigationReferrerPolicy?: string;
  __zipNavigationEntryPolicy?: string;
  __zipNavigationReferrerUrl?: string;
  __zipNavigationTransfer?: unknown;
  __zipPendingUnload?: {
    window: FrameWindow | null | undefined;
    document: Document | null | undefined;
  };
  __zipForceReload?: boolean;
  __zipAllowSrcOrigin?: string;
  __zipReloadKey?: unknown;
  __zipReloadId?: unknown;
  __zipStorageAccessNavigation?: {
    topLevelOrigin?: unknown;
    origin?: unknown;
    hasAccess?: unknown;
  };
  __zipStorageAccessPrevious?: {
    topLevelOrigin?: unknown;
    origin?: unknown;
    hasAccess?: unknown;
  };
}

export interface FrameWindow {
  __zipRealmDocumentUrl?: unknown;
  __zipFrameActive?: boolean;
  __zipDocumentLoaded?: boolean;
  __zipBeforeUnloadFired?: boolean;
  __zipNavigationExport?: () => NavigationTransfer;
  __zipNavigationHashChange?: (...args: unknown[]) => unknown;
  __zipNavigationNavigate?: (...args: unknown[]) => unknown;
  __zipNavigationMarkCrossDocument?: () => void;
  __zipNavigationStop?: () => void;
  __zipEvalTrusted?: (source: string) => unknown;
  __zipOpaqueOrigin?: unknown;
  __zipCSPAllowEval?: (...args: unknown[]) => unknown;
  __zipNavigationWrite?: (...args: unknown[]) => unknown;
  __zipNavigationDetach?: (value?: unknown) => void;
  __zipCSPAllowScript?: (...args: unknown[]) => unknown;
  __zipCSPInlinePosition?: (...args: unknown[]) => { lineNumber?: number } | null | undefined;
  __zipImageComplete?: (img: unknown) => unknown;
  __zipSyncAudioVisibility?: () => void;
  onload?: (this: FrameWindow, event: Event) => unknown;
  __zipNavigationOnLoad?: (...args: unknown[]) => unknown;
  location: Location;
  parent: FrameWindow | null;
  __zipNavigationAbort?: () => void;
  __zipPopupOpener?: unknown;
  __zipMixedBlocked?: boolean;
  __zipPopup?: boolean;
  __zipBuiltOnce?: boolean;
  __zipPopupPolicy?: unknown;
  __zipPopupReferrer?: unknown;
  __zipNavigationSrcdoc?: (url: string) => unknown;
  __zipCSPAddPolicy?: (...args: unknown[]) => unknown;
  __zipCSPInherit?: (...args: unknown[]) => unknown;
  __zipCspOpaqueBlocked?: boolean;
  __zipHistoryReset?: (...args: unknown[]) => unknown;
  __zipInitialAboutBlank?: unknown;
  __zipInitialJavascriptUrl?: unknown;
  __zipNavigationImport?: (...args: unknown[]) => unknown;
  __zipNavigationReset?: (...args: unknown[]) => unknown;
  __zipNavigationReuse?: (...args: unknown[]) => unknown;
  __zipPrimeFrames?: (...args: unknown[]) => unknown;
  __zipProcessDocumentStylesheets?: (...args: unknown[]) => unknown;
  __zipSecureContextFromUrl?: (...args: unknown[]) => unknown;
  __zipSecureContextOf?: (...args: unknown[]) => unknown;
  __zipNavigationExportState?: unknown;
  frameElement: FrameElement | null;
  document: FrameDocument;
  requestAnimationFrame?: (callback: (this: FrameWindow, time: number) => unknown) => unknown;
  cancelAnimationFrame?: (id: unknown) => void;
  performance?: unknown;
  navigation?: { reload?: () => void; currentEntry?: { key?: unknown; id?: unknown } };
  eval: (source: string) => unknown;
  Event: new (type: string) => Event;
  dispatchEvent(event: Event): boolean;
}

// The source of a frame decides its content: a `srcdoc` is parsed, and a
// `src` asks the host for the text. A source the host does not have gives an
// empty document.

export interface CspPolicy {
  dirs: Record<string, string[]>;
}

export interface TrustedTypesDomain {
  wildcard: boolean;
  names: string[];
}

export interface HostSourceScheme {
  kind: 'scheme';
  scheme: string;
}

export interface HostSourceHost {
  kind: 'host';
  scheme: string | null;
  host: string;
  wildcardHost: boolean;
  port: string | null;
  wildcardPort: boolean;
  path: string | null;
}

export type HostSource = HostSourceScheme | HostSourceHost;

export interface LifecycleTarget {
  Event?: typeof Event;
  dispatchEvent?: (event: Event) => boolean;
  __zipFrameActive?: boolean;
}

export interface PendingUnload {
  window?: LifecycleTarget;
  document?: LifecycleTarget;
}

export interface LocationObject {
  origin: string;
  protocol: string;
  host: string;
  hostname: string;
  port: string;
  pathname: string;
  href?: string;
  assign?: (value: unknown) => void;
  replace?: (value: unknown) => void;
  reload?: () => void;
  toString?: () => string | undefined;
}

export interface FrameResource {
  text?: unknown;
  url?: unknown;
  referrerPolicy?: unknown;
  refresh?: unknown;
  contentSecurityPolicy?: unknown;
  contentSecurityPolicyReportOnly?: unknown;
  xFrameOptions?: unknown;
  allowCspFrom?: unknown;
  reportingEndpoints?: unknown;
  reportTo?: unknown;
  contentType?: unknown;
  urlList?: unknown;
  [key: string]: unknown;
}

export interface BuiltFrameWindow {
  [key: string]: unknown;
  document: Record<string, unknown>;
  location?: unknown;
  navigation?: { currentEntry?: { key?: unknown; id?: unknown } };
  performance?: unknown;
  requestAnimationFrame?: unknown;
  cancelAnimationFrame?: unknown;
}

export interface BuiltFrameWindowExtras {}

export interface ParsedDocument {
  __node: unknown;
}
