// The small loopback SDP used by `RTCPeerConnection` between two peers of the
// same realm. It carries only what the minimal peer connection needs: the media
// kinds and mids of the transceivers, the encoding parameters of each sender
// and the data-channel configuration of each channel.
//
// The `a=zip-encoding:` and `a=zip-datachannel:` lines are a private interchange
// format, not the WebRTC SDP attribute syntax. They are deliberately limited to
// this loopback signaling; see `docs/conformance/gaps.md`.

import { channelFromJson, type DataChannelConfig } from './datachannel';
import type { RTCRtpTransceiver } from './rtp';

export type DescriptionType = 'offer' | 'answer' | 'pranswer' | 'rollback';

export interface SessionDescription {
  type: DescriptionType;
  sdp: string;
}

export interface MediaLine {
  kind: string;
  mid: string;
}

const ENCODING_PREFIX = 'a=zip-encoding:';
const DATACHANNEL_PREFIX = 'a=zip-datachannel:';
const IDENTITY_PREFIX = 'a=identity:';
const SESSION_PREFIX = 'a=zip-session:';

// Builds an offer: one media line per transceiver, then one application line
// that lists every data channel created on the peer.
export function serializeOffer(
  channels: DataChannelConfig[],
  transceivers: RTCRtpTransceiver[],
  identity: string | null = null,
  session: string | null = null,
): string {
  const lines = ['v=0', 'o=- 1 2 IN IP4 127.0.0.1', 's=-', 't=0 0'];
  for (const transceiver of transceivers) {
    lines.push(`m=${transceiver.kind} 9 RTP/AVP 0`);
    lines.push('c=IN IP4 0.0.0.0');
    lines.push(`a=mid:${transceiver.mid}`);
    lines.push(`a=${transceiver.direction}`);
    lines.push(
      `${ENCODING_PREFIX}${encodeURIComponent(JSON.stringify(transceiver.sender.__encodings))}`,
    );
  }
  if (channels.length > 0) {
    lines.push('m=application 9 UDP/DTLS/SCTP webrtc-datachannel');
    lines.push('c=IN IP4 0.0.0.0');
    lines.push('a=mid:data');
    lines.push('a=sctp-port:5000');
    for (const channel of channels) {
      lines.push(`${DATACHANNEL_PREFIX}${encodeURIComponent(JSON.stringify(channel))}`);
    }
  }
  if (identity !== null) {
    lines.push(`${IDENTITY_PREFIX}${identity}`);
  }
  if (session !== null) {
    lines.push(`${SESSION_PREFIX}${session}`);
  }
  return `${lines.join('\r\n')}\r\n`;
}

// Builds an answer that mirrors the media lines of the remote offer.
export function serializeAnswer(
  remoteSdp: string,
  identity: string | null = null,
  session: string | null = null,
): string {
  const lines = ['v=0', 'o=- 2 2 IN IP4 127.0.0.1', 's=-', 't=0 0'];
  for (const media of parseMediaLines(remoteSdp)) {
    if (media.kind === 'application') {
      lines.push('m=application 9 UDP/DTLS/SCTP webrtc-datachannel');
      lines.push('c=IN IP4 0.0.0.0');
      lines.push(`a=mid:${media.mid}`);
      lines.push('a=sctp-port:5000');
    } else {
      lines.push(`m=${media.kind} 9 RTP/AVP 0`);
      lines.push('c=IN IP4 0.0.0.0');
      lines.push(`a=mid:${media.mid}`);
      lines.push('a=inactive');
    }
  }
  if (identity !== null) {
    lines.push(`${IDENTITY_PREFIX}${identity}`);
  }
  if (session !== null) {
    lines.push(`${SESSION_PREFIX}${session}`);
  }
  return `${lines.join('\r\n')}\r\n`;
}

export function parseSession(sdp: string): string | null {
  for (const line of sdp.split(/\r?\n/)) {
    if (line.startsWith(SESSION_PREFIX)) {
      return line.slice(SESSION_PREFIX.length);
    }
  }
  return null;
}

export function parseMediaLines(sdp: string): MediaLine[] {
  const result: MediaLine[] = [];
  for (const line of sdp.split(/\r?\n/)) {
    if (line.startsWith('m=')) {
      const kind = line.slice(2).split(' ')[0] ?? '';
      result.push({ kind, mid: '' });
    } else if (line.startsWith('a=mid:')) {
      const last = result[result.length - 1];
      if (last !== undefined && last.mid === '') {
        last.mid = line.slice('a=mid:'.length);
      }
    }
  }
  return result;
}

/// Returns the base64 identity assertion of an `a=identity:` line, if any.
export function parseIdentity(sdp: string): string | null {
  for (const line of sdp.split(/\r?\n/)) {
    if (line.startsWith(IDENTITY_PREFIX)) {
      return line.slice(IDENTITY_PREFIX.length);
    }
  }
  return null;
}

/// Returns the contents an identity assertion covers. The private loopback
/// SDP carries no `a=fingerprint` lines, so the contents are an empty string
/// on both sides of the exchange.
export function contentsOf(sdp: string): string {
  void sdp;
  return '';
}

export interface MediaEntry {
  kind: string;
  mid: string;
  direction: string;
  encodings: unknown;
}

// Parses one media description of an offer, including its `a=zip-encoding:`
// line. Data-channel lines are skipped: the channel parser owns those.
export function parseOfferMedia(sdp: string): MediaEntry[] {
  const result: MediaEntry[] = [];
  let current: MediaEntry | null = null;
  for (const line of sdp.split(/\r?\n/)) {
    if (line.startsWith('m=')) {
      const kind = line.slice(2).split(' ')[0] ?? '';
      current = { kind, mid: '', direction: '', encodings: null };
      result.push(current);
    } else if (current !== null && line.startsWith('a=mid:')) {
      current.mid = line.slice('a=mid:'.length);
    } else if (current !== null && line.startsWith(ENCODING_PREFIX)) {
      try {
        current.encodings = JSON.parse(decodeURIComponent(line.slice(ENCODING_PREFIX.length)));
      } catch {
        current.encodings = null;
      }
    } else if (
      current !== null &&
      (line === 'a=sendrecv' ||
        line === 'a=sendonly' ||
        line === 'a=recvonly' ||
        line === 'a=inactive')
    ) {
      current.direction = line.slice(2);
    }
  }
  return result.filter((entry) => entry.kind === 'audio' || entry.kind === 'video');
}

export function parseChannels(sdp: string): DataChannelConfig[] {
  const channels: DataChannelConfig[] = [];
  for (const line of sdp.split(/\r?\n/)) {
    if (!line.startsWith(DATACHANNEL_PREFIX)) continue;
    let parsed: unknown;
    try {
      parsed = JSON.parse(decodeURIComponent(line.slice(DATACHANNEL_PREFIX.length)));
    } catch {
      continue;
    }
    const channel = channelFromJson(parsed);
    if (channel !== null) channels.push(channel);
  }
  return channels;
}
