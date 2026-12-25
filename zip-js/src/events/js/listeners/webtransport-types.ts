// Shared types of the WebTransport implementation.

export interface ListenerController<T> {
  enqueue: (value: T) => void;
  close: () => void;
  error: (value: unknown) => void;
}

export interface StreamEntry {
  id: number;
  reader: ListenerController<Uint8Array> | null;
  writer: { error: (value: unknown) => void } | null;
  readableDone: boolean;
  pending: Uint8Array[];
  bytesWritten: number;
  bytesReceived: number;
  bytesRead: number;
  sendOrder: number;
  sendGroup: unknown;
}

export interface CloseInfo {
  closeCode: number;
  reason: string;
}

export interface KeyingRequest {
  resolve: (data: Uint8Array) => void;
  reject: (error: unknown) => void;
}

export interface OpenedStream {
  stream: unknown;
  resolve: (stream: unknown) => void;
  reject: (error: unknown) => void;
}

export interface TransportState {
  hostId: number;
  state: string;
  protocol: string;
  readyResolve: (value: unknown) => void;
  readyReject: (value: unknown) => void;
  closedResolve: (value: CloseInfo) => void;
  closedReject: (value: unknown) => void;
  readyPromise: Promise<unknown>;
  closedPromise: Promise<CloseInfo>;
  readySettled: boolean;
  closedSettled: boolean;
  sessionError: unknown;
  streams: Record<number, StreamEntry>;
  pendingOpens: Record<number, OpenedStream>;
  nextStreamId: number;
  nextRequestId: number;
  keying: Record<number, KeyingRequest>;
  incomingBi: ListenerController<unknown> | null;
  incomingUni: ListenerController<unknown> | null;
  incomingBiQueue: unknown[];
  incomingUniQueue: unknown[];
  datagramReader: ListenerController<Uint8Array> | null;
  datagramQueue: Uint8Array[];
  datagrams: unknown;
  draining: boolean;
  drainingResolve: () => void;
  drainingPromise: Promise<unknown>;
  reliability: string;
  anticipatedUni: number | null;
  anticipatedBidi: number | null;
  congestionControl: string;
  responseHeaders: unknown;
  incomingClosed: boolean;
  datagramsReadableType: string | null;
  incomingMaxBufferedDatagrams: number;
  outgoingMaxBufferedDatagrams: number;
  incomingMaxAge: number | null;
  outgoingMaxAge: number | null;
  datagramInFlight: number;
  datagramDropped: number;
  everReady: boolean;
  maxDatagramSize: number;
  self: object;
}

export interface StreamClasses {
  bidi: { prototype: object };
  send: { prototype: object };
  receive: { prototype: object };
  datagramWriter: { prototype: object };
  group: { prototype: object };
  writer: { prototype: object };
  datagrams: { prototype: object };
}
