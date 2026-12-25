// `RTCIceCandidate` and its parsed attributes.

import { installGlobal, parseCandidate } from './support';
import type { CandidateFields } from './support';

const fieldsOfCandidate = new WeakMap<object, CandidateFields | null>();

export interface RTCIceCandidateInitLike {
  candidate?: string;
  sdpMid?: string | null;
  sdpMLineIndex?: number | null;
  usernameFragment?: string | null;
}

export class RTCIceCandidate {
  readonly candidate: string;
  readonly sdpMid: string | null;
  readonly sdpMLineIndex: number | null;
  readonly usernameFragment: string | null;

  constructor(candidateInitDict?: RTCIceCandidateInitLike | null) {
    const init =
      candidateInitDict === undefined || candidateInitDict === null ? {} : candidateInitDict;
    const raw = init.candidate === undefined ? '' : String(init.candidate);
    this.candidate = raw;
    this.sdpMid = init.sdpMid === undefined || init.sdpMid === null ? null : String(init.sdpMid);
    this.sdpMLineIndex =
      init.sdpMLineIndex === undefined || init.sdpMLineIndex === null
        ? null
        : Number(init.sdpMLineIndex);
    const parsed = raw === '' ? null : parseCandidate(raw);
    this.usernameFragment =
      init.usernameFragment === undefined || init.usernameFragment === null
        ? (parsed?.usernameFragment ?? null)
        : String(init.usernameFragment);
    fieldsOfCandidate.set(this, parsed);
  }

  get foundation(): string | null {
    return fieldsOfCandidate.get(this)?.foundation ?? null;
  }

  get component(): 'rtp' | 'rtcp' | null {
    const component = fieldsOfCandidate.get(this)?.component;
    if (component === 1) return 'rtp';
    if (component === 2) return 'rtcp';
    return null;
  }

  get priority(): number | null {
    return fieldsOfCandidate.get(this)?.priority ?? null;
  }

  get address(): string | null {
    return fieldsOfCandidate.get(this)?.address ?? null;
  }

  get protocol(): 'udp' | 'tcp' | null {
    const protocol = fieldsOfCandidate.get(this)?.protocol;
    if (protocol === 'udp' || protocol === 'tcp') return protocol;
    return null;
  }

  get port(): number | null {
    return fieldsOfCandidate.get(this)?.port ?? null;
  }

  get type(): 'host' | 'srflx' | 'prflx' | 'relay' | null {
    const kind = fieldsOfCandidate.get(this)?.kind;
    if (kind === 'host' || kind === 'srflx' || kind === 'prflx' || kind === 'relay') {
      return kind;
    }
    return null;
  }

  get tcpType(): 'active' | 'passive' | 'so' | null {
    const tcpType = fieldsOfCandidate.get(this)?.tcpType;
    if (tcpType === 'active' || tcpType === 'passive' || tcpType === 'so') return tcpType;
    return null;
  }

  get relatedAddress(): string | null {
    return fieldsOfCandidate.get(this)?.relatedAddress ?? null;
  }

  get relatedPort(): number | null {
    return fieldsOfCandidate.get(this)?.relatedPort ?? null;
  }

  get relayProtocol(): string | null {
    return null;
  }

  get url(): string | null {
    return null;
  }

  toJSON(): {
    candidate: string;
    sdpMid: string | null;
    sdpMLineIndex: number | null;
    usernameFragment: string | null;
  } {
    return {
      candidate: this.candidate,
      sdpMid: this.sdpMid,
      sdpMLineIndex: this.sdpMLineIndex,
      usernameFragment: this.usernameFragment,
    };
  }
}

export function fieldsOf(candidate: RTCIceCandidate): CandidateFields | null {
  return fieldsOfCandidate.get(candidate) ?? null;
}

export function installCandidate(): void {
  installGlobal('RTCIceCandidate', RTCIceCandidate);
}
