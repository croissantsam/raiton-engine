// Shared record types of the page-side Worker and SharedWorker classes.

export interface WorkerRecord {
  __zipWorkerId: number;
  __zipOnMessage: ((event: MessageEvent) => unknown) | null;
  __zipOnError:
    | ((message: string, source: string, lineno: number, colno: number, error: unknown) => unknown)
    | null;
  __zipPort?: SharedWorkerPortRecord | undefined;
  __zipShared?: boolean;
  port?: SharedWorkerPortRecord | undefined;
  dispatchEvent?: (event: Event) => boolean;
}

export interface SharedWorkerPortRecord {
  __zipWorkerId: number;
  __zipClientId?: number;
  __zipOnMessage: ((event: MessageEvent) => unknown) | null;
  dispatchEvent?: (event: Event) => boolean;
}

export interface WorkerCreateResult {
  id: number;
  clientId: number;
  mismatch: boolean;
}

export interface WorkerTimer {
  handle: number;
  worker: unknown;
  repeat: boolean;
}
