// `RTCDataChannel` and the configuration shared by `createDataChannel()`, the
// data-channel SDP line and the remote `datachannel` event.
//
// The priority value comes from The WebRTC Priority Control API
// (`webrtc-priority.idl`): `priority` defaults to `low` and the getter is
// read-only.

import { RTCError, RTCErrorEvent } from './identity';
import { defineHandler, domError, installGlobal, type RTCPriorityType } from './support';

export interface DataChannelConfig {
  label: string;
  ordered: boolean;
  maxPacketLifeTime: number | null;
  maxRetransmits: number | null;
  protocol: string;
  negotiated: boolean;
  id: number | null;
  priority: RTCPriorityType;
}

const PRIORITY_TYPES = new Set(['very-low', 'low', 'medium', 'high']);

// The constructor is internal: a page gets a channel from `createDataChannel()`
// or from the remote `datachannel` event. A direct `new RTCDataChannel()` is an
// illegal constructor.
let constructing = false;

export function createDataChannel(config: DataChannelConfig): RTCDataChannel {
  constructing = true;
  try {
    return new RTCDataChannel(config);
  } finally {
    constructing = false;
  }
}

export class RTCDataChannel extends EventTarget {
  readonly label: string;
  readonly ordered: boolean;
  readonly maxPacketLifeTime: number | null;
  readonly maxRetransmits: number | null;
  readonly protocol: string;
  readonly negotiated: boolean;
  readonly id: number | null;
  readonly priority: RTCPriorityType;
  readyState: 'connecting' | 'open' | 'closing' | 'closed';
  bufferedAmount: number;
  bufferedAmountLowThreshold: number;
  __binaryType: 'blob' | 'arraybuffer';
  __paired: RTCDataChannel | null;
  __local: boolean;
  __peer: { sctp: { maxMessageSize: number } | null } | null;
  __openQueued: boolean;
  __closeQueued: boolean;
  __aborted: boolean;
  __sendChain: Promise<void> | null;
  __pendingDeliveries: number;
  __deferredClose: RTCDataChannel | null;

  constructor(config: DataChannelConfig) {
    if (!constructing) {
      throw new TypeError('Illegal constructor');
    }
    super();
    this.label = config.label;
    this.ordered = config.ordered;
    this.maxPacketLifeTime = config.maxPacketLifeTime;
    this.maxRetransmits = config.maxRetransmits;
    this.protocol = config.protocol;
    this.negotiated = config.negotiated;
    this.id = config.id;
    this.priority = config.priority;
    this.readyState = 'connecting';
    this.bufferedAmount = 0;
    this.bufferedAmountLowThreshold = 0;
    this.__binaryType = 'arraybuffer';
    this.__paired = null;
    this.__local = false;
    this.__peer = null;
    this.__openQueued = false;
    this.__closeQueued = false;
    this.__aborted = false;
    this.__sendChain = null;
    this.__pendingDeliveries = 0;
    this.__deferredClose = null;
  }

  get binaryType(): 'blob' | 'arraybuffer' {
    return this.__binaryType;
  }

  set binaryType(value: unknown) {
    if (value === 'blob' || value === 'arraybuffer') {
      this.__binaryType = value;
    }
  }

  send(data: unknown): void {
    if (this.readyState !== 'open') {
      throw domError(
        'InvalidStateError',
        "Failed to execute 'send' on 'RTCDataChannel': RTCDataChannel.readyState is not 'open'.",
      );
    }
    const paired = this.__paired;
    const limit = this.negotiated ? 64 * 1024 * 1024 : (this.__peer?.sctp?.maxMessageSize ?? 65536);
    if (typeof Blob !== 'undefined' && data instanceof Blob) {
      if (data.size > limit) throw new TypeError('Message is too large');
      this.bufferedAmount += data.size;
      this.__enqueue(async () => {
        const buffer = await data.arrayBuffer();
        await this.__scheduleSend(paired, buffer.slice(0), true, data.size);
      });
      return;
    }
    let payload: string | ArrayBuffer;
    let binary = false;
    let bytes: number;
    if (typeof data === 'string') {
      payload = data;
      bytes = utf8ByteLength(data);
    } else if (data instanceof ArrayBuffer) {
      payload = data.slice(0);
      bytes = data.byteLength;
      binary = true;
    } else if (ArrayBuffer.isView(data)) {
      const view = data as ArrayBufferView;
      const copy = new Uint8Array(view.byteLength);
      copy.set(new Uint8Array(view.buffer, view.byteOffset, view.byteLength));
      payload = copy.buffer;
      bytes = view.byteLength;
      binary = true;
    } else {
      const text = String(data);
      payload = text;
      bytes = utf8ByteLength(text);
    }
    if (bytes > limit) throw new TypeError('Message is too large');
    this.bufferedAmount += bytes;
    this.__enqueue(() => this.__scheduleSend(paired, payload, binary, bytes));
  }

