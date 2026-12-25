import type { NavigateEvent } from './navigate-event';
import type { NavigationDestination } from './entry';

export interface ScrollAnchor {
  element: Element | null;
  delta: number;
}

export interface NavActiveIntercept {
  done: boolean;
  event: NavigateEvent | null;
  pending?: boolean | undefined;
  scheduled?: boolean | undefined;
  traverseIndex?: number | undefined;
  committed?: Promise<unknown> | undefined;
  finished?: Promise<unknown> | undefined;
  resolve?: ((value: unknown) => void) | undefined;
  reject?: ((error: unknown) => void) | undefined;
  rejectCommitted?: ((error: unknown) => void) | undefined;
}

export interface NavigateOptions {
  history?: string;
  info?: unknown;
  state?: unknown;
  userInitiated?: unknown;
  sourceElement?: Element | null | undefined;
  downloadRequest?: unknown;
  formData?: unknown;
  [key: string]: unknown;
}

export interface NavigateEventFields {
  cancelable?: boolean | undefined;
  canIntercept?: boolean | undefined;
  userInitiated?: boolean | undefined;
  hashChange?: boolean | undefined;
  info?: unknown;
  sourceElement?: Element | null | undefined;
  downloadRequest?: unknown;
  formData?: unknown;
  fresh?: boolean | undefined;
}

export interface FinishPre {
  committed: Promise<unknown>;
  finished: Promise<unknown>;
  resolveCommitted?: ((value: unknown) => void) | undefined;
  rejectCommitted?: ((error: unknown) => void) | undefined;
  resolveFinished?: ((value: unknown) => void) | undefined;
  rejectFinished?: ((error: unknown) => void) | undefined;
  record: NavActiveIntercept;
}

export interface UpdateCurrentEntryOptions {
  state?: unknown;
  [key: string]: unknown;
}

export interface NavFlags {
  sourceElement?: Element | null | undefined;
  crossDocument?: boolean | undefined;
  sameDocument?: boolean | undefined;
  historyAPI?: boolean | undefined;
  forcePush?: boolean | undefined;
  replace?: boolean | undefined;
  hashChange?: boolean | undefined;
  carryState?: boolean | undefined;
  noScroll?: boolean | undefined;
  skipHistorySync?: boolean | undefined;
  noHashChangeEvent?: boolean | undefined;
  info?: unknown;
  downloadRequest?: unknown;
  formData?: unknown;
  formSubmission?: unknown;
}

export interface NavigationRecord {
  url: string;
  key: string;
  id: string;
  index: number;
  state: unknown;
  sameDocument: boolean;
  detached: boolean;
  scrollY?: number | undefined;
  documentId?: unknown;
  referrerPolicy?: string;
  srcdoc?: string;
  [key: string]: unknown;
}

export interface NavCurrentEntryChangeInit {
  from?: unknown;
  navigationType?: string | null;
  [key: string]: unknown;
}

export interface NavigateEventInit {
  destination?: NavigationDestination | undefined;
  signal?: AbortSignal | undefined;
  navigationType?: string | undefined;
  canIntercept?: boolean | undefined;
  cancelable?: boolean | undefined;
  userInitiated?: boolean | undefined;
  hashChange?: boolean | undefined;
  formData?: unknown;
  downloadRequest?: unknown;
  info?: unknown;
  sourceElement?: Element | null | undefined;
  hasUAVisualTransition?: boolean | undefined;
  [key: string]: unknown;
}

export interface NavigateEventOptions {
  handler?: unknown;
  scroll?: string | (() => void);
  focusReset?: string;
  precommitHandler?: unknown;
  [key: string]: unknown;
}

export interface NavigateController {
  redirect: (url: unknown, options?: unknown) => void;
  addHandler: (handler: unknown) => Promise<void>;
}

export interface HistoryNavigateOptions {
  state?: unknown;
  type?: unknown;
  userInitiated?: unknown;
  sourceElement?: Element | null | undefined;
  downloadRequest?: unknown;
  formData?: unknown;
  formSubmission?: unknown;
  sameDocument?: boolean;
  crossDocument?: unknown;
  replace?: unknown;
  forcePush?: unknown;
  carryState?: unknown;
  noHashChangeEvent?: unknown;
  skipHistorySync?: unknown;
  noScroll?: unknown;
  [key: string]: unknown;
}

export interface TransferEntry {
  url: string;
  key: string;
  id: string;
  state?: unknown;
  documentId?: unknown;
  referrerPolicy?: unknown;
  srcdoc?: unknown;
  scrollY?: number | undefined;
  sameDocument?: boolean | undefined;
}

export interface TransferLike {
  entries: TransferEntry[];
  current?: unknown;
  activation?: unknown;
  reloadState?: unknown;
  hasReloadState?: unknown;
}

export interface NavLocationObject {
  href?: string;
  hash?: string;
  search?: string;
  origin?: string;
  protocol?: string;
  host?: string;
  hostname?: string;
  port?: string;
  pathname?: string;
  __zipLocationWrapped?: boolean;
  __zipSetCommittedURL?: (value: unknown) => void;
  assign?: (value: unknown) => void;
  replace?: (value: unknown) => void;
  reload?: () => void;
  toString?: () => string;
  [key: string]: unknown;
}
