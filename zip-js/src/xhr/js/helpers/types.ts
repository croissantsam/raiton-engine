import { XMLHttpRequest } from './xhr';

export interface ZipXhrDocument {
  baseURI?: string;
  URL?: string;
  __zipReferrerPolicy?: unknown;
  __zipXhrImportNode?: boolean;
  permissionsPolicy?: unknown;
}
export interface XhrMimeRecord {
  type: string;
  subtype: string;
  parameters: [string, string][];
}
export interface XhrUpload {
  __listeners: Map<string, ((this: unknown, event: unknown) => void)[]>;
  addEventListener: (type: string, listener: (this: unknown, event: unknown) => void) => void;
  removeEventListener: (type: string, listener: (this: unknown, event: unknown) => void) => void;
  [key: string]: unknown;
}
export interface XhrState {
  chunks_received: number;
  document: unknown;
  failed: boolean;
  generation: number;
  head_received: boolean;
  headers: [string, string][];
  headers_sent: [string, string][];
  id: number;
  method: string | null;
  override: XhrMimeRecord | null;
  readyState: number;
  responseUrl: string;
  send_time: number;
  sent: boolean;
  status: number;
  statusText: string;
  sync: boolean;
  text: string;
  timeout_timer: unknown;
  upload_bytes: number;
  upload_complete: boolean;
  upload_events: boolean;
  upload_listeners: boolean;
  listeners?: Map<string, unknown>;
  privateToken?: unknown;
  url: string | null;
  __responseType?: string;
  __upload?: XhrUpload;
}
export type ZipXhrRequest = XMLHttpRequest & { __upload?: XhrUpload; __responseType?: string };
export type ZipXhrGlobals = {
  __zipXhrClasses?: boolean;
  __zipXhrPending?: Map<number, unknown> | null;
  __zipXhrParts?: Map<number, unknown> | null;
  __zipWorkerRealm?: boolean;
  __zipFormBoundary?: unknown;
};