  __scheduleSend(
    paired: RTCDataChannel | null,
    payload: string | ArrayBuffer,
    binary: boolean,
    bytes: number,
  ): Promise<void> {
    return new Promise<void>((resolve) => {
      setTimeout(() => {
        this.__completeSend(bytes);
        if (paired !== null && paired.readyState !== 'closed') {
          this.__deliverNow(paired, payload, binary);
        }
        resolve();
      }, 0);
    });
  }

  __enqueue(task: () => void | Promise<void>): void {
    this.__pendingDeliveries += 1;
    const run = async (): Promise<void> => {
      await task();
      this.__pendingDeliveries -= 1;
      if (this.__pendingDeliveries === 0 && this.__deferredClose !== null) {
        const target = this.__deferredClose;
        this.__deferredClose = null;
        if (this.readyState === 'closing' && target.readyState !== 'closed') {
          target.__receiveClose(this);
        }
      }
    };
    const chain = this.__sendChain === null ? Promise.resolve() : this.__sendChain;
    this.__sendChain = chain.then(run, run);
  }

  __completeSend(count: number): void {
    if (count <= 0) return;
    this.bufferedAmount = Math.max(0, this.bufferedAmount - count);
    if (this.bufferedAmount <= this.bufferedAmountLowThreshold) {
      this.dispatchEvent(new Event('bufferedamountlow'));
    }
  }

  __deliverNow(target: RTCDataChannel, payload: string | ArrayBuffer, binary: boolean): void {
    let data: unknown = payload;
    if (binary) {
      const buffer = payload as ArrayBuffer;
      if (target.binaryType === 'blob' && typeof Blob !== 'undefined') {
        try {
          data = new Blob([new Uint8Array(buffer)]);
        } catch {
          data = buffer.slice(0);
        }
      } else {
        data = buffer.slice(0);
      }
    }
    const event = new Event('message');
    Object.defineProperty(event, 'data', {
      value: data,
      enumerable: true,
      configurable: true,
    });
    target.dispatchEvent(event);
  }

  __pair(other: RTCDataChannel): void {
    if (this.__paired === other) return;
    this.__paired = other;
    other.__paired = this;
    this.__maybeOpen();
    other.__maybeOpen();
  }

  __maybeOpen(): void {
    if (this.readyState !== 'connecting' || this.__paired === null) return;
    this.readyState = 'open';
    if (this.__openQueued) return;
    this.__openQueued = true;
    setTimeout(() => {
      if (this.readyState === 'open') this.dispatchEvent(new Event('open'));
    }, 0);
  }

  close(): void {
    if (this.readyState === 'closing' || this.readyState === 'closed') return;
    const paired = this.__paired;
    if (this.readyState === 'open' && paired !== null && paired.readyState !== 'closed') {
      this.readyState = 'closing';
      if (this.__pendingDeliveries > 0) {
        this.__deferredClose = paired;
      } else {
        paired.__receiveClose(this);
      }
      return;
    }
    this.readyState = 'closing';
    void Promise.resolve().then(() => {
      if (this.readyState !== 'closing') return;
      this.readyState = 'closed';
      this.dispatchEvent(new Event('close'));
    });
  }

  __receiveClose(initiator: RTCDataChannel): void {
    if (this.readyState === 'closed') return;
    const wasOpen = this.readyState === 'open';
    this.readyState = 'closing';
    if (wasOpen) this.dispatchEvent(new Event('closing'));
    void Promise.resolve().then(() => {
      if (this.readyState === 'closed') return;
      this.readyState = 'closed';
      this.dispatchEvent(new Event('close'));
      if (initiator.readyState === 'closing') {
        initiator.readyState = 'closed';
        initiator.dispatchEvent(new Event('close'));
      }
    });
  }

