// `RTCIceCandidate` and its parsed attributes.

import { installGlobal, parseCandidate } from './support';
import type { CandidateFields } from './support';

const fieldsOfCandidate = new WeakMap<object, CandidateFields | null>();
const relayOfCandidate = new WeakMap<
  object,
  { relayProtocol: string | null; url: string | null }
>();

export interface RTCIceCandidateInitLike {
  candidate?: string;
  sdpMid?: string | null;
  sdpMLineIndex?: number | null;
  usernameFragment?: string | null;
  relayProtocol?: string | null;
  url?: string | null;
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
    const sdpMid = init.sdpMid === undefined || init.sdpMid === null ? null : String(init.sdpMid);
    const sdpMLineIndex =
      init.sdpMLineIndex === undefined || init.sdpMLineIndex === null
        ? null
        : Number(init.sdpMLineIndex);
    // The constructor rejects a candidate without either SDP field.
    if (sdpMid === null && sdpMLineIndex === null) {
      throw new TypeError(
        "Failed to construct 'RTCIceCandidate': sdpMid and sdpMLineIndex are both null.",
      );
    }
    this.candidate = raw;
    this.sdpMid = sdpMid;
    this.sdpMLineIndex = sdpMLineIndex;
    const parsed = raw === '' ? null : parseCandidate(raw);
    this.usernameFragment =
      init.usernameFragment === undefined || init.usernameFragment === null
        ? null
        : String(init.usernameFragment);
    fieldsOfCandidate.set(this, parsed);
    relayOfCandidate.set(this, {
      relayProtocol:
        init.relayProtocol === undefined || init.relayProtocol === null
          ? null
          : String(init.relayProtocol),
      url: init.url === undefined || init.url === null ? null : String(init.url),
    });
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
    return relayOfCandidate.get(this)?.relayProtocol ?? null;
  }

  get url(): string | null {
    return relayOfCandidate.get(this)?.url ?? null;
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
