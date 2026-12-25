// `RTCSessionDescription` interface object.

import { installGlobal } from './support';

const DESCRIPTION_TYPES = new Set(['offer', 'answer', 'pranswer', 'rollback']);

export interface RTCSessionDescriptionInitLike {
  type?: unknown;
  sdp?: unknown;
}

export class RTCSessionDescription {
  readonly type: 'offer' | 'answer' | 'pranswer' | 'rollback';
  readonly sdp: string;

  constructor(description?: RTCSessionDescriptionInitLike | null) {
    const init = description === undefined || description === null ? {} : description;
    if (typeof init !== 'object') {
      throw new TypeError("Failed to construct 'RTCSessionDescription': not a dictionary.");
    }
    const rawType = init.type;
    if (typeof rawType !== 'string' || !DESCRIPTION_TYPES.has(rawType)) {
      throw new TypeError("Failed to construct 'RTCSessionDescription': the type is not valid.");
    }
    this.type = rawType as 'offer' | 'answer' | 'pranswer' | 'rollback';
    this.sdp = init.sdp === undefined ? '' : String(init.sdp);
  }

  toJSON(): { type: string; sdp: string } {
    return { type: this.type, sdp: this.sdp };
  }
}

export function installSessionDescription(): void {
  installGlobal('RTCSessionDescription', RTCSessionDescription);
}