  __abort(): void {
    if (this.readyState === 'closed' || this.__aborted) return;
    this.__aborted = true;
    this.readyState = 'closed';
    void Promise.resolve().then(() => {
      const error = new RTCError(
        { errorDetail: 'sctp-failure' },
        'SCTP failure',
      ) as unknown as Record<string, unknown>;
      try {
        Object.defineProperty(error, 'name', {
          value: 'OperationError',
          writable: true,
          enumerable: true,
          configurable: true,
        });
      } catch {
        // Keep the DOMException name when it cannot be replaced.
      }
      error['sctpCauseCode'] = null;
      const event = new RTCErrorEvent('error', { error });
      this.dispatchEvent(event);
      this.dispatchEvent(new Event('close'));
    });
  }

  __localCloseSilent(): void {
    this.readyState = 'closed';
    this.__paired = null;
    this.__deferredClose = null;
  }
}

function utf8ByteLength(text: string): number {
  if (typeof TextEncoder !== 'undefined') return new TextEncoder().encode(text).byteLength;
  return text.length * 3;
}

defineHandler(RTCDataChannel.prototype, 'onopen', 'open');
defineHandler(RTCDataChannel.prototype, 'onmessage', 'message');
defineHandler(RTCDataChannel.prototype, 'onclosing', 'closing');
defineHandler(RTCDataChannel.prototype, 'onclose', 'close');
defineHandler(RTCDataChannel.prototype, 'onerror', 'error');
defineHandler(RTCDataChannel.prototype, 'onbufferedamountlow', 'bufferedamountlow');

// Turns one decoded `zip-datachannel` SDP line back into a configuration. The
// SDP is our own loopback format, so the validation is defensive.
export function channelFromJson(value: unknown): DataChannelConfig | null {
  if (value === null || typeof value !== 'object') return null;
  const dict = value as Record<string, unknown>;
  const label = dict['label'];
  const ordered = dict['ordered'];
  const maxPacketLifeTime = dict['maxPacketLifeTime'];
  const maxRetransmits = dict['maxRetransmits'];
  const protocol = dict['protocol'];
  const negotiated = dict['negotiated'];
  const id = dict['id'];
  const priority = dict['priority'];
  if (typeof label !== 'string' || typeof ordered !== 'boolean') return null;
  if (typeof protocol !== 'string' || typeof negotiated !== 'boolean') return null;
  if (typeof priority !== 'string' || !PRIORITY_TYPES.has(priority)) return null;
  if (maxPacketLifeTime !== null && typeof maxPacketLifeTime !== 'number') return null;
  if (maxRetransmits !== null && typeof maxRetransmits !== 'number') return null;
  if (id !== null && typeof id !== 'number') return null;
  return {
    label,
    ordered,
    maxPacketLifeTime: maxPacketLifeTime === null ? null : maxPacketLifeTime,
    maxRetransmits: maxRetransmits === null ? null : maxRetransmits,
    protocol,
    negotiated,
    id: id === null ? null : id,
    priority: priority as RTCPriorityType,
  };
}

export class RTCDataChannelEvent extends Event {
  __channel: unknown;

  constructor(type: string, initializer: { channel?: unknown }) {
    if (arguments.length < 2 || initializer === null || initializer === undefined) {
      throw new TypeError(
        "Failed to construct 'RTCDataChannelEvent': 2 arguments required, but only 1 present.",
      );
    }
    super(String(type));
    const channel = (initializer as { channel?: unknown }).channel;
    if (channel === null || channel === undefined) {
      throw new TypeError(
        "Failed to construct 'RTCDataChannelEvent': required member channel is undefined.",
      );
    }
    this.__channel = channel;
  }

  get channel(): unknown {
    return this.__channel;
  }
}

export function installDataChannel(): void {
  installGlobal('RTCDataChannel', RTCDataChannel);
  installGlobal('RTCDataChannelEvent', RTCDataChannelEvent);
}
