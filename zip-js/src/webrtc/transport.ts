// `RTCDtlsTransport` and `RTCDTMFSender` surface for the loopback peer
// connection. The loopback has no real DTLS handshake: a transport moves to
// `connected` when its peer connection connects, and closes with the peer.

import { defineHandler, domError, installGlobal } from './support';

export class RTCDtlsTransport extends EventTarget {
  state: 'new' | 'connecting' | 'connected' | 'closed' | 'failed';
  iceTransport: { state: string };
  __remoteCertificates: ArrayBuffer[];

  constructor() {
    super();
    this.state = 'new';
    this.iceTransport = { state: 'new' };
    this.__remoteCertificates = [];
  }

  getRemoteCertificates(): ArrayBuffer[] {
    return this.__remoteCertificates.slice();
  }

  __setRemoteCertificates(certificates: ArrayBuffer[]): void {
    this.__remoteCertificates = certificates;
  }

  __connect(): void {
    if (this.state === 'connected' || this.state === 'closed' || this.state === 'failed') return;
    this.state = 'connected';
    this.iceTransport.state = 'connected';
    void Promise.resolve().then(() => {
      this.dispatchEvent(new Event('statechange'));
    });
  }

  __closeSilent(): void {
    this.state = 'closed';
    this.iceTransport.state = 'closed';
  }

  __closeRemote(): void {
    if (this.state === 'closed') return;
    this.state = 'closed';
    this.iceTransport.state = 'closed';
    void Promise.resolve().then(() => {
      this.dispatchEvent(new Event('statechange'));
    });
  }
}

defineHandler(RTCDtlsTransport.prototype, 'onstatechange', 'statechange');
defineHandler(RTCDtlsTransport.prototype, 'onerror', 'error');

export class RTCDTMFSender extends EventTarget {
  canInsertDTMF: boolean;
  toneBuffer: string;

  constructor() {
    super();
    this.canInsertDTMF = false;
    this.toneBuffer = '';
  }

  insertDTMF(tones: unknown, duration?: unknown, interToneGap?: unknown): void {
    void duration;
    void interToneGap;
    if (!this.canInsertDTMF) {
      throw domError(
        'InvalidStateError',
        "Failed to execute 'insertDTMF' on 'RTCDTMFSender': the sender cannot send DTMF.",
      );
    }
    this.toneBuffer = String(tones);
  }
}

defineHandler(RTCDTMFSender.prototype, 'ontonechange', 'tonechange');

export class RTCSctpTransport extends EventTarget {
  transport: RTCDtlsTransport | null;
  state: 'connecting' | 'connected' | 'closed';
  maxMessageSize: number;
  maxChannels: number | null;

  constructor() {
    super();
    this.transport = null;
    this.state = 'connecting';
    this.maxMessageSize = 65536;
    this.maxChannels = null;
  }

  __connect(): void {
    if (this.state !== 'connecting') return;
    this.state = 'connected';
    this.maxChannels = 1024;
    void Promise.resolve().then(() => {
      this.dispatchEvent(new Event('statechange'));
    });
  }

  __close(): void {
    if (this.state === 'closed') return;
    this.state = 'closed';
    this.maxChannels = null;
    void Promise.resolve().then(() => {
      this.dispatchEvent(new Event('statechange'));
    });
  }
}

defineHandler(RTCSctpTransport.prototype, 'onstatechange', 'statechange');

export function installTransport(): void {
  installGlobal('RTCDtlsTransport', RTCDtlsTransport);
  installGlobal('RTCDTMFSender', RTCDTMFSender);
  installGlobal('RTCSctpTransport', RTCSctpTransport);
}
