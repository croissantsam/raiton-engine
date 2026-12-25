// The WebRTC codec list shared by `RTCRtpSender`/`RTCRtpReceiver.getCapabilities`
// and the Media Capabilities answers for `type: 'webrtc'`. One list keeps the
// two APIs in agreement: a codec that `getCapabilities` reports is exactly a
// codec that `decodingInfo`/`encodingInfo` report as supported.
//
// The scalability mode sets come from the Scalable Video Coding (SVC)
// Extension for WebRTC (`webrtc-svc.idl`) and the `webrtc-svc/` cases: the
// negotiation downgrades a sender mode that the selected codec cannot do.

export type RtpKind = 'audio' | 'video';

export interface RtpCodec {
  mimeType: string;
  clockRate: number;
  channels?: number;
}

export const RTP_CODECS: Record<RtpKind, RtpCodec[]> = {
  audio: [{ mimeType: 'audio/opus', clockRate: 48000, channels: 2 }],
  video: [
    { mimeType: 'video/VP8', clockRate: 90000 },
    { mimeType: 'video/VP9', clockRate: 90000 },
    { mimeType: 'video/H264', clockRate: 90000 },
    { mimeType: 'video/AV1', clockRate: 90000 },
  ],
};

const TEMPORAL_LAYERS_28 = [
  'L1T1',
  'L1T2',
  'L1T3',
  'L2T1',
  'L2T2',
  'L2T3',
  'L3T1',
  'L3T2',
  'L3T3',
  'L2T1h',
  'L2T2h',
  'L2T3h',
  'S2T1',
  'S2T2',
  'S2T3',
  'S2T1h',
  'S2T2h',
  'S2T3h',
  'S3T1',
  'S3T2',
  'S3T3',
  'S3T1h',
  'S3T2h',
  'S3T3h',
  'L2T2_KEY',
  'L2T3_KEY',
  'L3T2_KEY',
  'L3T3_KEY',
];

const VP8_SCALABILITY_MODES = ['L1T1', 'L1T2', 'L1T3'];

// Keyed by lower-case media type essence.
const SCALABILITY_MODES: Record<string, string[]> = {
  'video/vp8': VP8_SCALABILITY_MODES,
  'video/vp9': TEMPORAL_LAYERS_28,
  'video/h264': VP8_SCALABILITY_MODES,
  'video/av1': TEMPORAL_LAYERS_28,
};

// Returns the modes the codec can encode, or `null` for a codec outside the
// SVC table.
export function scalabilityModesFor(mimeType: string): string[] | null {
  const modes = SCALABILITY_MODES[mimeType.toLowerCase()];
  return modes === undefined ? null : modes;
}

export function isKnownScalabilityMode(mode: string): boolean {
  for (const mimeType of Object.keys(SCALABILITY_MODES)) {
    const modes = SCALABILITY_MODES[mimeType];
    if (modes !== undefined && modes.indexOf(mode) !== -1) return true;
  }
  return false;
}

export function isScalabilityModeSupported(mimeType: string, mode: string): boolean {
  const modes = scalabilityModesFor(mimeType);
  return modes !== null && modes.indexOf(mode) !== -1;
}

// The first mode a codec supports, used to replace an unsupported requested
// mode after negotiation.
export function fallbackScalabilityMode(mimeType: string): string | null {
  const modes = scalabilityModesFor(mimeType);
  if (modes === null || modes.length === 0) return null;
  return modes[0] ?? null;
}

// Returns the `RTCRtpCapabilities` dictionary of one kind.
export function rtpCapabilities(kind: unknown): { codecs: RtpCodec[] } {
  if (kind !== 'audio' && kind !== 'video') {
    throw new TypeError(
      `Failed to execute 'getCapabilities': '${String(kind)}' is not a valid RTCRtpKind.`,
    );
  }
  return { codecs: RTP_CODECS[kind].map((codec) => ({ ...codec })) };
}

// Tells whether a normalized media type essence is a WebRTC codec of `kind`.
export function isWebrtcCodec(kind: RtpKind, essence: string): boolean {
  return RTP_CODECS[kind].some((codec) => codec.mimeType.toLowerCase() === essence);
}
