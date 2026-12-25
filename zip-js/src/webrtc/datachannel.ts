// `RTCDataChannel` and the configuration shared by `createDataChannel()`, the
// data-channel SDP line and the remote `datachannel` event.
//
// The priority value comes from The WebRTC Priority Control API
// (`webrtc-priority.idl`): `priority` defaults to `low` and the getter is
// read-only.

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
  }

  get binaryType(): 'blob' | 'arraybuffer' {
    return this.__binaryType;
  }

  set binaryType(value: unknown) {
    if (value === 'blob' || value === 'arraybuffer') {
      this.__binaryType = value;
    }
  }

  send(_data: unknown): void {
    if (this.readyState !== 'open') {
      throw domError(
        'InvalidStateError',
        "Failed to execute 'send' on 'RTCDataChannel': RTCDataChannel.readyState is not 'open'.",
      );
    }
  }

  close(): void {
    if (this.readyState === 'closing' || this.readyState === 'closed') return;
    this.readyState = 'closing';
    void Promise.resolve().then(() => {
      if (this.readyState !== 'closing') return;
      this.readyState = 'closed';
      this.dispatchEvent(new Event('close'));
    });
  }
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

export function installDataChannel(): void {
  installGlobal('RTCDataChannel', RTCDataChannel);
}
