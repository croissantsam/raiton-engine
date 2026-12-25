// Shared types of the Cache Storage classes.

export interface SwBridgeInfo {
  url: string;
  method: string;
  mode: string;
  keepalive: boolean;
  redirect: string;
  referrer: string;
  referrerPolicy: string;
  cache: string;
  credentials: string;
  duplex: string;
  integrity: string;
  destination: string;
  isReloadNavigation: boolean;
  isHistoryNavigation: boolean;
  nullBody: boolean;
  headers: unknown[][];
  signal: { aborted: boolean } | null | undefined;
  status: number;
  statusText: string;
  type: string;
  redirected: boolean;
}

export interface SwBridge {
  requestInfo(request: unknown): SwBridgeInfo;
  responseInfo(response: unknown): SwBridgeInfo;
  responseBody(response: unknown): Promise<unknown>;
  bytesToText(bytes: unknown): string;
  responseFrom(stored: unknown): Response;
  requestFrom(stored: unknown): Request;
}

export interface SwRequestInfo {
  url: string;
  method: string;
  mode: string;
  keepalive: boolean;
  redirect: string;
  referrer: string;
  referrerPolicy: string;
  cache: string;
  credentials: string;
  duplex: string;
  integrity: string;
  destination: string;
  isReloadNavigation: boolean;
  isHistoryNavigation: boolean;
  nullBody: boolean;
  headers: unknown[][];
  signal?: { aborted?: boolean; reason?: unknown } | null | undefined;
}

export interface SwResponseInfo {
  status: number;
  statusText: string;
  type: string;
  url: string;
  redirected: boolean;
  nullBody: boolean;
  headers: unknown[][];
  body?: unknown;
}

export interface SwCacheEntry {
  request: SwRequestInfo;
  response: SwResponseInfo;
}

export interface SwCacheRecord {
  name: string;
  entries: SwCacheEntry[];
}

export interface SwCacheStore {
  records: SwCacheRecord[];
}

export interface SwSignalLike {
  aborted?: boolean;
  reason?: unknown;
  addEventListener?: (type: string, listener: () => void) => void;
  removeEventListener?: (type: string, listener: () => void) => void;
}
