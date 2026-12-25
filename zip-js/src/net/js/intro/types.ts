export interface HeaderState {
  list: [string, string][];
  guard: string;
  names?: Record<string, string>;
}
export interface HeadersLike {
  get(name: string): string | null;
  has(name: string): boolean;
  set(name: unknown, value: unknown): void;
  append(name: unknown, value: unknown): void;
}
export interface IteratorLike {
  next(): { done?: boolean; value?: unknown };
}
export interface BodySource {
  buffer: Uint8Array | null;
  stream: StreamLike | null;
}
export interface BodyRecord {
  [key: string]: unknown;
  buffer: Uint8Array | null;
  stream: StreamLike | null;
  bodyUsed?: boolean;
  nullBody?: boolean;
  impliedType?: boolean;
  signal?: AbortSignalLike | undefined;
  state?: HeaderState;
  headers?: HeadersLike | undefined;
}
export interface BodyOwner {
  __zipBody?: BodyRecord;
  headers?: HeadersLike;
  text(): Promise<string>;
}
export interface StreamControllerLike {
  close(): void;
  enqueue(chunk: Uint8Array): void;
}
export interface BodyReaderResult {
  done?: boolean;
  value?: unknown;
}
export interface BodyReader {
  read(): Promise<BodyReaderResult>;
  releaseLock?: () => void;
}
export interface ChunkReader {
  getReader(): BodyReader;
}
export interface MimeType {
  essence: string;
  parameters: [string, string][];
}

export interface AbortSignalLike {
  aborted: boolean;
  reason?: unknown;
  addEventListener?: (
    type: string,
    listener: EventListenerOrEventListenerObject,
    options?: unknown,
  ) => void;
  removeEventListener?: (type: string, listener: EventListenerOrEventListenerObject) => void;
}
export interface StreamLike {
  locked?: boolean;
  getReader?: () => {
    read(): Promise<{ done?: boolean; value?: unknown }>;
    releaseLock?: () => void;
  };
  tee?: () => StreamLike[];
  pipeThrough?: (transform: unknown) => unknown;
  cancel?: (reason?: unknown) => Promise<void> | void;
}
export interface RequestState {
  [key: string]: unknown;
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
  signal: AbortSignalLike | undefined;
  state: HeaderState;
  bodyUsed: boolean;
  nullBody: boolean;
  buffer: Uint8Array | null;
  stream: StreamLike | null;
  headers?: HeadersLike;
  privateToken?: unknown;
}
export interface ResponseState {
  [key: string]: unknown;
  status: number;
  statusText: string;
  type: string;
  url: string;
  redirected: boolean;
  nullBody?: boolean;
  state: HeaderState;
  bodyUsed?: boolean;
  buffer: Uint8Array | null;
  stream: StreamLike | null;
  signal?: AbortSignalLike | undefined;
  headers?: HeadersLike;
}
export interface IteratorState {
  list: [string, string][];
  kind: string;
  index: number;
}

export interface RequestInitLike {
  privateToken?: unknown;
  window?: unknown;
  keepalive?: unknown;
  method?: unknown;
  mode?: unknown;
  headers?: unknown;
  body?: unknown;
  duplex?: unknown;
  redirect?: unknown;
  referrer?: unknown;
  referrerPolicy?: unknown;
  cache?: unknown;
  credentials?: unknown;
  integrity?: unknown;
  priority?: unknown;
  signal?: unknown;
}

export interface ResponseInitLike {
  status?: unknown;
  statusText?: unknown;
  headers?: unknown;
}
export interface ResponseInitBag extends ResponseInitLike {
  [key: string]: unknown;
}

export interface FetchController {
  close(): void;
  error(reason: unknown): void;
  enqueue(chunk: Uint8Array): void;
}
export interface PendingEntry {
  resolve: (value: object) => void;
  reject: (reason?: unknown) => void;
  url: string;
  method: string;
  mode: string;
  readable: boolean;
  exposeRedirect: boolean;
  redirect: string;
  signal: AbortSignalLike | undefined;
  onAbort: (() => void) | null;
  head: boolean;
  record: ResponseState | null;
  controller: FetchController | null;
  keepaliveBytes: number;
  cspKind: string;
  cspExtra: unknown;
  cspDocument: unknown;
}

export interface FetchResponseLike {
  status: number;
  ok: boolean;
  type: string;
  url: string;
  headers: { get(name: string): string | null };
}

export interface RequestSnapshot {
  url: string;
  method: string;
  headers: HeadersLike;
  credentials: string;
  mode: string;
  referrer: string;
  referrerPolicy: string;
  cache: string;
  keepalive: boolean;
  signal: AbortSignalLike | undefined;
}

export interface FetchInitBag {
  [key: string]: unknown;
  redirect?: string;
  blockedURI?: unknown;
  __zipCSPElement?: unknown;
}
export interface ResponseLike {
  status: number;
  statusText: string;
  ok: boolean;
  type: string;
  url: string;
  headers: HeadersLike;
}
export interface NetResponseInfo {
  status: number;
  statusText: string;
  type: string;
  url?: string;
  redirected?: boolean;
  nullBody?: boolean;
  headers: [string, string][];
  body?: unknown;
}
export interface NetRequestInfo {
  url: string;
  method?: string;
  mode?: string;
  keepalive?: boolean;
  redirect?: string;
  referrer?: string;
  referrerPolicy?: string;
  cache?: string;
  credentials?: string;
  integrity?: string;
  destination?: string;
  isReloadNavigation?: boolean;
  isHistoryNavigation?: boolean;
  nullBody?: boolean;
  headers: [string, string][];
}
export interface FetchNodeLike {
  ownerDocument?: unknown;
}
export interface FetchInputLike {
  url?: string;
}
