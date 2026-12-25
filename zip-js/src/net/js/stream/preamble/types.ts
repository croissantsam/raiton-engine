export interface StreamView {
  buffer: ArrayBufferLike;
  byteOffset: number;
  byteLength: number;
}
export interface StreamWaiter {
  resolve: (value: unknown) => void;
  reject: (reason: unknown) => void;
  view?: StreamView | undefined;
}
export interface CloseWatcher {
  resolve: (value: undefined) => void;
  reject: (reason: unknown) => void;
}
export interface StreamController {
  bufferedAmount?: () => number;
  discard?: () => void;
  enqueue(chunk: unknown): void;
  close(): void;
  error(reason?: unknown): void;
  readonly desiredSize: number;
}
export interface UnderlyingSource {
  start?: (controller: StreamController) => unknown;
  pull?: (controller: StreamController) => unknown;
  cancel?: (reason: unknown) => unknown;
  byob?: boolean;
  byobErrorOnOverflow?: boolean;
  onRead?: (bytes: number) => void;
}
export interface ReadableState {
  source: UnderlyingSource;
  queue: unknown[];
  waiters: StreamWaiter[];
  closed: boolean;
  errored: boolean;
  error: unknown;
  closeWaiters: CloseWatcher[];
  pulling: boolean;
  reader: object | null;
  controller: StreamController;
  disturbed: boolean;
}
export interface ReaderEntry {
  stream: object;
  state: ReadableState;
  closed: Promise<unknown>;
  reader: object;
}
export interface ReaderLike {
  read(view?: StreamView): Promise<{ done: boolean; value?: unknown }>;
  cancel(reason?: unknown): Promise<unknown>;
  releaseLock(): void;
  closed: Promise<unknown>;
}
export interface ReadableStreamLike {
  getReader(options?: unknown): ReaderLike;
  cancel(reason?: unknown): Promise<unknown>;
  tee(): ReadableStreamLike[];
  pipeTo(destination: unknown, options?: unknown): Promise<void>;
  pipeThrough(transform: unknown, options?: unknown): unknown;
}
export interface WritableOperation {
  type: string;
  chunk?: unknown;
  reason?: unknown;
  resolve: (value?: unknown) => void;
  reject: (reason?: unknown) => void;
}
export interface WritableSink {
  start?: (source: unknown) => unknown;
  write?: (chunk: unknown) => unknown;
  close?: () => unknown;
  abort?: (reason: unknown) => unknown;
}
export interface WritableState {
  sink: WritableSink;
  state: string;
  storedError: unknown;
  queue: WritableOperation[];
  active: boolean;
  writer: object | null;
  closePromise: Promise<unknown> | null;
  closeResolve: ((value?: unknown) => void) | null;
  closeReject: ((reason?: unknown) => void) | null;
  closedResolved: boolean;
  closedRejected: boolean;
  pendingClose?: WritableOperation | undefined;
  readyWaiters: Array<() => void>;
}
export interface WritableEntry {
  stream: object;
  state: WritableState;
  released: boolean;
}
export interface TextDecoderStreamInstance {
  readable: unknown;
  writable: unknown;
  encoding: string;
}

export interface TextEncoderStreamInstance {
  readable: unknown;
  writable: unknown;
  encoding: string;
}

export interface PipeWriter {
  releaseLock(): void;
  close(): Promise<void>;
  abort(reason: unknown): Promise<void>;
  write(chunk: unknown): Promise<void>;
}
export interface PipeDestination {
  locked: boolean;
  getWriter(): PipeWriter;
  abort(reason: unknown): Promise<void>;
}
export interface PipeSignal {
  aborted: boolean;
  reason: unknown;
}
export interface PipeOptions {
  signal?: PipeSignal;
  preventAbort?: boolean;
  preventCancel?: boolean;
  preventClose?: boolean;
}
