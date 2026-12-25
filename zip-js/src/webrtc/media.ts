// The loopback media model for the `mst-content-hint/` degradation-effect
// case. It is a small deterministic signal, not an encoder: the sender's
// track and parameters decide the reported frame size, frame rate and bit
// rate, and the receiving peer reports them through `getStats()`. The limit
// is recorded in `docs/conformance/gaps.md`.

import type { RTCRtpSender } from './rtp';

const BASE_FPS = 10;
const UNCONSTRAINED_BITRATE = 1_000_000;

export interface MediaProfile {
  width: number;
  height: number;
  fps: number;
  bitrate: number;
}

function nowMs(): number {
  if (
    typeof performance !== 'undefined' &&
    performance !== null &&
    typeof performance.now === 'function'
  ) {
    return performance.now();
  }
  return Date.now();
}

// Reads the live sender state: the track size, the `maxBitrate` of the first
// encoding and the degradation preference decide how the virtual stream
// adapts. `maintain-framerate` keeps 10 fps and reduces the width;
// `maintain-resolution` keeps the size and reduces the frame rate; `balanced`
// reduces both; the other preference keeps the stream as it is.
export function profileOf(sender: RTCRtpSender | null): MediaProfile {
  const track = sender?.track ?? null;
  if (sender === null || track === null || track.readyState === 'ended') {
    return { width: 0, height: 0, fps: 0, bitrate: 0 };
  }
  const source = track._source;
  const baseWidth =
    source !== null && source !== undefined && typeof source.width === 'number'
      ? source.width
      : 640;
  const baseHeight =
    source !== null && source !== undefined && typeof source.height === 'number'
      ? source.height
      : 480;
  const encoding = sender.__encodings[0];
  const maxBitrate = encoding?.maxBitrate;
  if (maxBitrate === undefined || maxBitrate >= UNCONSTRAINED_BITRATE) {
    return { width: baseWidth, height: baseHeight, fps: BASE_FPS, bitrate: UNCONSTRAINED_BITRATE };
  }
  const bitrate = Math.max(1, maxBitrate);
  const ratio = Math.sqrt(bitrate / UNCONSTRAINED_BITRATE);
  const preference = sender.__degradationPreference;
  if (preference === 'maintain-resolution') {
    return {
      width: baseWidth,
      height: baseHeight,
      fps: Math.max(1, BASE_FPS * ratio),
      bitrate,
    };
  }
  const width = Math.max(16, Math.floor((baseWidth * ratio) / 2) * 2);
  const height = Math.max(2, Math.round((width * baseHeight) / baseWidth));
  if (preference === 'balanced') {
    return {
      width,
      height,
      fps: Math.max(1, BASE_FPS * Math.sqrt(ratio)),
      bitrate,
    };
  }
  // `maintain-framerate` and `maintain-framerate-and-resolution`, and the
  // default with no preference, reduce the size and keep the frame rate.
  return { width, height, fps: BASE_FPS, bitrate };
}

// Accumulates the reported bytes and frames from the sender's live profile.
// Both peers of a loopback session read the same instance.
export class LoopbackMediaSession {
  private senderOf: () => RTCRtpSender | null;
  private lastTime: number;
  private bytes: number;
  private frames: number;

  constructor(senderOf: () => RTCRtpSender | null) {
    this.senderOf = senderOf;
    this.lastTime = nowMs();
    this.bytes = 0;
    this.frames = 0;
  }

  // Advances the counters to `now` at the current profile and returns the
  // `RTCStatsReport` shape the pinned case reads: a `transport` entry with
  // `bytesReceived` and an `inbound-rtp` entry with the frame counters.
  report(): Map<string, Record<string, unknown>> {
    const now = nowMs();
    const profile = profileOf(this.senderOf());
    const seconds = Math.max(0, (now - this.lastTime) / 1000);
    this.lastTime = now;
    this.bytes += (profile.bitrate / 8) * seconds;
    this.frames += profile.fps * seconds;
    const report = new Map<string, Record<string, unknown>>();
    report.set('transport', {
      id: 'zip-transport',
      type: 'transport',
      bytesReceived: Math.floor(this.bytes),
      timestamp: now,
    });
    report.set('inbound-rtp', {
      id: 'zip-inbound-rtp',
      type: 'inbound-rtp',
      kind: 'video',
      framesReceived: Math.floor(this.frames),
      frameWidth: profile.width,
      frameHeight: profile.height,
      timestamp: now,
    });
    return report;
  }
}
